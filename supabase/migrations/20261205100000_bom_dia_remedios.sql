-- 1) Sugestões: novo status "aguardando" (aguardando aprovação do dono do sistema), usado pela tarefa
--    automática que implanta as sugestões dos administradores.
alter table public.suggestions drop constraint if exists suggestions_status_check;
alter table public.suggestions add constraint suggestions_status_check
  check (status in ('nova', 'em_andamento', 'aguardando', 'feita', 'recusada'));

-- 2) "Bom dia": remédios que a pessoa toma de manhã e o check de "já tomei" de cada dia.
alter table public.medications add column if not exists take_morning boolean not null default false;

create table public.medication_doses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  medication_id uuid not null references public.medications(id) on delete cascade,
  taken_on date not null,
  taken boolean not null,                      -- true = tomou; false = ainda não / pulou
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (medication_id, taken_on)
);
create index medication_doses_owner_idx on public.medication_doses(owner_id, taken_on desc);
create trigger medication_doses_updated_at before update on public.medication_doses for each row execute function private.set_updated_at();
alter table public.medication_doses enable row level security;
revoke all on public.medication_doses from anon;
grant select, insert, update, delete on public.medication_doses to authenticated;
create policy "dono e profissional autorizado leem" on public.medication_doses for select to authenticated
  using (owner_id = (select auth.uid()) or private.has_consent(owner_id, 'saude'));
create policy "dono cria" on public.medication_doses for insert to authenticated
  with check (owner_id = (select auth.uid()) and exists (select 1 from public.medications m where m.id = medication_id and m.owner_id = (select auth.uid())));
create policy "dono edita" on public.medication_doses for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "dono apaga" on public.medication_doses for delete to authenticated using (owner_id = (select auth.uid()));
