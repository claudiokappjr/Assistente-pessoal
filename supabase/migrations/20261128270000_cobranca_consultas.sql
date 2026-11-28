-- Cobrança das consultas:
--  * avulso  : o profissional pede Pix ou boleto; fica "a pagar" para o paciente até o profissional dar baixa.
--  * credito : o paciente compra créditos antes; cada consulta realizada (ou falta) usa 1 crédito.
--  * cartao  : cartão cadastrado e cobrança quando os dois confirmam a consulta (depende de um meio de
--              pagamento; por enquanto só a confirmação dos dois lados fica registrada).
alter table public.pro_appointments
  add column billing_mode text not null default 'avulso' check (billing_mode in ('avulso', 'credito', 'cartao')),
  add column payment_request text check (payment_request in ('pix', 'boleto')),
  add column payment_info text check (length(payment_info) <= 2000),
  add column client_confirmed_at timestamptz,
  add constraint pro_appointments_credito_cliente check (billing_mode <> 'credito' or client_id is not null);
alter table public.pro_appointments drop constraint pro_appointments_payment_status_check;
alter table public.pro_appointments add constraint pro_appointments_payment_status_check
  check (payment_status in ('pendente', 'pago', 'isento', 'credito'));

create or replace function private.pro_appointment_payment()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.billing_mode = 'credito' then
    new.payment_status := 'credito';
  elsif new.payment_status = 'credito' then
    new.payment_status := 'pendente';
  end if;
  if new.payment_status = 'pago' then
    new.paid_on := coalesce(new.paid_on, (now() at time zone 'America/Sao_Paulo')::date);
  else
    new.paid_on := null;
  end if;
  if tg_op = 'UPDATE' and new.status <> 'realizada' then new.client_confirmed_at := null; end if;
  return new;
end $$;

-- Como o profissional recebe (aparece para o paciente na hora de pagar).
create table public.pro_billing_settings (
  owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  pix_key text check (length(pix_key) <= 140),
  pix_holder text check (length(pix_holder) <= 140),
  instructions text check (length(instructions) <= 1000),
  default_billing_mode text not null default 'avulso' check (default_billing_mode in ('avulso', 'credito', 'cartao')),
  updated_at timestamptz not null default now()
);
create trigger pro_billing_settings_updated_at before update on public.pro_billing_settings
  for each row execute function private.set_updated_at();
alter table public.pro_billing_settings enable row level security;
create policy "cobrança: dono" on public.pro_billing_settings for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
grant select, insert, update, delete on public.pro_billing_settings to authenticated;

-- Créditos (pacotes) de consultas: livro de entradas e saídas por paciente.
create table public.client_credits (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  client_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('compra', 'uso', 'ajuste')),
  quantity int not null check (quantity between -100 and 100 and quantity <> 0),
  amount_cents int check (amount_cents is null or amount_cents between 0 and 100000000),
  paid boolean not null default true,
  payment_method text,
  appointment_id uuid references public.pro_appointments(id) on delete cascade,
  note text,
  created_at timestamptz not null default now(),
  check (kind <> 'compra' or quantity > 0),
  check (kind <> 'uso' or (quantity = -1 and appointment_id is not null))
);
create unique index client_credits_one_use on public.client_credits(appointment_id) where kind = 'uso';
create index client_credits_owner_idx on public.client_credits(owner_id, client_id, created_at desc);
create index client_credits_client_idx on public.client_credits(client_id);
alter table public.client_credits enable row level security;
create policy "créditos: profissional e paciente veem" on public.client_credits for select to authenticated
  using (owner_id = (select auth.uid()) or client_id = (select auth.uid()));
create policy "créditos: profissional lança compra ou ajuste" on public.client_credits for insert to authenticated
  with check (owner_id = (select auth.uid()) and kind in ('compra', 'ajuste') and private.pro_client_ok(client_id));
create policy "créditos: profissional corrige compra ou ajuste" on public.client_credits for update to authenticated
  using (owner_id = (select auth.uid()) and kind in ('compra', 'ajuste'))
  with check (owner_id = (select auth.uid()) and kind in ('compra', 'ajuste'));
create policy "créditos: profissional apaga compra ou ajuste" on public.client_credits for delete to authenticated
  using (owner_id = (select auth.uid()) and kind in ('compra', 'ajuste'));
grant select, insert, update, delete on public.client_credits to authenticated;

-- Consulta realizada (ou falta) no modo crédito usa 1 crédito; voltar atrás devolve.
create or replace function private.credit_usage()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.billing_mode = 'credito' and new.status in ('realizada', 'faltou') then
    insert into public.client_credits (owner_id, client_id, kind, quantity, appointment_id, note)
    values (new.owner_id, new.client_id, 'uso', -1, new.id, 'Consulta')
    on conflict (appointment_id) where kind = 'uso' do nothing;
  else
    delete from public.client_credits where appointment_id = new.id and kind = 'uso';
  end if;
  return null;
end $$;
create trigger pro_appointment_credit_usage after insert or update of status, billing_mode on public.pro_appointments
  for each row execute function private.credit_usage();
revoke execute on function private.credit_usage from public, anon, authenticated;

-- ---------------------------------------------------------------- visão do paciente
drop function public.my_appointments();
create function public.my_appointments()
returns table (id uuid, professional_id uuid, professional_name text, starts_at timestamptz, duration_min int, mode text, status text,
               billing_mode text, price_cents int, payment_status text, paid_on date, payment_request text, payment_info text,
               pix_key text, pix_holder text, instructions text, client_confirmed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.id, a.owner_id, coalesce(pp.public_name, p.full_name, 'Profissional'), a.starts_at, a.duration_min, a.mode, a.status,
         a.billing_mode, a.price_cents, a.payment_status, a.paid_on, a.payment_request, a.payment_info,
         s.pix_key, s.pix_holder, s.instructions, a.client_confirmed_at
    from public.pro_appointments a
    left join public.professional_profiles pp on pp.user_id = a.owner_id
    left join public.profiles p on p.id = a.owner_id
    left join public.pro_billing_settings s on s.owner_id = a.owner_id
   where a.client_id = (select auth.uid()) and a.status in ('agendada', 'realizada', 'faltou')
     and a.starts_at > now() - interval '400 days'
   order by a.starts_at
$$;
revoke execute on function public.my_appointments from public, anon;
grant execute on function public.my_appointments to authenticated;

-- Saldo de créditos do paciente por profissional.
create or replace function public.my_credit_balances()
returns table (professional_id uuid, professional_name text, balance int)
language sql stable security definer set search_path = '' as $$
  select c.owner_id, coalesce(pp.public_name, p.full_name, 'Profissional'), sum(c.quantity)::int
    from public.client_credits c
    left join public.professional_profiles pp on pp.user_id = c.owner_id
    left join public.profiles p on p.id = c.owner_id
   where c.client_id = (select auth.uid())
   group by 1, 2
$$;
revoke execute on function public.my_credit_balances from public, anon;
grant execute on function public.my_credit_balances to authenticated;

-- Paciente confirma que a consulta aconteceu (necessário para a cobrança no cartão).
create or replace function public.confirm_appointment(_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.pro_appointments set client_confirmed_at = now()
   where id = _id and client_id = (select auth.uid()) and status = 'realizada' and client_confirmed_at is null;
  if not found then raise exception 'Consulta não encontrada ou ainda não marcada como realizada'; end if;
end $$;
revoke execute on function public.confirm_appointment from public, anon;
grant execute on function public.confirm_appointment to authenticated;
