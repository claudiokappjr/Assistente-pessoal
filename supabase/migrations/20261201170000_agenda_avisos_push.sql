-- Avisos da agenda no celular (notificação "push"), mesmo com o app fechado.
-- Cada compromisso/lembrete pode ter "avisar X minutos antes". Um robô (pg_cron) roda
-- a cada minuto e, se houver aviso vencido, chama a função push-send.

alter table public.agenda_events
  add column if not exists notify_before_min int check (notify_before_min between 0 and 10080),
  add column if not exists notify_at timestamptz,
  add column if not exists notified_at timestamptz;
create index if not exists agenda_events_notify_idx on public.agenda_events(notify_at) where notified_at is null and not done;

create or replace function private.agenda_notify_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- Lembrete criado pelo assistente avisa na hora; compromisso, 30 min antes.
  if tg_op = 'INSERT' and new.notify_before_min is null and new.source_draft_id is not null then
    new.notify_before_min := case when new.kind = 'lembrete' then 0 else 30 end;
  end if;
  new.notify_at := case when new.notify_before_min is null then null else new.starts_at - make_interval(mins => new.notify_before_min) end;
  if tg_op = 'UPDATE' and (new.notify_at is distinct from old.notify_at) then new.notified_at := null; end if;
  return new;
end $$;
create trigger agenda_notify_at before insert or update on public.agenda_events
  for each row execute function private.agenda_notify_at();

-- Aparelhos que aceitaram receber avisos.
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://'),
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index push_subscriptions_owner_idx on public.push_subscriptions(owner_id);
alter table public.push_subscriptions enable row level security;
create policy push_own_select on public.push_subscriptions for select to authenticated using (owner_id = (select auth.uid()));
create policy push_own_insert on public.push_subscriptions for insert to authenticated with check (owner_id = (select auth.uid()));
create policy push_own_delete on public.push_subscriptions for delete to authenticated using (owner_id = (select auth.uid()));
grant select, insert, delete on public.push_subscriptions to authenticated;

-- Chaves do servidor de avisos (VAPID): guardadas em private.app_config, só a função lê.
create or replace function public.push_vapid()
returns jsonb language sql security definer set search_path = '' as $$
  select jsonb_build_object(
    'public', (select value from private.app_config where key = 'vapid_public'),
    'private', (select value from private.app_config where key = 'vapid_private'),
    'subject', coalesce((select value from private.app_config where key = 'vapid_subject'), 'mailto:contato@assistente.app'))
$$;
revoke execute on function public.push_vapid from public, anon, authenticated;
grant execute on function public.push_vapid to service_role;

-- Pega os avisos vencidos (e marca como enviados, para não repetir).
create or replace function public.push_take_due()
returns table (event_id uuid, owner_id uuid, title text, kind text, starts_at timestamptz)
language sql security definer set search_path = '' as $$
  update public.agenda_events e set notified_at = now()
   where e.id in (select id from public.agenda_events
                   where notified_at is null and not done and notify_at <= now() and notify_at > now() - interval '6 hours'
                   order by notify_at limit 200 for update skip locked)
  returning e.id, e.owner_id, e.title, e.kind, e.starts_at
$$;
revoke execute on function public.push_take_due from public, anon, authenticated;
grant execute on function public.push_take_due to service_role;

-- Robô: a cada minuto, só chama a função se houver aviso vencido.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('avisos-agenda', '* * * * *',
      $c$select private.call_function('push-send', '{}'::jsonb)
         where exists (select 1 from public.agenda_events where notified_at is null and not done
                        and notify_at <= now() and notify_at > now() - interval '6 hours')$c$);
  end if;
end $$;
