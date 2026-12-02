-- Profissional edita os dados do paciente que são DELE (como chama, telefone, observações)
-- sem mexer no perfil da pessoa. Só o profissional vê. Encerrar o cadastro = encerrar o vínculo
-- (já existente): o paciente sai das listas de escolha e a vaga é liberada.
create table public.pro_client_notes (
  professional_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  client_id uuid not null references auth.users(id) on delete cascade,
  label text check (length(label) <= 120),
  phone text check (length(phone) <= 40),
  notes text check (length(notes) <= 3000),
  updated_at timestamptz not null default now(),
  primary key (professional_id, client_id)
);
create trigger pro_client_notes_updated_at before update on public.pro_client_notes for each row execute function private.set_updated_at();
alter table public.pro_client_notes enable row level security;
revoke all on public.pro_client_notes from anon;
grant select, insert, update, delete on public.pro_client_notes to authenticated;
create policy "so o profissional do vinculo" on public.pro_client_notes for all to authenticated
  using (professional_id = (select auth.uid()))
  with check (professional_id = (select auth.uid()) and exists (
    select 1 from public.professional_client_links l where l.professional_id = (select auth.uid()) and l.client_id = pro_client_notes.client_id));
