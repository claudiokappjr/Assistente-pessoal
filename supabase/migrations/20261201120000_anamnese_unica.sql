-- Anamnese única: dados básicos e histórico de saúde que valem para todos os
-- módulos (Saúde, Nutrição, Exercícios e profissionais autorizados).
-- Nascimento, sexo e altura alimentam as metas; o peso vai para o histórico de peso.
create table public.health_profile (
  owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  birth_date date check (birth_date between '1900-01-01' and current_date),
  sex text check (sex in ('feminino', 'masculino')),
  height_cm numeric(5,1) check (height_cm between 50 and 250),
  conditions text[] not null default '{}',
  family_history jsonb not null default '[]'::jsonb check (jsonb_typeof(family_history) = 'array'),
  allergies text[] not null default '{}',
  dietary_restrictions text[] not null default '{}',
  habits jsonb not null default '{}'::jsonb check (jsonb_typeof(habits) = 'object'),
  notes text check (length(notes) <= 2000),
  updated_at timestamptz not null default now()
);
comment on column public.health_profile.family_history is 'Lista de {condition, who}: doenças na família (predisposições).';
create trigger health_profile_updated_at before update on public.health_profile for each row execute function private.set_updated_at();
alter table public.health_profile enable row level security;
revoke all on public.health_profile from anon;
create policy "anamnese: dono e profissional autorizado leem" on public.health_profile for select to authenticated
  using (owner_id = (select auth.uid()) or private.has_consent(owner_id, 'saude')
         or private.has_consent(owner_id, 'nutricao') or private.has_consent(owner_id, 'exercicios'));
create policy "anamnese: dono cria" on public.health_profile for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "anamnese: dono edita" on public.health_profile for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Nascimento, sexo e altura valem também para as metas (contas de calorias).
create or replace function private.health_profile_to_goals()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.wellness_goals (owner_id, birth_year, sex, height_cm)
  values (new.owner_id, extract(year from new.birth_date)::int, new.sex, new.height_cm)
  on conflict (owner_id) do update set
    birth_year = coalesce(excluded.birth_year, public.wellness_goals.birth_year),
    sex = coalesce(excluded.sex, public.wellness_goals.sex),
    height_cm = coalesce(excluded.height_cm, public.wellness_goals.height_cm);
  return null;
end $$;
create trigger health_profile_goals after insert or update of birth_date, sex, height_cm on public.health_profile
  for each row execute function private.health_profile_to_goals();

-- Quem já preencheu nas metas começa com a anamnese preenchida.
insert into public.health_profile (owner_id, sex, height_cm)
select owner_id, sex, height_cm from public.wellness_goals where sex is not null or height_cm is not null
on conflict (owner_id) do nothing;

-- Assinatura feita pelo site: guarda o preço e o ciclo (mensal/anual) escolhidos no cadastro.
create or replace function private.subscription_price_snapshot()
returns trigger language plpgsql security definer set search_path = '' as $$
declare _cycle text;
begin
  if new.source = 'payment' and new.price_cents is null then
    select case when raw_user_meta_data ->> 'billing_cycle' = 'anual' then 'anual' else 'mensal' end into _cycle
      from auth.users where id = new.user_id;
    new.billing_cycle := coalesce(_cycle, new.billing_cycle);
    select case when new.billing_cycle = 'anual' and price_yearly_cents is not null then price_yearly_cents else price_monthly_cents end
      into new.price_cents from public.plans where id = new.plan_id;
    if new.billing_cycle = 'anual' and new.price_cents is not null
       and new.price_cents = (select price_monthly_cents from public.plans where id = new.plan_id)
       and (select price_yearly_cents from public.plans where id = new.plan_id) is null then
      new.billing_cycle := 'mensal';
    end if;
  end if;
  return new;
end $$;
create trigger subscriptions_price_snapshot before insert on public.subscriptions
  for each row execute function private.subscription_price_snapshot();
