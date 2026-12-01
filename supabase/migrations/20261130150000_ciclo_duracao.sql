-- Duração do ciclo informada pela própria pessoa (usada nas previsões
-- enquanto não houver ciclos suficientes registrados, e como referência).
create table public.cycle_settings (
  owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  cycle_length int check (cycle_length between 18 and 60),
  period_length int check (period_length between 1 and 12),
  updated_at timestamptz not null default now()
);
create trigger cycle_settings_updated_at before update on public.cycle_settings
  for each row execute function private.set_updated_at();
alter table public.cycle_settings enable row level security;
revoke all on public.cycle_settings from anon;
create policy "dono e profissional autorizado leem" on public.cycle_settings for select to authenticated
  using (owner_id = (select auth.uid()) or private.has_consent(owner_id, 'ciclo'));
create policy "dono cria" on public.cycle_settings for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "dono edita" on public.cycle_settings for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
