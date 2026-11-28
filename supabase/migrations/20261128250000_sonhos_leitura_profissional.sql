-- A leitura da IA sobre os sonhos fica, por padrão, só com o profissional que acompanha
-- o paciente (com consentimento em Psicologia e Psicanálise). O paciente passa a vê-la
-- quando um profissional vinculado e ativo liberar, na gestão de pacientes.
create table public.dream_ai_readings (
  dream_id uuid primary key references public.psy_entries(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  summary text,
  interpretation text,
  questions text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index dream_ai_readings_owner_idx on public.dream_ai_readings(owner_id);
create trigger dream_ai_readings_updated_at before update on public.dream_ai_readings
  for each row execute function private.set_updated_at();

create table public.dream_ai_releases (
  client_id uuid not null references auth.users(id) on delete cascade,
  professional_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  released_at timestamptz not null default now(),
  primary key (client_id, professional_id)
);

create or replace function private.dream_ai_released(_client uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.dream_ai_releases r
    join public.professional_client_links l on l.professional_id = r.professional_id and l.client_id = r.client_id and l.status = 'active'
    where r.client_id = _client)
$$;

-- Leituras já existentes saem de psy_entries.
insert into public.dream_ai_readings (dream_id, owner_id, summary, interpretation, questions)
select id, owner_id, ai_summary, ai_interpretation, ai_questions from public.psy_entries
 where kind = 'sonho' and (ai_interpretation is not null or ai_summary is not null);
alter table public.psy_entries drop column ai_summary, drop column ai_interpretation, drop column ai_questions;

alter table public.dream_ai_readings enable row level security;
create policy "leitura de sonho: profissional autorizado ou paciente liberado" on public.dream_ai_readings for select to authenticated
  using (private.has_consent(owner_id, 'psicanalise') or (owner_id = (select auth.uid()) and private.dream_ai_released(owner_id)));
revoke insert, update, delete on public.dream_ai_readings from anon, authenticated;
grant select on public.dream_ai_readings to authenticated;

alter table public.dream_ai_releases enable row level security;
create policy "liberação de leitura: profissional e paciente veem" on public.dream_ai_releases for select to authenticated
  using (professional_id = (select auth.uid()) or client_id = (select auth.uid()));
create policy "liberação de leitura: profissional autorizado libera" on public.dream_ai_releases for insert to authenticated
  with check (professional_id = (select auth.uid()) and private.has_consent(client_id, 'psicanalise'));
create policy "liberação de leitura: profissional recolhe" on public.dream_ai_releases for delete to authenticated
  using (professional_id = (select auth.uid()));
grant select, insert, delete on public.dream_ai_releases to authenticated;

-- ---------------------------------------------------------------- vídeo das consultas
alter table public.pro_appointments add column video_room text, add column video_url text;

-- O paciente vê as próprias consultas (sem valores nem observações do profissional).
create or replace function public.my_appointments()
returns table (id uuid, professional_name text, starts_at timestamptz, duration_min int, mode text, status text)
language sql stable security definer set search_path = '' as $$
  select a.id, coalesce(pp.public_name, p.full_name, 'Profissional'), a.starts_at, a.duration_min, a.mode, a.status
    from public.pro_appointments a
    left join public.professional_profiles pp on pp.user_id = a.owner_id
    left join public.profiles p on p.id = a.owner_id
   where a.client_id = (select auth.uid()) and a.status in ('agendada', 'realizada')
     and a.starts_at > now() - interval '30 days'
   order by a.starts_at
$$;
revoke execute on function public.my_appointments from public, anon;
grant execute on function public.my_appointments to authenticated;
