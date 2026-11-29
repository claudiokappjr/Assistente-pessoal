-- Dividir uma linha do extrato em vários lançamentos (ex.: parcela = capital + juros).
alter table public.finance_transactions add column statement_line_id uuid references public.fin_statement_lines(id) on delete set null;
create index finance_transactions_line_idx on public.finance_transactions(statement_line_id) where statement_line_id is not null;

-- _parts: [{category_id, amount_cents (positivo), description, asset_id, asset_entry_kind, project_id, debt_id, debt_part ('capital'|'juros')}]
create or replace function public.fin_reconcile_split(_line uuid, _parts jsonb)
returns int language plpgsql security invoker set search_path = '' as $$
declare
  l public.fin_statement_lines;
  p jsonb; k text; cat uuid; cat_kind text; amt bigint; total bigint := 0; tx uuid; first_tx uuid; n int := 0;
  asset uuid; debt uuid;
begin
  select * into l from public.fin_statement_lines where id = _line and owner_id = (select auth.uid());
  if not found then raise exception 'Linha do extrato não encontrada'; end if;
  if l.status = 'conciliado' then raise exception 'Esta linha já está conciliada'; end if;
  if jsonb_typeof(_parts) <> 'array' or jsonb_array_length(_parts) < 2 then raise exception 'Informe pelo menos duas partes'; end if;
  k := case when l.amount_cents < 0 then 'despesa' else 'receita' end;
  for p in select * from jsonb_array_elements(_parts) loop
    amt := (p ->> 'amount_cents')::bigint;
    if amt is null or amt <= 0 then raise exception 'Cada parte precisa de um valor maior que zero'; end if;
    total := total + amt;
  end loop;
  if total <> abs(l.amount_cents) then raise exception 'A soma das partes deve ser igual ao valor do extrato'; end if;

  for p in select * from jsonb_array_elements(_parts) loop
    amt := (p ->> 'amount_cents')::bigint;
    cat := nullif(p ->> 'category_id', '')::uuid;
    if cat is null then raise exception 'Escolha a categoria de cada parte'; end if;
    select kind into cat_kind from public.fin_categories where id = cat;
    if cat_kind is null then raise exception 'Categoria não encontrada'; end if;
    if cat_kind <> 'transferencia' and cat_kind <> k then raise exception 'A categoria é de % e o valor é de %', cat_kind, k; end if;
    asset := nullif(p ->> 'asset_id', '')::uuid;
    debt := nullif(p ->> 'debt_id', '')::uuid;
    insert into public.finance_transactions (owner_id, kind, status, amount_cents, occurred_on, description, category, category_id,
      account_id, asset_id, project_id, debt_id, reconciled, auto_reconciled, statement_line_id)
    values (l.owner_id, k, 'realizado', amt, l.posted_on, coalesce(nullif(btrim(p ->> 'description'), ''), l.description),
      (select name from public.fin_categories where id = cat), cat, l.account_id, asset, nullif(p ->> 'project_id', '')::uuid, debt, true, false, l.id)
    returning id into tx;
    if asset is not null then
      insert into public.fin_asset_entries (owner_id, asset_id, kind, entry_on, amount_cents, transaction_id)
      values (l.owner_id, asset, coalesce(nullif(p ->> 'asset_entry_kind', ''), case k when 'despesa' then 'compra' else 'rendimento' end), l.posted_on, amt, tx);
    end if;
    if debt is not null and k = 'despesa' then
      insert into public.fin_debt_payments (owner_id, debt_id, paid_on, amount_cents, principal_cents, interest_cents, transaction_id)
      values (l.owner_id, debt, l.posted_on, amt,
        case when p ->> 'debt_part' = 'juros' then 0 else amt end,
        case when p ->> 'debt_part' = 'juros' then amt else 0 end, tx);
    end if;
    first_tx := coalesce(first_tx, tx);
    n := n + 1;
  end loop;
  update public.fin_statement_lines set status = 'conciliado', transaction_id = first_tx, draft = null where id = l.id;
  return n;
end $$;
revoke all on function public.fin_reconcile_split(uuid, jsonb) from public, anon;
grant execute on function public.fin_reconcile_split(uuid, jsonb) to authenticated;

-- Desfazer também remove todas as partes de uma linha dividida.
create or replace function public.fin_unreconcile(_line uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare txs uuid[];
begin
  select array_remove(array_agg(distinct t), null) into txs from (
    select transaction_id as t from public.fin_statement_lines where id = _line and owner_id = (select auth.uid())
    union all
    select id from public.finance_transactions where statement_line_id = _line and owner_id = (select auth.uid())
  ) x;
  update public.fin_statement_lines set status = 'pendente', transaction_id = null where id = _line and owner_id = (select auth.uid());
  if coalesce(array_length(txs, 1), 0) > 0 then
    update public.pro_appointments set payment_status = 'pendente', transaction_id = null where transaction_id = any(txs) and owner_id = (select auth.uid());
    update public.client_credits set paid = false, transaction_id = null where transaction_id = any(txs) and owner_id = (select auth.uid());
    delete from public.finance_transactions where id = any(txs) and owner_id = (select auth.uid());
  end if;
end $$;

-- Mover extrato leva junto as partes das linhas divididas.
create or replace function public.fin_move_import(_import uuid, _account uuid)
returns int language plpgsql security invoker set search_path = '' as $$
declare imp record; dup int; n int;
begin
  select * into imp from public.fin_imports where id = _import and owner_id = (select auth.uid());
  if not found then raise exception 'Arquivo não encontrado' using errcode = '42501'; end if;
  if not exists (select 1 from public.fin_accounts where id = _account and owner_id = (select auth.uid())) then
    raise exception 'Conta não encontrada' using errcode = '42501';
  end if;
  if imp.account_id = _account then return 0; end if;
  select count(*) into dup from public.fin_statement_lines l
   where l.import_id = _import and l.status = 'conciliado'
     and exists (select 1 from public.fin_statement_lines d where d.owner_id = l.owner_id and d.account_id = _account and d.fitid = l.fitid);
  if dup > 0 then
    raise exception '% lançamento(s) conciliado(s) deste arquivo já existem na conta de destino. Desfaça-os antes de mover.', dup using errcode = 'P0001';
  end if;
  update public.fin_statement_lines l set status = 'ignorado'
   where l.import_id = _import
     and exists (select 1 from public.fin_statement_lines d where d.owner_id = l.owner_id and d.account_id = _account and d.fitid = l.fitid);
  update public.finance_transactions set account_id = _account
   where id in (select transaction_id from public.fin_statement_lines where import_id = _import and transaction_id is not null)
      or statement_line_id in (select id from public.fin_statement_lines where import_id = _import);
  update public.fin_statement_lines l set account_id = _account
   where l.import_id = _import
     and not exists (select 1 from public.fin_statement_lines d where d.owner_id = l.owner_id and d.account_id = _account and d.fitid = l.fitid);
  get diagnostics n = row_count;
  update public.fin_imports set account_id = _account where id = _import;
  return n;
end $$;
