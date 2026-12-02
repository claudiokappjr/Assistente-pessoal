-- Novo módulo: Estudos. A pessoa cadastra os temas (com horas, prioridade e prazo/prova),
-- diz o tempo que tem (por dia ou em horários da semana) e o app monta o cronograma.
-- O cronograma é calculado no próprio app (sem IA: custo zero).
insert into public.modules (key, name, description, is_sensitive, sort_order)
values ('estudos', 'Estudos', 'Temas para estudar e cronograma conforme o tempo disponível', false, 82)
on conflict (key) do nothing;
insert into public.plan_modules (plan_id, module_key) select id, 'estudos' from public.plans on conflict do nothing;
select private.sync_user_modules(user_id) from (select distinct user_id from public.subscriptions where status = 'active') s;

create table public.study_topics (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  subject text check (length(subject) <= 100),
  hours numeric(6, 1) not null default 2 check (hours > 0 and hours <= 1000),
  priority int not null default 2 check (priority between 1 and 3),
  deadline date,
  done boolean not null default false,
  notes text check (length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index study_topics_owner_idx on public.study_topics(owner_id, done);

-- Como a pessoa quer estudar: minutos por dia em dias escolhidos, ou horários da semana.
create table public.study_prefs (
  owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  mode text not null default 'livre' check (mode in ('livre', 'horarios')),
  minutes_per_day int not null default 60 check (minutes_per_day between 10 and 960),
  weekdays int[] not null default '{1,2,3,4,5}' check (weekdays <@ '{0,1,2,3,4,5,6}'::int[]),
  preferred_time time default '19:00',
  session_minutes int not null default 50 check (session_minutes between 15 and 180),
  reviews boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.study_slots (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  weekday int not null check (weekday between 0 and 6),
  start_time time not null,
  end_time time not null,
  check (end_time > start_time)
);
create index study_slots_owner_idx on public.study_slots(owner_id, weekday);

create table public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  topic_id uuid references public.study_topics(id) on delete cascade,
  kind text not null default 'estudo' check (kind in ('estudo', 'revisao')),
  planned_on date not null,
  start_time time,
  minutes int not null check (minutes between 5 and 600),
  done boolean not null default false,
  agenda_event_id uuid references public.agenda_events(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index study_sessions_owner_idx on public.study_sessions(owner_id, planned_on);

do $$
declare t text;
begin
  foreach t in array array['study_topics', 'study_prefs', 'study_slots', 'study_sessions'] loop
    if t <> 'study_slots' then
      execute format('create trigger %I before update on public.%I for each row execute function private.set_updated_at()', t || '_updated_at', t);
    end if;
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format($p$create policy "dono e profissional autorizado leem" on public.%I for select to authenticated
      using (owner_id = (select auth.uid()) or private.has_consent(owner_id, 'estudos'))$p$, t);
    execute format($p$create policy "dono cria" on public.%I for insert to authenticated with check (owner_id = (select auth.uid()))$p$, t);
    execute format($p$create policy "dono edita" on public.%I for update to authenticated
      using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))$p$, t);
    execute format($p$create policy "dono apaga" on public.%I for delete to authenticated using (owner_id = (select auth.uid()))$p$, t);
  end loop;
end $$;

-- Sessão só pode apontar para tema e evento da agenda da própria pessoa.
create or replace function private.study_session_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.topic_id is not null and not exists (select 1 from public.study_topics where id = new.topic_id and owner_id = new.owner_id) then
    raise exception 'Tema não encontrado';
  end if;
  if new.agenda_event_id is not null and not exists (select 1 from public.agenda_events where id = new.agenda_event_id and owner_id = new.owner_id) then
    raise exception 'Evento não encontrado';
  end if;
  return new;
end $$;
create trigger study_session_guard before insert or update on public.study_sessions for each row execute function private.study_session_guard();
revoke execute on function private.study_session_guard from public, anon;
