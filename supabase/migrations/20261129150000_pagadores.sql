-- Pagadores (empregador, cliente, inquilino, fonte pagadora): quem paga cada recebimento.
-- Ajuda a separar a renda por fonte (inclusive para o IR). Só acréscimos.
create table public.fin_payers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  kind text not null default 'empregador' check (kind in ('empregador', 'cliente', 'inquilino', 'fonte_pagadora', 'outro')),
  document text check (length(document) <= 20),
  notes text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, name)
);
create trigger fin_payers_updated_at before update on public.fin_payers for each row execute function private.set_updated_at();
alter table public.fin_payers enable row level security;
revoke all on public.fin_payers from anon;
grant select, insert, update, delete on public.fin_payers to authenticated;
create policy "dono e profissional autorizado leem" on public.fin_payers for select to authenticated
  using (owner_id = (select auth.uid()) or private.has_consent(owner_id, 'financas'));
create policy "dono cria" on public.fin_payers for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "dono edita" on public.fin_payers for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "dono apaga" on public.fin_payers for delete to authenticated using (owner_id = (select auth.uid()));

alter table public.finance_transactions add column payer_id uuid references public.fin_payers(id) on delete set null;
alter table public.fin_rules add column payer_id uuid references public.fin_payers(id) on delete set null;
create index finance_transactions_payer_idx on public.finance_transactions(payer_id) where payer_id is not null;

-- Ligação só com pagador do mesmo dono.
create or replace function private.fin_same_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new); k text; tbl text; v uuid; ok boolean;
begin
  foreach k in array array['account_id', 'category_id', 'asset_id', 'project_id', 'debt_id', 'transaction_id', 'import_id', 'payer_id'] loop
    if not (j ? k) or (j ->> k) is null then continue; end if;
    v := (j ->> k)::uuid;
    tbl := case k when 'account_id' then 'fin_accounts' when 'category_id' then 'fin_categories' when 'asset_id' then 'fin_assets'
                  when 'project_id' then 'fin_projects' when 'debt_id' then 'fin_debts' when 'transaction_id' then 'finance_transactions'
                  when 'payer_id' then 'fin_payers' else 'fin_imports' end;
    if tg_table_name = tbl then continue; end if;
    execute format('select exists (select 1 from public.%I where id = $1 and owner_id = $2)', tbl) into ok using v, new.owner_id;
    if not ok then raise exception 'Item vinculado não encontrado' using errcode = '42501'; end if;
  end loop;
  return new;
end $$;

-- Conciliação automática também preenche o pagador aprendido.
create or replace function public.fin_auto_reconcile(_account uuid default null)
returns int language plpgsql security invoker set search_path = '' as $$
declare r record; n int := 0; neutral uuid; tx uuid;
begin
  for r in
    select l.id, ru.category_id, ru.description, ru.asset_id, ru.asset_entry_kind, ru.project_id, ru.debt_id, ru.payer_id
      from public.fin_statement_lines l
      join public.fin_rules ru on ru.owner_id = l.owner_id and ru.auto
        and ru.pattern = public.fin_norm(l.description)
        and ru.kind = case when l.amount_cents < 0 then 'despesa' else 'receita' end
     where l.owner_id = (select auth.uid()) and l.status = 'pendente' and (_account is null or l.account_id = _account)
  loop
    tx := public.fin_reconcile(r.id, r.category_id, r.description, r.asset_id, r.asset_entry_kind, r.project_id, r.debt_id, false, true);
    if r.payer_id is not null then update public.finance_transactions set payer_id = r.payer_id where id = tx; end if;
    n := n + 1;
  end loop;
  for r in
    select l.id, l.amount_cents from public.fin_statement_lines l
     where l.owner_id = (select auth.uid()) and l.status = 'pendente' and (_account is null or l.account_id = _account)
       and public.fin_norm(l.description) like '%rende facil%'
       and public.fin_norm(l.description) not like '%rendiment%' and public.fin_norm(l.description) not like '%juro%'
  loop
    neutral := coalesce(neutral, public.fin_neutral_category());
    perform public.fin_reconcile(r.id, neutral, case when r.amount_cents < 0 then 'Aplicação Rende Fácil' else 'Resgate Rende Fácil' end, null, null, null, null, false, true);
    n := n + 1;
  end loop;
  return n;
end $$;
