-- Sugestão da administradora: desmarcar consulta.
--  * Profissional desmarca a consulta que marcou (já podia; agora fica registrado quem desmarcou).
--  * Paciente cancela pelo app até 24 horas antes. Depois disso não cancela pelo app (a consulta é cobrada).
--  * Regras mostradas para o paciente: cancelamento até 24h antes e tolerância de 10 minutos de atraso.
alter table public.pro_appointments
  add column if not exists cancelled_by text check (cancelled_by in ('profissional', 'paciente')),
  add column if not exists cancelled_at timestamptz;

-- Quem mudou para "cancelada" fica registrado (o profissional, quando é ele que altera).
create or replace function private.pro_appointment_cancel_mark() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'cancelada' and old.status is distinct from 'cancelada' then
    new.cancelled_at := coalesce(new.cancelled_at, now());
    new.cancelled_by := coalesce(new.cancelled_by, 'profissional');
  elsif new.status <> 'cancelada' then
    new.cancelled_at := null; new.cancelled_by := null;
  end if;
  return new;
end $$;
create or replace trigger pro_appointment_cancel_mark before update of status on public.pro_appointments
  for each row execute function private.pro_appointment_cancel_mark();

-- Paciente cancela a própria consulta, só até 24h antes.
create or replace function public.client_cancel_appointment(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.pro_appointments;
begin
  select * into a from public.pro_appointments where id = _id and client_id = (select auth.uid());
  if not found then raise exception 'Consulta não encontrada'; end if;
  if a.status <> 'agendada' then raise exception 'Esta consulta não está mais marcada'; end if;
  if a.starts_at < now() + interval '24 hours' then
    raise exception 'Faltam menos de 24 horas: o cancelamento pelo app não é mais possível e a consulta será cobrada. Fale com o profissional.';
  end if;
  update public.pro_appointments set status = 'cancelada', cancelled_by = 'paciente', cancelled_at = now() where id = _id;
end $$;
revoke execute on function public.client_cancel_appointment(uuid) from public, anon;
grant execute on function public.client_cancel_appointment(uuid) to authenticated;
