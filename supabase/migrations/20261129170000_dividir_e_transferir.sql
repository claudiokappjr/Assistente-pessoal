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

-- ------------------------------------------------------------------
-- Transferência entre contas: escolhe a outra conta; o sistema cria a
-- contrapartida lá e, se o extrato da outra conta já tiver a linha, concilia junto.
alter table public.finance_transactions add column transfer_tx_id uuid references public.finance_transactions(id) on delete set null;
alter table public.fin_rules add column transfer_account_id uuid references public.fin_accounts(id) on delete set null;

create or replace function private.fin_same_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new); k text; tbl text; v uuid; ok boolean;
begin
  foreach k in array array['account_id', 'category_id', 'asset_id', 'project_id', 'debt_id', 'transaction_id', 'import_id', 'payer_id',
                           'statement_line_id', 'transfer_tx_id', 'transfer_account_id'] loop
    if not (j ? k) or (j ->> k) is null then continue; end if;
    v := (j ->> k)::uuid;
    tbl := case k when 'account_id' then 'fin_accounts' when 'transfer_account_id' then 'fin_accounts' when 'category_id' then 'fin_categories'
                  when 'asset_id' then 'fin_assets' when 'project_id' then 'fin_projects' when 'debt_id' then 'fin_debts'
                  when 'transaction_id' then 'finance_transactions' when 'transfer_tx_id' then 'finance_transactions'
                  when 'payer_id' then 'fin_payers' when 'statement_line_id' then 'fin_statement_lines' else 'fin_imports' end;
    if tg_table_name = tbl and k <> 'transfer_tx_id' then continue; end if;
    execute format('select exists (select 1 from public.%I where id = $1 and owner_id = $2)', tbl) into ok using v, new.owner_id;
    if not ok then raise exception 'Item vinculado não encontrado' using errcode = '42501'; end if;
  end loop;
  return new;
end $$;

create or replace function public.fin_reconcile_transfer(_line uuid, _category uuid, _to_account uuid, _description text default null,
  _learn boolean default true, _auto boolean default false)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare l public.fin_statement_lines; tx uuid; tx2 uuid; other uuid; k2 text;
begin
  select * into l from public.fin_statement_lines where id = _line and owner_id = (select auth.uid());
  if not found then raise exception 'Linha do extrato não encontrada'; end if;
  if l.status = 'conciliado' then return l.transaction_id; end if;
  if (select kind from public.fin_categories where id = _category) is distinct from 'transferencia' then
    raise exception 'Escolha uma categoria de transferência';
  end if;
  if _to_account = l.account_id then raise exception 'Escolha uma conta diferente da conta do extrato'; end if;
  if not exists (select 1 from public.fin_accounts where id = _to_account and owner_id = (select auth.uid())) then
    raise exception 'Conta de destino não encontrada' using errcode = '42501';
  end if;
  tx := public.fin_reconcile(_line, _category, _description, null, null, null, null, _learn, _auto);
  k2 := case when l.amount_cents < 0 then 'receita' else 'despesa' end;
  -- A mesma transferência já importada no extrato da outra conta (valor oposto, até 5 dias de diferença).
  select id into other from public.fin_statement_lines
   where owner_id = l.owner_id and account_id = _to_account and status = 'pendente' and amount_cents = -l.amount_cents
     and posted_on between l.posted_on - 5 and l.posted_on + 5
   order by abs(posted_on - l.posted_on) limit 1;
  insert into public.finance_transactions (owner_id, kind, status, amount_cents, occurred_on, description, category, category_id,
    account_id, reconciled, auto_reconciled, transfer_tx_id, statement_line_id)
  select l.owner_id, k2, 'realizado', abs(l.amount_cents), coalesce((select posted_on from public.fin_statement_lines where id = other), l.posted_on),
    t.description, t.category, t.category_id, _to_account, other is not null, _auto, tx, other
    from public.finance_transactions t where t.id = tx
  returning id into tx2;
  update public.finance_transactions set transfer_tx_id = tx2 where id = tx;
  if other is not null then
    update public.fin_statement_lines set status = 'conciliado', transaction_id = tx2, draft = null where id = other;
  end if;
  if _learn and not _auto then
    update public.fin_rules set transfer_account_id = _to_account
     where owner_id = l.owner_id and pattern = public.fin_norm(l.description) and kind = case when l.amount_cents < 0 then 'despesa' else 'receita' end;
  end if;
  return tx;
end $$;
revoke all on function public.fin_reconcile_transfer(uuid, uuid, uuid, text, boolean, boolean) from public, anon;
grant execute on function public.fin_reconcile_transfer(uuid, uuid, uuid, text, boolean, boolean) to authenticated;

-- Desfazer: remove partes, a contrapartida da transferência e devolve a linha da outra conta para "a conciliar".
create or replace function public.fin_unreconcile(_line uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare txs uuid[]; me uuid := (select auth.uid());
begin
  select array_remove(array_agg(distinct t), null) into txs from (
    select transaction_id as t from public.fin_statement_lines where id = _line and owner_id = me
    union all
    select id from public.finance_transactions where statement_line_id = _line and owner_id = me
  ) x;
  if coalesce(array_length(txs, 1), 0) > 0 then
    select array_remove(array_agg(distinct t), null) into txs from (
      select unnest(txs) as t
      union all
      select transfer_tx_id from public.finance_transactions where id = any(txs) and owner_id = me
      union all
      select id from public.finance_transactions where transfer_tx_id = any(txs) and owner_id = me
    ) x;
  end if;
  update public.fin_statement_lines set status = 'pendente', transaction_id = null
   where owner_id = me and (id = _line or transaction_id = any(coalesce(txs, '{}')));
  if coalesce(array_length(txs, 1), 0) > 0 then
    update public.pro_appointments set payment_status = 'pendente', transaction_id = null where transaction_id = any(txs) and owner_id = me;
    update public.client_credits set paid = false, transaction_id = null where transaction_id = any(txs) and owner_id = me;
    delete from public.finance_transactions where id = any(txs) and owner_id = me;
  end if;
end $$;

-- Conciliação automática: regras com conta de transferência; e linha que é a outra ponta
-- de uma transferência já lançada (extrato da outra conta importado depois) concilia sozinha.
create or replace function public.fin_auto_reconcile(_account uuid default null)
returns int language plpgsql security invoker set search_path = '' as $$
declare r record; n int := 0; neutral uuid; tx uuid; me uuid := (select auth.uid());
begin
  for r in
    select l.id, l.amount_cents, l.posted_on, l.account_id from public.fin_statement_lines l
     where l.owner_id = me and l.status = 'pendente' and (_account is null or l.account_id = _account)
  loop
    select t.id into tx from public.finance_transactions t
     where t.owner_id = me and t.account_id = r.account_id and t.transfer_tx_id is not null
       and t.amount_cents = abs(r.amount_cents) and t.kind = case when r.amount_cents < 0 then 'despesa' else 'receita' end
       and t.occurred_on between r.posted_on - 5 and r.posted_on + 5
       and not exists (select 1 from public.fin_statement_lines s where s.transaction_id = t.id)
     order by abs(t.occurred_on - r.posted_on) limit 1;
    if tx is not null then
      update public.fin_statement_lines set status = 'conciliado', transaction_id = tx, draft = null where id = r.id;
      update public.finance_transactions set statement_line_id = r.id, reconciled = true, occurred_on = r.posted_on where id = tx;
      n := n + 1;
    end if;
  end loop;
  for r in
    select l.id, ru.category_id, ru.description, ru.asset_id, ru.asset_entry_kind, ru.project_id, ru.debt_id, ru.payer_id, ru.transfer_account_id
      from public.fin_statement_lines l
      join public.fin_rules ru on ru.owner_id = l.owner_id and ru.auto
        and ru.pattern = public.fin_norm(l.description)
        and ru.kind = case when l.amount_cents < 0 then 'despesa' else 'receita' end
     where l.owner_id = me and l.status = 'pendente' and (_account is null or l.account_id = _account)
  loop
    if r.transfer_account_id is not null and r.transfer_account_id <> (select account_id from public.fin_statement_lines where id = r.id) then
      tx := public.fin_reconcile_transfer(r.id, r.category_id, r.transfer_account_id, r.description, false, true);
    else
      tx := public.fin_reconcile(r.id, r.category_id, r.description, r.asset_id, r.asset_entry_kind, r.project_id, r.debt_id, false, true);
    end if;
    if r.payer_id is not null then update public.finance_transactions set payer_id = r.payer_id where id = tx; end if;
    n := n + 1;
  end loop;
  for r in
    select l.id, l.amount_cents from public.fin_statement_lines l
     where l.owner_id = me and l.status = 'pendente' and (_account is null or l.account_id = _account)
       and public.fin_norm(l.description) like '%rende facil%'
       and public.fin_norm(l.description) not like '%rendiment%' and public.fin_norm(l.description) not like '%juro%'
  loop
    neutral := coalesce(neutral, public.fin_neutral_category());
    perform public.fin_reconcile(r.id, neutral, case when r.amount_cents < 0 then 'Aplicação Rende Fácil' else 'Resgate Rende Fácil' end, null, null, null, null, false, true);
    n := n + 1;
  end loop;
  return n;
end $$;
