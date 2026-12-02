-- O admin também registra sugestões direto na tela de Sugestões (com anexos),
-- sem precisar se liberar na lista.
drop policy "sugestoes: liberado envia" on public.suggestions;
create policy "sugestoes: liberado ou admin envia" on public.suggestions for insert to authenticated
  with check (owner_id = (select auth.uid()) and (exists (select 1 from public.suggestion_access a where a.user_id = (select auth.uid())) or (select private.is_admin())));

do $$
begin
  if to_regclass('storage.objects') is null then return; end if;
  drop policy if exists "sugestoes: liberado envia anexo" on storage.objects;
  execute $p$create policy "sugestoes: liberado ou admin envia anexo" on storage.objects for insert to authenticated
    with check (bucket_id = 'suggestion-files' and (storage.foldername(name))[1] = (select auth.uid())::text
      and (exists (select 1 from public.suggestion_access a where a.user_id = (select auth.uid())) or (select private.is_admin())))$p$;
end $$;
