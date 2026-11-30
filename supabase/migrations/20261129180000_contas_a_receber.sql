-- Contas a receber / a pagar: lançamentos "previstos" ligados ao extrato na conciliação.
-- Recebimento total: o previsto vira realizado. Parcial: cria o realizado e abate o saldo em aberto.
alter table public.finance_transactions add column forecast_id uuid references public.finance_transactions(id) on delete set null;
alter table public.finance_transactions add column was_forecast boolean not null default false;
create index finance_transactions_open_idx on public.finance_transactions(owner_id, kind, due_on) where status = 'previsto';

create or replace function public.fin_link_forecast(_line uuid, _forecast uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare l public.fin_statement_lines; f public.finance_transactions; amt bigint; k text; tx uuid; me uuid := (select auth.uid());
begin
  select * into l from public.fin_statement_lines where id = _line and owner_id = me;
  if not found then raise exception 'Linha do extrato não encontrada'; end if;
  if l.status = 'conciliado' then raise exception 'Esta linha já está conciliada'; end if;
  select * into f from public.finance_transactions where id = _forecast and owner_id = me and status = 'previsto';
  if not found then raise exception 'Conta em aberto não encontrada'; end if;
  k := case when l.amount_cents < 0 then 'despesa' else 'receita' end;
  if f.kind <> k then raise exception 'Este lançamento é %, e a conta em aberto é %', k, f.kind; end if;
  amt := abs(l.amount_cents);
  if amt > f.amount_cents then raise exception 'O valor do extrato é maior que o saldo em aberto desta conta'; end if;
  if amt = f.amount_cents then
    update public.finance_transactions set status = 'realizado', occurred_on = l.posted_on, account_id = l.account_id,
      reconciled = true, statement_line_id = l.id, was_forecast = true
     where id = f.id;
    tx := f.id;
  else
    insert into public.finance_transactions (owner_id, kind, status, amount_cents, occurred_on, description, category, category_id,
      account_id, asset_id, project_id, debt_id, payer_id, reconciled, statement_line_id, forecast_id, notes)
    values (me, k, 'realizado', amt, l.posted_on, f.description, f.category, f.category_id,
      l.account_id, f.asset_id, f.project_id, f.debt_id, f.payer_id, true, l.id, f.id, 'Recebimento parcial')
    returning id into tx;
    update public.finance_transactions set amount_cents = amount_cents - amt where id = f.id;
  end if;
  update public.fin_statement_lines set status = 'conciliado', transaction_id = tx, draft = null where id = l.id;
  return tx;
end $$;
revoke all on function public.fin_link_forecast(uuid, uuid) from public, anon;
grant execute on function public.fin_link_forecast(uuid, uuid) to authenticated;

-- Desfazer: conta a receber volta a ficar em aberto (não é apagada).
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
    -- Recebimento parcial: devolve o valor ao saldo em aberto.
    update public.finance_transactions f set amount_cents = f.amount_cents + t.amount_cents
      from public.finance_transactions t
     where t.id = any(txs) and t.owner_id = me and t.forecast_id = f.id and f.status = 'previsto';
    -- Recebimento total: volta a ser conta em aberto.
    update public.finance_transactions set status = 'previsto', reconciled = false, statement_line_id = null, was_forecast = false
     where id = any(txs) and owner_id = me and was_forecast;
    delete from public.finance_transactions where id = any(txs) and owner_id = me and status = 'realizado';
  end if;
end $$;

-- Categoria para dinheiro emprestado/adiantado que vai voltar (não é despesa nem receita).
insert into public.fin_categories (owner_id, name, kind)
select distinct owner_id, 'Empréstimos e adiantamentos a receber', 'transferencia' from public.fin_categories
on conflict (owner_id, kind, name) do nothing;
