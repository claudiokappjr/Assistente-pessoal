-- Conciliação x consultas: um crédito no extrato do profissional pode ser o pagamento de uma
-- consulta (ou de um pacote de créditos). Ao ligar, a consulta vira "Paga" com a data do extrato.
-- Desfazer a conciliação volta a consulta para "A receber". Só acréscimos.
alter table public.pro_appointments add column transaction_id uuid references public.finance_transactions(id) on delete set null;
alter table public.client_credits add column transaction_id uuid references public.finance_transactions(id) on delete set null;

-- Categoria de receita para honorários (cria se o profissional não tiver).
create or replace function public.fin_fee_category()
returns uuid language plpgsql security invoker set search_path = '' as $$
declare c uuid; _owner uuid := (select auth.uid());
begin
  select id into c from public.fin_categories where owner_id = _owner and kind = 'receita' and name = 'Honorários e serviços';
  if c is null then
    insert into public.fin_categories (owner_id, kind, name) values (_owner, 'receita', 'Honorários e serviços')
    on conflict (owner_id, kind, name) do update set archived = false returning id into c;
  end if;
  return c;
end $$;
revoke execute on function public.fin_fee_category from public, anon;
grant execute on function public.fin_fee_category to authenticated;

-- Liga uma linha (entrada) do extrato ao pagamento de uma consulta ou pacote.
create or replace function public.fin_link_receipt(_line uuid, _appointment uuid default null, _credit uuid default null, _auto boolean default false)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  l public.fin_statement_lines;
  a public.pro_appointments;
  c public.client_credits;
  tx uuid;
  label text;
begin
  select * into l from public.fin_statement_lines where id = _line and owner_id = uid and status = 'pendente';
  if not found then raise exception 'Linha do extrato não encontrada'; end if;
  if l.amount_cents <= 0 then raise exception 'Só entradas de dinheiro podem ser pagamento de consulta'; end if;
  if _appointment is not null then
    select * into a from public.pro_appointments where id = _appointment and owner_id = uid;
    if not found then raise exception 'Consulta não encontrada'; end if;
    if a.payment_status = 'pago' then raise exception 'Essa consulta já está paga'; end if;
    label := 'Consulta ' || a.client_name || ' ' || to_char(a.starts_at at time zone 'America/Sao_Paulo', 'DD/MM');
  elsif _credit is not null then
    select * into c from public.client_credits where id = _credit and owner_id = uid and kind = 'compra';
    if not found then raise exception 'Pacote não encontrado'; end if;
    label := 'Pacote de ' || c.quantity || ' consulta(s)';
  else
    raise exception 'Escolha a consulta ou o pacote';
  end if;
  tx := public.fin_reconcile(_line, public.fin_fee_category(), label, null, null, null, null, false, _auto);
  if _appointment is not null then
    update public.pro_appointments set payment_status = 'pago', paid_on = l.posted_on, transaction_id = tx,
      payment_method = coalesce(payment_method, 'Recebido no extrato') where id = _appointment;
  else
    update public.client_credits set paid = true, transaction_id = tx, payment_method = coalesce(payment_method, 'Recebido no extrato') where id = _credit;
  end if;
  return tx;
end $$;

-- Liga sozinho quando há uma única consulta a receber com o mesmo valor e o nome do cliente aparece na descrição do banco.
create or replace function public.fin_auto_link_receipts(_account uuid default null)
returns int language plpgsql security invoker set search_path = '' as $$
declare r record; n int := 0; cand uuid; cnt int;
begin
  for r in select * from public.fin_statement_lines
            where owner_id = (select auth.uid()) and status = 'pendente' and amount_cents > 0 and (_account is null or account_id = _account)
  loop
    select count(*), (array_agg(a.id))[1] into cnt, cand from public.pro_appointments a
     where a.owner_id = r.owner_id and a.payment_status = 'pendente' and a.billing_mode <> 'credito' and a.status <> 'cancelada'
       and a.price_cents = r.amount_cents
       and (a.starts_at at time zone 'America/Sao_Paulo')::date between r.posted_on - 60 and r.posted_on + 7
       and length(public.fin_norm(split_part(a.client_name, ' ', 1))) >= 3
       and public.fin_norm(r.description) like '%' || public.fin_norm(split_part(a.client_name, ' ', 1)) || '%';
    if cnt = 1 then
      perform public.fin_link_receipt(r.id, cand, null, true);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- Desfazer conciliação também desfaz o pagamento da consulta/pacote ligado.
create or replace function public.fin_unreconcile(_line uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare tx uuid;
begin
  select transaction_id into tx from public.fin_statement_lines where id = _line and owner_id = (select auth.uid());
  update public.fin_statement_lines set status = 'pendente', transaction_id = null where id = _line and owner_id = (select auth.uid());
  if tx is not null then
    update public.pro_appointments set payment_status = 'pendente', transaction_id = null where transaction_id = tx and owner_id = (select auth.uid());
    update public.client_credits set paid = false, transaction_id = null where transaction_id = tx and owner_id = (select auth.uid());
    delete from public.finance_transactions where id = tx and owner_id = (select auth.uid());
  end if;
end $$;

revoke execute on function public.fin_link_receipt, public.fin_auto_link_receipts from public, anon;
grant execute on function public.fin_link_receipt, public.fin_auto_link_receipts to authenticated;
