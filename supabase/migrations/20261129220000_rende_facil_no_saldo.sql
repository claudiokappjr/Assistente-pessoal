-- Rende Fácil passa a contar no saldo da conta corrente (o extrato do BB mostra as aplicações e resgates
-- e o saldo final bate só contando-os). O dinheiro aplicado fica na conta "CDB Rende Fácil" (transferência).
update public.fin_categories set affects_balance = true where name = 'Aplicação automática da conta (Rende Fácil)';

create or replace function public.fin_neutral_category()
returns uuid language plpgsql security invoker set search_path = '' as $$
declare c uuid; uid uuid := (select auth.uid());
begin
  select id into c from public.fin_categories where owner_id = uid and kind = 'transferencia' and name = 'Aplicação automática da conta (Rende Fácil)' limit 1;
  if c is null then
    insert into public.fin_categories (owner_id, kind, name, affects_balance)
    values (uid, 'transferencia', 'Aplicação automática da conta (Rende Fácil)', true)
    on conflict (owner_id, kind, name) do update set archived = false returning id into c;
  end if;
  return c;
end $$;

-- Lançamentos de Rende Fácil já conciliados: cria a contrapartida na conta do Rende Fácil (se existir).
insert into public.finance_transactions (owner_id, kind, status, amount_cents, occurred_on, description, category, category_id,
  account_id, reconciled, auto_reconciled, transfer_tx_id)
select t.owner_id, case t.kind when 'despesa' then 'receita' else 'despesa' end, 'realizado', t.amount_cents, t.occurred_on,
  t.description, t.category, t.category_id, rf.id, false, true, t.id
  from public.finance_transactions t
  join public.fin_categories c on c.id = t.category_id and c.name = 'Aplicação automática da conta (Rende Fácil)'
  cross join lateral (select a.id from public.fin_accounts a where a.owner_id = t.owner_id and a.id <> t.account_id and not a.archived
                       and public.fin_norm(a.name) like '%rende facil%' order by a.created_at limit 1) rf
 where t.transfer_tx_id is null and t.account_id is not null
   and not exists (select 1 from public.finance_transactions x where x.transfer_tx_id = t.id);
update public.finance_transactions t set transfer_tx_id = x.id
  from public.finance_transactions x
 where x.transfer_tx_id = t.id and t.transfer_tx_id is null
   and t.category_id in (select id from public.fin_categories where name = 'Aplicação automática da conta (Rende Fácil)');

create or replace function public.fin_auto_reconcile(_account uuid default null)
returns int language plpgsql security invoker set search_path = '' as $$
declare r record; n int := 0; neutral uuid; tx uuid; rf uuid; me uuid := (select auth.uid());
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
      cross join lateral (
        -- Regra igual; se não houver, a mais longa em que uma descrição começa com a outra
        -- (ex.: "telefone pre pago" x "telefone pre pago claro").
        select x.* from public.fin_rules x
         where x.owner_id = l.owner_id and x.auto
           and x.kind = case when l.amount_cents < 0 then 'despesa' else 'receita' end
           and (x.pattern = public.fin_norm(l.description)
             or (length(x.pattern) >= 10 and length(public.fin_norm(l.description)) >= 10
                 and (public.fin_norm(l.description) like x.pattern || '%' or x.pattern like public.fin_norm(l.description) || '%')))
         order by (x.pattern = public.fin_norm(l.description)) desc, length(x.pattern) desc
         limit 1) ru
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
  -- Rende Fácil: aplicação/resgate automático = transferência entre a conta corrente e a conta do Rende Fácil
  -- (se cadastrada). Conta no saldo da corrente, como no extrato do banco.
  for r in
    select l.id, l.amount_cents, l.account_id from public.fin_statement_lines l
     where l.owner_id = me and l.status = 'pendente' and (_account is null or l.account_id = _account)
       and public.fin_norm(l.description) like '%rende facil%'
       and public.fin_norm(l.description) not like '%rendiment%' and public.fin_norm(l.description) not like '%juro%'
  loop
    neutral := coalesce(neutral, public.fin_neutral_category());
    select a.id into rf from public.fin_accounts a
     where a.owner_id = me and a.id <> r.account_id and not a.archived and public.fin_norm(a.name) like '%rende facil%'
     order by a.created_at limit 1;
    if rf is not null then
      perform public.fin_reconcile_transfer(r.id, neutral, rf, case when r.amount_cents < 0 then 'Aplicação Rende Fácil' else 'Resgate Rende Fácil' end, false, true);
    else
      perform public.fin_reconcile(r.id, neutral, case when r.amount_cents < 0 then 'Aplicação Rende Fácil' else 'Resgate Rende Fácil' end, null, null, null, null, false, true);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
