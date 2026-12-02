-- Místico personalizado: a pessoa marca o que quer ver (frase do dia, signo, cartas)
-- e, se quiser, a religião/espiritualidade. A frase do dia vem no tom da fé escolhida.
-- Religião é dado sensível (LGPD art. 11): só a própria pessoa lê; nem admin nem profissional.

create table public.mystic_prefs (
  owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  faith text not null default '' check (faith in ('', 'catolica', 'evangelica', 'protestante', 'espirita', 'matriz_africana', 'judaica', 'budista', 'islamica', 'espiritualizada', 'sem_religiao')),
  show_phrase boolean not null default true,
  show_sign boolean not null default true,
  show_tarot boolean not null default true,
  faith_consent_at timestamptz,
  updated_at timestamptz not null default now(),
  check (faith = '' or faith_consent_at is not null)
);
create trigger mystic_prefs_updated_at before update on public.mystic_prefs for each row execute function private.set_updated_at();
alter table public.mystic_prefs enable row level security;
revoke all on public.mystic_prefs from anon;
grant select, insert, update, delete on public.mystic_prefs to authenticated;
create policy "so a pessoa" on public.mystic_prefs for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Frase do dia por fé (vazio = frase geral, sem religião).
alter table public.daily_content add column faith text not null default '';
alter table public.daily_content drop constraint daily_content_pkey;
alter table public.daily_content add primary key (day, kind, sign, faith);

-- Quais fés estão em uso (só a contagem por fé, sem pessoas): a geração mensal faz só essas.
create or replace function public.mystic_faiths_in_use()
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct faith), '{}') from public.mystic_prefs where faith not in ('', 'sem_religiao') and show_phrase
$$;
revoke execute on function public.mystic_faiths_in_use from public, anon, authenticated;
grant execute on function public.mystic_faiths_in_use to service_role;

-- Pedido de conteúdo: também quando falta a frase da fé de quem pediu.
create or replace function public.request_content_refresh()
returns boolean language plpgsql security definer set search_path = '' as $$
declare last timestamptz; today date := (now() at time zone 'America/Sao_Paulo')::date; f text;
begin
  if (select auth.uid()) is null then return false; end if;
  select faith into f from public.mystic_prefs where owner_id = (select auth.uid());
  f := case when coalesce(f, '') in ('', 'sem_religiao') then '' else f end;
  if exists (select 1 from public.daily_content where day = today and kind = 'frase' and faith = '')
     and exists (select 1 from public.daily_content where day = today and kind = 'frase' and faith = f) then return false; end if;
  select value::timestamptz into last from private.app_config where key = 'content_refresh_at';
  if last is not null and last > now() - interval '2 hours' then return false; end if;
  insert into private.app_config (key, value) values ('content_refresh_at', now()::text)
    on conflict (key) do update set value = excluded.value;
  perform private.call_function('content-refresh', jsonb_build_object('month', to_char(today, 'YYYY-MM')));
  return true;
end $$;
revoke all on function public.request_content_refresh() from public, anon;
grant execute on function public.request_content_refresh() to authenticated;

-- Custo do conteúdo mensal sobe um pouco (frases por fé em uso).
update public.pricing_config set data = data || '{"conteudo_mensal_usd": 0.12}'::jsonb;
