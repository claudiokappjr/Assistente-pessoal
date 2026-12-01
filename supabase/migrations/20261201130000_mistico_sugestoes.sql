-- =====================================================================
-- 1) Místico: frase do dia, horóscopo por signo e carta do dia.
--    O conteúdo é gerado UMA VEZ POR MÊS para todos (barato) e fica em daily_content.
--    A carta do dia é sorteada no app (sem IA). Frases nunca se repetem (índice único).
-- 2) Sugestões: usuários liberados pelo admin mandam sugestões com anexos.
-- =====================================================================

-- ---------------------------------------------------------------- conteúdo do dia
create table public.daily_content (
  day date not null,
  kind text not null check (kind in ('frase', 'signo')),
  sign text not null default '' check (sign in ('', 'aries', 'touro', 'gemeos', 'cancer', 'leao', 'virgem', 'libra', 'escorpiao', 'sagitario', 'capricornio', 'aquario', 'peixes')),
  text text not null check (length(text) between 5 and 600),
  created_at timestamptz not null default now(),
  primary key (day, kind, sign)
);
-- A mesma frase nunca volta (comparação sem maiúsculas e espaços extras).
create unique index daily_content_frase_unica on public.daily_content (md5(lower(regexp_replace(text, '\s+', ' ', 'g')))) where kind = 'frase';
alter table public.daily_content enable row level security;
revoke all on public.daily_content from anon;
revoke insert, update, delete on public.daily_content from authenticated;
create policy "conteudo do dia: quem tem conta le" on public.daily_content for select to authenticated using (true);

-- Módulo Místico em todos os planos (é barato: conteúdo mensal compartilhado).
insert into public.modules (key, name, description, is_sensitive, sort_order)
values ('mistico', 'Místico', 'Frase do dia, signo e carta do dia (entretenimento)', false, 85)
on conflict (key) do nothing;
insert into public.plan_modules (plan_id, module_key) select id, 'mistico' from public.plans on conflict do nothing;
select private.sync_user_modules(user_id) from (select distinct user_id from public.subscriptions where status = 'active') s;

-- Pede a geração do mês (se faltar), no máximo uma vez a cada 2 horas. Qualquer usuário logado pode acionar.
create or replace function public.request_content_refresh()
returns boolean language plpgsql security definer set search_path = '' as $$
declare last timestamptz; today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if (select auth.uid()) is null then return false; end if;
  if exists (select 1 from public.daily_content where day = today and kind = 'frase') then return false; end if;
  select value::timestamptz into last from private.app_config where key = 'content_refresh_at';
  if last is not null and last > now() - interval '2 hours' then return false; end if;
  insert into private.app_config (key, value) values ('content_refresh_at', now()::text)
    on conflict (key) do update set value = excluded.value;
  perform private.call_function('content-refresh', jsonb_build_object('month', to_char(today, 'YYYY-MM')));
  return true;
end $$;
revoke all on function public.request_content_refresh() from public, anon;
grant execute on function public.request_content_refresh() to authenticated;

-- Agenda automática (onde houver pg_cron): no dia 25 gera o mês seguinte; no dia 1 confere o mês atual.
do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then return; end if;
  create extension if not exists pg_cron;
  perform cron.schedule('conteudo-proximo-mes', '17 9 25 * *',
    $c$select private.call_function('content-refresh', jsonb_build_object('month', to_char((now() at time zone 'America/Sao_Paulo') + interval '1 month', 'YYYY-MM')))$c$);
  perform cron.schedule('conteudo-mes-atual', '23 9 1 * *',
    $c$select private.call_function('content-refresh', jsonb_build_object('month', to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM')))$c$);
end $$;

-- ---------------------------------------------------------------- sugestões
create table public.suggestion_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
alter table public.suggestion_access enable row level security;
revoke all on public.suggestion_access from anon;
create policy "sugestoes: pessoa ve se tem acesso, admin ve todos" on public.suggestion_access for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "sugestoes: admin libera" on public.suggestion_access for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create table public.suggestions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (length(btrim(title)) between 3 and 150),
  body text check (length(body) <= 5000),
  page text check (length(page) <= 200),
  attachments text[] not null default '{}',
  status text not null default 'nova' check (status in ('nova', 'em_andamento', 'feita', 'recusada')),
  admin_note text check (length(admin_note) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index suggestions_status_idx on public.suggestions(status, created_at desc);
create trigger suggestions_updated_at before update on public.suggestions for each row execute function private.set_updated_at();
alter table public.suggestions enable row level security;
revoke all on public.suggestions from anon;
create policy "sugestoes: autor e admin leem" on public.suggestions for select to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));
create policy "sugestoes: liberado envia" on public.suggestions for insert to authenticated
  with check (owner_id = (select auth.uid()) and exists (select 1 from public.suggestion_access a where a.user_id = (select auth.uid())));
create policy "sugestoes: admin muda status" on public.suggestions for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- Anexos em bucket privado: <id do autor>/<arquivo>. Autor envia e lê; admin lê.
do $$
begin
  if to_regclass('storage.objects') is null then return; end if;
  insert into storage.buckets (id, name, public, file_size_limit)
  values ('suggestion-files', 'suggestion-files', false, 20971520)
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;
  execute $p$create policy "sugestoes: liberado envia anexo" on storage.objects for insert to authenticated
    with check (bucket_id = 'suggestion-files' and (storage.foldername(name))[1] = (select auth.uid())::text
      and exists (select 1 from public.suggestion_access a where a.user_id = (select auth.uid())))$p$;
  execute $p$create policy "sugestoes: autor e admin leem anexo" on storage.objects for select to authenticated
    using (bucket_id = 'suggestion-files' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin())))$p$;
end $$;

-- Admin escolhe quem pode mandar sugestões (busca por nome).
create or replace function public.admin_suggestion_access()
returns table (user_id uuid, full_name text, has_access boolean)
language plpgsql security definer stable set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Acesso negado' using errcode = '42501'; end if;
  return query select p.id, p.full_name, exists (select 1 from public.suggestion_access a where a.user_id = p.id)
    from public.profiles p order by p.full_name nulls last limit 1000;
end $$;
revoke all on function public.admin_suggestion_access() from public, anon;
grant execute on function public.admin_suggestion_access() to authenticated;

-- Lista de sugestões para o admin (com o nome de quem mandou).
create or replace function public.admin_suggestions()
returns table (id uuid, author text, title text, body text, page text, attachments text[], status text, admin_note text, created_at timestamptz)
language plpgsql security definer stable set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Acesso negado' using errcode = '42501'; end if;
  return query select s.id, p.full_name, s.title, s.body, s.page, s.attachments, s.status, s.admin_note, s.created_at
    from public.suggestions s left join public.profiles p on p.id = s.owner_id
   order by (s.status = 'nova') desc, s.created_at desc limit 500;
end $$;
revoke all on function public.admin_suggestions() from public, anon;
grant execute on function public.admin_suggestions() to authenticated;

-- ---------------------------------------------------------------- calculadora: todo o uso de IA
-- Além de mensagens e PDFs: custo por pessoa das outras funções (refeições, treinos, receitas,
-- sonhos, categorias…) e o custo mensal do conteúdo compartilhado (frases e horóscopo).
create or replace function public.admin_cost_extras()
returns jsonb language plpgsql security definer stable set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Acesso negado' using errcode = '42501'; end if;
  return jsonb_build_object(
    'por_usuario', (select coalesce(jsonb_agg(jsonb_build_object('h_in', h_in, 'h_out', h_out, 's_in', s_in, 's_out', s_out)), '[]'::jsonb) from (
        select sum(tokens_in) filter (where model not like '%sonnet%') h_in, sum(tokens_out) filter (where model not like '%sonnet%') h_out,
               sum(tokens_in) filter (where model like '%sonnet%') s_in, sum(tokens_out) filter (where model like '%sonnet%') s_out
          from public.ai_usage_log
         where created_at >= now() - interval '30 days' and owner_id is not null
           and fn not in ('finance-doc-parse', 'health-doc-parse', 'content-refresh')
         group by owner_id) u),
    'usuarios_ativos', (select count(distinct owner_id) from (
        select owner_id from public.assistant_messages where created_at >= now() - interval '30 days'
        union select owner_id from public.ai_usage_log where created_at >= now() - interval '30 days' and owner_id is not null) x),
    'conteudo', (select jsonb_build_object(
        'h_in', coalesce(sum(tokens_in) filter (where model not like '%sonnet%'), 0), 'h_out', coalesce(sum(tokens_out) filter (where model not like '%sonnet%'), 0),
        's_in', coalesce(sum(tokens_in) filter (where model like '%sonnet%'), 0), 's_out', coalesce(sum(tokens_out) filter (where model like '%sonnet%'), 0))
      from public.ai_usage_log where fn = 'content-refresh' and created_at >= now() - interval '31 days')
  );
end $$;
revoke all on function public.admin_cost_extras() from public, anon;
grant execute on function public.admin_cost_extras() to authenticated;

update public.pricing_config set data = data || '{"outros_ia_usd_tipico": 0.02, "outros_ia_usd_pior": 0.30, "conteudo_mensal_usd": 0.05}'::jsonb;
