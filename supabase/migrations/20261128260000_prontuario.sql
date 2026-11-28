-- Prontuário: anotações do profissional sobre cada atendimento.
-- Pertence ao profissional que escreveu (owner_id). Só ele lê e edita.
-- Itens trazidos dos módulos do paciente são guardados como cópia (registro do atendimento).
-- Paciente e administrador não têm acesso.
create table public.clinical_notes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  client_id uuid not null references auth.users(id) on delete cascade,
  appointment_id uuid references public.pro_appointments(id) on delete set null,
  note_date date not null default (now() at time zone 'America/Sao_Paulo')::date,
  kind text not null default 'sessao' check (kind in ('sessao', 'anamnese', 'evolucao', 'observacao')),
  content text not null default '' check (length(content) <= 50000),
  tags text[] not null default '{}',
  mood smallint check (mood between 0 and 10),
  anxiety smallint check (anxiety between 0 and 10),
  energy smallint check (energy between 0 and 10),
  items jsonb not null default '[]' check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 50),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index clinical_notes_owner_client_idx on public.clinical_notes(owner_id, client_id, note_date desc);
create trigger clinical_notes_updated_at before update on public.clinical_notes
  for each row execute function private.set_updated_at();

alter table public.clinical_notes enable row level security;
create policy "prontuário: autor lê" on public.clinical_notes for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "prontuário: profissional escreve para cliente vinculado" on public.clinical_notes for insert to authenticated
  with check (owner_id = (select auth.uid()) and private.is_approved_professional((select auth.uid())) and client_id is not null and private.pro_client_ok(client_id));
create policy "prontuário: autor altera" on public.clinical_notes for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and private.pro_client_ok(client_id));
create policy "prontuário: autor apaga" on public.clinical_notes for delete to authenticated
  using (owner_id = (select auth.uid()));
grant select, insert, update, delete on public.clinical_notes to authenticated;
