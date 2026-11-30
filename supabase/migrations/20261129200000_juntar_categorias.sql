-- Juntar categorias duplicadas: tudo que usa a categoria de origem passa para a de destino,
-- e a origem fica escondida (marcada como juntada).
alter table public.fin_categories add column merged_into uuid references public.fin_categories(id) on delete set null;

create or replace function public.fin_merge_categories(_from uuid, _to uuid)
returns int language plpgsql security invoker set search_path = '' as $$
declare me uuid := (select auth.uid()); f public.fin_categories; t public.fin_categories; n int := 0; k int;
begin
  if _from = _to then raise exception 'Escolha uma categoria diferente'; end if;
  select * into f from public.fin_categories where id = _from and owner_id = me;
  select * into t from public.fin_categories where id = _to and owner_id = me;
  if f.id is null or t.id is null then raise exception 'Categoria não encontrada' using errcode = '42501'; end if;
  if f.kind <> t.kind then raise exception 'Só dá para juntar categorias do mesmo tipo (despesa com despesa, receita com receita)'; end if;
  update public.finance_transactions set category_id = t.id, category = t.name
   where owner_id = me and (category_id = f.id or (category_id is null and category = f.name and kind = case f.kind when 'transferencia' then kind else f.kind end));
  get diagnostics n = row_count;
  update public.fin_rules set category_id = t.id where owner_id = me and category_id = f.id;
  update public.fin_statement_lines set draft = jsonb_set(draft, '{category_id}', to_jsonb(t.id::text))
   where owner_id = me and draft ->> 'category_id' = f.id::text;
  update public.fin_categories set merged_into = t.id where owner_id = me and merged_into = f.id;
  update public.fin_categories set archived = true, merged_into = t.id where id = f.id;
  return n;
end $$;
revoke all on function public.fin_merge_categories(uuid, uuid) from public, anon;
grant execute on function public.fin_merge_categories(uuid, uuid) to authenticated;
