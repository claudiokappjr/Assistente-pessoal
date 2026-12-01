-- Gamificação: XP, níveis, missões, medalhas, tours vistos e sequência de dias com registros.
create table public.game_progress (
  owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  xp int not null default 0 check (xp >= 0),
  done text[] not null default '{}',     -- missões e medalhas já ganhas (chaves)
  tours text[] not null default '{}',    -- tours/aulas já vistos
  updated_at timestamptz not null default now()
);
alter table public.game_progress enable row level security;
revoke all on public.game_progress from anon, authenticated;
grant select on public.game_progress to authenticated;
create policy "dono lê" on public.game_progress for select to authenticated using (owner_id = (select auth.uid()));

-- Catálogo: quanto vale cada missão/medalha (o XP vem daqui, não do aparelho).
create table private.game_items (
  key text primary key,
  kind text not null check (kind in ('missao', 'medalha')),
  module text not null,
  xp int not null check (xp between 0 and 1000)
);
insert into private.game_items (key, kind, module, xp) values
  ('fin.conta', 'missao', 'financas', 20),
  ('fin.extrato', 'missao', 'financas', 30),
  ('fin.conciliar10', 'missao', 'financas', 40),
  ('fin.regra', 'missao', 'financas', 20),
  ('fin.conta_zerada', 'missao', 'financas', 50),
  ('fin.patrimonio', 'missao', 'financas', 20),
  ('fin.receber', 'missao', 'financas', 20),
  ('fin.resumo', 'missao', 'financas', 10),
  ('fin.aula', 'missao', 'financas', 15),
  ('medalha.primeira_conciliacao', 'medalha', 'financas', 25),
  ('medalha.cem_conciliados', 'medalha', 'financas', 100),
  ('medalha.sequencia7', 'medalha', 'geral', 70),
  ('medalha.sequencia30', 'medalha', 'geral', 300),
  ('medalha.nivel5', 'medalha', 'geral', 50);

-- Dias (fuso de Brasília) em que a pessoa registrou algo em qualquer módulo.
create or replace function private.game_active_days(_owner uuid)
returns setof date language plpgsql stable security definer set search_path = '' as $$
declare t record; q text := '';
begin
  for t in
    select c.table_name from information_schema.columns c
     where c.table_schema = 'public' and c.column_name = 'owner_id'
       and exists (select 1 from information_schema.columns c2 where c2.table_schema = 'public' and c2.table_name = c.table_name and c2.column_name = 'created_at')
       and exists (select 1 from information_schema.tables tb where tb.table_schema = 'public' and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE')
       and c.table_name not in ('fin_banks', 'fin_categories', 'fin_rules', 'fin_payers', 'whatsapp_identities', 'game_progress', 'fin_imports')
  loop
    q := q || case when q = '' then '' else ' union ' end
      || format('select distinct (created_at at time zone ''America/Sao_Paulo'')::date from public.%I where owner_id = $1 and created_at > now() - interval ''400 days''', t.table_name);
  end loop;
  if q = '' then return; end if;
  return query execute q using _owner;
end $$;

create or replace function public.game_status()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); g public.game_progress; d date; streak int := 0; today date := (now() at time zone 'America/Sao_Paulo')::date; days date[];
begin
  if me is null then raise exception 'Não autenticado' using errcode = '42501'; end if;
  insert into public.game_progress (owner_id) values (me) on conflict do nothing;
  select * into g from public.game_progress where owner_id = me;
  select array_agg(x order by x desc) into days from private.game_active_days(me) x;
  -- Sequência: dias seguidos com registro, terminando hoje (ou ontem, se hoje ainda não registrou).
  d := case when today = any(coalesce(days, '{}')) then today else today - 1 end;
  while d = any(coalesce(days, '{}')) loop streak := streak + 1; d := d - 1; end loop;
  return jsonb_build_object('xp', g.xp, 'done', to_jsonb(g.done), 'tours', to_jsonb(g.tours), 'streak', streak,
    'active_today', today = any(coalesce(days, '{}')), 'days_30', (select count(*) from unnest(coalesce(days, '{}')) x where x > today - 30));
end $$;

-- Conclui missão/medalha (uma vez só); o XP vem do catálogo.
create or replace function public.game_complete(_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); it private.game_items;
begin
  if me is null then raise exception 'Não autenticado' using errcode = '42501'; end if;
  select * into it from private.game_items where key = _key;
  if it.key is null then raise exception 'Missão desconhecida'; end if;
  insert into public.game_progress (owner_id) values (me) on conflict do nothing;
  update public.game_progress set xp = xp + it.xp, done = array_append(done, _key), updated_at = now()
   where owner_id = me and not (_key = any(done));
  return public.game_status();
end $$;

create or replace function public.game_tour_seen(_tour text)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if me is null or length(_tour) > 60 then raise exception 'Inválido'; end if;
  insert into public.game_progress (owner_id) values (me) on conflict do nothing;
  update public.game_progress set tours = array_append(tours, _tour), updated_at = now() where owner_id = me and not (_tour = any(tours));
end $$;
revoke all on function public.game_status() from public, anon;
revoke all on function public.game_complete(text) from public, anon;
revoke all on function public.game_tour_seen(text) from public, anon;
grant execute on function public.game_status() to authenticated;
grant execute on function public.game_complete(text) to authenticated;
grant execute on function public.game_tour_seen(text) to authenticated;
