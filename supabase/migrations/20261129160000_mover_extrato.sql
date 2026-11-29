-- Extrato importado na conta errada: move o arquivo inteiro (linhas e lançamentos já conciliados) para outra conta.
create or replace function public.fin_move_import(_import uuid, _account uuid)
returns int language plpgsql security invoker set search_path = '' as $$
declare imp record; dup int; n int;
begin
  select * into imp from public.fin_imports where id = _import and owner_id = (select auth.uid());
  if not found then raise exception 'Arquivo não encontrado' using errcode = '42501'; end if;
  if not exists (select 1 from public.fin_accounts where id = _account and owner_id = (select auth.uid())) then
    raise exception 'Conta não encontrada' using errcode = '42501';
  end if;
  if imp.account_id = _account then return 0; end if;
  select count(*) into dup from public.fin_statement_lines l
   where l.import_id = _import and l.status = 'conciliado'
     and exists (select 1 from public.fin_statement_lines d where d.owner_id = l.owner_id and d.account_id = _account and d.fitid = l.fitid);
  if dup > 0 then
    raise exception '% lançamento(s) conciliado(s) deste arquivo já existem na conta de destino. Desfaça-os antes de mover.', dup using errcode = 'P0001';
  end if;
  -- Repetidas ainda pendentes ficam onde estão, marcadas como ignoradas (nada é apagado).
  update public.fin_statement_lines l set status = 'ignorado'
   where l.import_id = _import
     and exists (select 1 from public.fin_statement_lines d where d.owner_id = l.owner_id and d.account_id = _account and d.fitid = l.fitid);
  update public.finance_transactions set account_id = _account
   where id in (select transaction_id from public.fin_statement_lines where import_id = _import and transaction_id is not null);
  update public.fin_statement_lines l set account_id = _account
   where l.import_id = _import
     and not exists (select 1 from public.fin_statement_lines d where d.owner_id = l.owner_id and d.account_id = _account and d.fitid = l.fitid);
  get diagnostics n = row_count;
  update public.fin_imports set account_id = _account where id = _import;
  return n;
end $$;
revoke all on function public.fin_move_import(uuid, uuid) from public, anon;
grant execute on function public.fin_move_import(uuid, uuid) to authenticated;
