-- Conciliação automática também usa regras de descrições parecidas (uma começa com a outra).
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
