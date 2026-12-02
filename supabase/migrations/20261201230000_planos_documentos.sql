-- Dieta e treino entregues pelo profissional (PDF ou foto): a pessoa guarda no app,
-- na Nutrição (dieta) e nos Exercícios (treino). Profissional autorizado no módulo também vê.
-- Arquivo em bucket privado plan-files: <dono>/<modulo>/<arquivo>.
create table public.plan_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  module_key text not null check (module_key in ('nutricao', 'exercicios')),
  title text not null check (length(btrim(title)) between 1 and 150),
  professional_name text check (length(professional_name) <= 150),
  issued_on date,
  notes text check (length(notes) <= 2000),
  file_path text not null check (length(file_path) <= 300),
  mime_type text check (length(mime_type) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (split_part(file_path, '/', 1) = owner_id::text and split_part(file_path, '/', 2) = module_key)
);
create index plan_documents_owner_idx on public.plan_documents(owner_id, module_key, created_at desc);
create trigger plan_documents_updated_at before update on public.plan_documents for each row execute function private.set_updated_at();
alter table public.plan_documents enable row level security;
revoke all on public.plan_documents from anon;
grant select, insert, update, delete on public.plan_documents to authenticated;
create policy "dono e profissional autorizado leem" on public.plan_documents for select to authenticated
  using (owner_id = (select auth.uid()) or private.has_consent(owner_id, module_key));
create policy "dono cria" on public.plan_documents for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "dono edita" on public.plan_documents for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "dono apaga" on public.plan_documents for delete to authenticated using (owner_id = (select auth.uid()));

do $$
begin
  if to_regclass('storage.objects') is null then return; end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('plan-files', 'plan-files', false, 15728640, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  execute $p$create policy "planos: dono envia" on storage.objects for insert to authenticated
    with check (bucket_id = 'plan-files' and (storage.foldername(name))[1] = (select auth.uid())::text
      and (storage.foldername(name))[2] in ('nutricao', 'exercicios'))$p$;
  execute $p$create policy "planos: dono e profissional autorizado leem" on storage.objects for select to authenticated
    using (bucket_id = 'plan-files' and ((storage.foldername(name))[1] = (select auth.uid())::text
      or ((storage.foldername(name))[2] in ('nutricao', 'exercicios') and private.has_consent(((storage.foldername(name))[1])::uuid, (storage.foldername(name))[2]))))$p$;
  execute $p$create policy "planos: dono apaga" on storage.objects for delete to authenticated
    using (bucket_id = 'plan-files' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
end $$;
