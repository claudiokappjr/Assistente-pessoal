-- Agenda e financeiro do profissional: consultas marcadas, realizadas, pagas e a receber.
-- Dono = profissional (owner_id). O cliente pode ser um cliente vinculado (client_id)
-- ou apenas um nome (atendimento avulso). Admin não tem acesso.
create table public.pro_appointments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  client_id uuid references auth.users(id) on delete set null,
  client_name text not null check (length(btrim(client_name)) between 1 and 120),
  starts_at timestamptz not null,
  duration_min int not null default 50 check (duration_min between 5 and 600),
  mode text not null default 'presencial' check (mode in ('presencial', 'online')),
  location text,
  status text not null default 'agendada' check (status in ('agendada', 'realizada', 'cancelada', 'faltou')),
  price_cents int check (price_cents is null or price_cents between 0 and 100000000),
  payment_status text not null default 'pendente' check (payment_status in ('pendente', 'pago', 'isento')),
  paid_on date,
  payment_method text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index pro_appointments_owner_idx on public.pro_appointments(owner_id, starts_at);
create trigger pro_appointments_updated_at before update on public.pro_appointments
  for each row execute function private.set_updated_at();

-- Pago = guarda a data do pagamento; não pago = sem data.
create or replace function private.pro_appointment_payment()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.payment_status = 'pago' then
    new.paid_on := coalesce(new.paid_on, (now() at time zone 'America/Sao_Paulo')::date);
  else
    new.paid_on := null;
  end if;
  return new;
end $$;
create trigger pro_appointment_payment before insert or update on public.pro_appointments
  for each row execute function private.pro_appointment_payment();

-- Cliente informado precisa estar vinculado ao profissional (convite ou ativo).
create or replace function private.pro_client_ok(_client uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select _client is null or exists (
    select 1 from public.professional_client_links
     where professional_id = (select auth.uid()) and client_id = _client and status in ('invited', 'active'))
$$;
revoke execute on function private.pro_appointment_payment from public, anon, authenticated;

alter table public.pro_appointments enable row level security;
create policy "agenda pro: dono le" on public.pro_appointments for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "agenda pro: dono cria" on public.pro_appointments for insert to authenticated
  with check (owner_id = (select auth.uid()) and private.is_approved_professional((select auth.uid())) and private.pro_client_ok(client_id));
create policy "agenda pro: dono altera" on public.pro_appointments for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and private.pro_client_ok(client_id));
create policy "agenda pro: dono apaga" on public.pro_appointments for delete to authenticated
  using (owner_id = (select auth.uid()));
grant select, insert, update, delete on public.pro_appointments to authenticated;

-- Editar o texto de uma mensagem enviada (app ou WhatsApp) para a IA ler de novo.
create or replace function public.edit_assistant_message(_id uuid, _text text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if length(btrim(coalesce(_text, ''))) not between 1 and 4000 then raise exception 'Escreva a mensagem (até 4000 caracteres)'; end if;
  update public.assistant_messages set content_text = btrim(_text), status = 'received', error = null
   where id = _id and owner_id = (select auth.uid()) and status <> 'processing';
  if not found then raise exception 'Mensagem não encontrada'; end if;
end $$;
revoke execute on function public.edit_assistant_message from public, anon;
grant execute on function public.edit_assistant_message to authenticated;
