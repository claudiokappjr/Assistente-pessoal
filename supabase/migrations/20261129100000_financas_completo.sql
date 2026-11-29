-- Finanças completas: contas, categorias, importação de extrato (OFX/PDF/CSV),
-- conciliação com aprendizado, patrimônio (com compra/venda e lucro), projetos e dívidas.
-- Tudo do próprio usuário (owner_id). Profissional com consentimento em "financas" só lê.
-- Admin não tem acesso. Só acréscimos: nada existente é apagado.

-- ---------------------------------------------------------------- tabelas
create table public.fin_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  kind text not null default 'corrente' check (kind in ('corrente', 'poupanca', 'cartao', 'investimento', 'carteira', 'outro')),
  bank text,
  bank_code text,
  account_ref text check (length(account_ref) <= 40),
  opening_balance_cents bigint not null default 0,
  opening_on date,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.fin_categories (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 60),
  kind text not null check (kind in ('despesa', 'receita', 'transferencia')),
  color text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, kind, name)
);

create table public.fin_projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  description text,
  budget_cents bigint check (budget_cents is null or budget_cents >= 0),
  started_on date,
  status text not null default 'ativo' check (status in ('ativo', 'pausado', 'concluido', 'cancelado')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Patrimônio. kind = grupo; subtype = detalhe livre (ex.: "apartamento", "CDB", "Petrobras PN").
create table public.fin_assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 160),
  kind text not null check (kind in ('imovel_urbano', 'imovel_rural', 'renda_fixa', 'acoes', 'fundos', 'previdencia', 'cripto',
    'outros_investimentos', 'empresa', 'veiculo_carro', 'veiculo_moto', 'veiculo_caminhao', 'veiculo_outro',
    'atividade_rural', 'conta_saldo', 'outro')),
  subtype text,
  ticker text check (length(ticker) <= 20),
  project_id uuid references public.fin_projects(id) on delete set null,
  acquired_on date,
  current_value_cents bigint check (current_value_cents is null or current_value_cents >= 0),
  valued_on date,
  status text not null default 'ativo' check (status in ('ativo', 'vendido')),
  irpf_code text,
  irpf_value_prev_cents bigint,
  irpf_value_cents bigint,
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.fin_debts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  kind text not null default 'emprestimo' check (kind in ('financiamento_imovel', 'financiamento_veiculo', 'emprestimo', 'consignado',
    'cartao', 'cheque_especial', 'consorcio', 'credito_rural', 'outro')),
  creditor text,
  principal_cents bigint not null default 0 check (principal_cents >= 0),
  rate_percent numeric(8, 4) check (rate_percent is null or rate_percent between 0 and 1000),
  rate_period text not null default 'mes' check (rate_period in ('mes', 'ano')),
  amortization text check (amortization in ('price', 'sac', 'outro')),
  installments_total int check (installments_total is null or installments_total between 1 and 600),
  installment_cents bigint check (installment_cents is null or installment_cents >= 0),
  first_due_on date,
  started_on date,
  asset_id uuid references public.fin_assets(id) on delete set null,
  project_id uuid references public.fin_projects(id) on delete set null,
  status text not null default 'ativa' check (status in ('ativa', 'quitada', 'renegociada')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.fin_imports (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account_id uuid not null references public.fin_accounts(id) on delete cascade,
  source text not null check (source in ('ofx', 'pdf', 'csv')),
  file_name text,
  period_start date,
  period_end date,
  lines_total int not null default 0,
  lines_new int not null default 0,
  created_at timestamptz not null default now()
);

-- Lançamentos: ligações novas (todas opcionais; nada muda para os registros antigos).
alter table public.finance_transactions
  add column account_id uuid references public.fin_accounts(id) on delete set null,
  add column category_id uuid references public.fin_categories(id) on delete set null,
  add column asset_id uuid references public.fin_assets(id) on delete set null,
  add column project_id uuid references public.fin_projects(id) on delete set null,
  add column debt_id uuid references public.fin_debts(id) on delete set null,
  add column reconciled boolean not null default false,
  add column auto_reconciled boolean not null default false;
create index finance_transactions_account_idx on public.finance_transactions(owner_id, account_id, occurred_on desc);
create index finance_transactions_asset_idx on public.finance_transactions(asset_id) where asset_id is not null;
create index finance_transactions_project_idx on public.finance_transactions(project_id) where project_id is not null;

-- Linhas do extrato importado (antes de virarem lançamento).
create table public.fin_statement_lines (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account_id uuid not null references public.fin_accounts(id) on delete cascade,
  import_id uuid references public.fin_imports(id) on delete set null,
  posted_on date not null,
  amount_cents bigint not null check (amount_cents <> 0),
  description text not null,
  fitid text not null,
  status text not null default 'pendente' check (status in ('pendente', 'conciliado', 'ignorado')),
  transaction_id uuid references public.finance_transactions(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (owner_id, account_id, fitid)
);
create index fin_statement_lines_status_idx on public.fin_statement_lines(owner_id, status, posted_on desc);

-- Movimentos do patrimônio: compra/aporte, venda/resgate, rendimento, despesa do bem, avaliação.
create table public.fin_asset_entries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  asset_id uuid not null references public.fin_assets(id) on delete cascade,
  kind text not null check (kind in ('compra', 'venda', 'rendimento', 'despesa', 'avaliacao')),
  entry_on date not null,
  quantity numeric(20, 8) check (quantity is null or quantity > 0),
  amount_cents bigint not null check (amount_cents >= 0),
  fees_cents bigint not null default 0 check (fees_cents >= 0),
  transaction_id uuid references public.finance_transactions(id) on delete cascade,
  notes text,
  created_at timestamptz not null default now()
);
create index fin_asset_entries_asset_idx on public.fin_asset_entries(asset_id, entry_on);
create unique index fin_asset_entries_one_per_tx on public.fin_asset_entries(transaction_id) where transaction_id is not null;

create table public.fin_debt_payments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  debt_id uuid not null references public.fin_debts(id) on delete cascade,
  paid_on date not null,
  amount_cents bigint not null check (amount_cents > 0),
  principal_cents bigint check (principal_cents is null or principal_cents >= 0),
  interest_cents bigint check (interest_cents is null or interest_cents >= 0),
  installment_no int,
  transaction_id uuid references public.finance_transactions(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index fin_debt_payments_debt_idx on public.fin_debt_payments(debt_id, paid_on);
create unique index fin_debt_payments_one_per_tx on public.fin_debt_payments(transaction_id) where transaction_id is not null;

-- Regras aprendidas: "descrição parecida" -> categoria/destino. auto = concilia sozinho.
create table public.fin_rules (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  pattern text not null check (length(pattern) between 2 and 80),
  kind text not null check (kind in ('despesa', 'receita')),
  category_id uuid references public.fin_categories(id) on delete cascade,
  description text,
  asset_id uuid references public.fin_assets(id) on delete set null,
  asset_entry_kind text check (asset_entry_kind in ('compra', 'venda', 'rendimento', 'despesa')),
  project_id uuid references public.fin_projects(id) on delete set null,
  debt_id uuid references public.fin_debts(id) on delete set null,
  auto boolean not null default true,
  hits int not null default 1,
  updated_at timestamptz not null default now(),
  unique (owner_id, pattern, kind)
);

-- ---------------------------------------------------------------- updated_at e RLS padronizados
do $$
declare t text;
begin
  foreach t in array array['fin_accounts', 'fin_categories', 'fin_projects', 'fin_assets', 'fin_debts'] loop
    execute format('create trigger %I before update on public.%I for each row execute function private.set_updated_at()', t || '_updated_at', t);
  end loop;
  foreach t in array array['fin_accounts', 'fin_categories', 'fin_projects', 'fin_assets', 'fin_debts', 'fin_imports',
                           'fin_statement_lines', 'fin_asset_entries', 'fin_debt_payments', 'fin_rules'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format($p$create policy "dono e profissional autorizado leem" on public.%I for select to authenticated
      using (owner_id = (select auth.uid()) or private.has_consent(owner_id, 'financas'))$p$, t);
    execute format($p$create policy "dono cria" on public.%I for insert to authenticated
      with check (owner_id = (select auth.uid()))$p$, t);
    execute format($p$create policy "dono edita" on public.%I for update to authenticated
      using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))$p$, t);
    execute format($p$create policy "dono apaga" on public.%I for delete to authenticated
      using (owner_id = (select auth.uid()))$p$, t);
  end loop;
end $$;

-- Ligações só para itens do mesmo dono (evita apontar para conta/bem de outra pessoa).
create or replace function private.fin_same_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new); k text; tbl text; v uuid; ok boolean;
begin
  foreach k in array array['account_id', 'category_id', 'asset_id', 'project_id', 'debt_id', 'transaction_id', 'import_id'] loop
    if not (j ? k) or (j ->> k) is null then continue; end if;
    v := (j ->> k)::uuid;
    tbl := case k when 'account_id' then 'fin_accounts' when 'category_id' then 'fin_categories' when 'asset_id' then 'fin_assets'
                  when 'project_id' then 'fin_projects' when 'debt_id' then 'fin_debts' when 'transaction_id' then 'finance_transactions'
                  else 'fin_imports' end;
    if tg_table_name = tbl then continue; end if;
    execute format('select exists (select 1 from public.%I where id = $1 and owner_id = $2)', tbl) into ok using v, new.owner_id;
    if not ok then raise exception 'Item vinculado não encontrado' using errcode = '42501'; end if;
  end loop;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['finance_transactions', 'fin_assets', 'fin_debts', 'fin_imports', 'fin_statement_lines',
                           'fin_asset_entries', 'fin_debt_payments', 'fin_rules'] loop
    execute format('create trigger %I before insert or update on public.%I for each row execute function private.fin_same_owner()', t || '_same_owner', t);
  end loop;
end $$;
revoke execute on function private.fin_same_owner from public, anon, authenticated;

-- Lançamento ligado a um bem de um projeto entra no projeto também.
create or replace function private.fin_tx_project()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.project_id is null and new.asset_id is not null then
    select project_id into new.project_id from public.fin_assets where id = new.asset_id;
  end if;
  if new.project_id is null and new.debt_id is not null then
    select project_id into new.project_id from public.fin_debts where id = new.debt_id;
  end if;
  return new;
end $$;
create trigger finance_transactions_project before insert or update of asset_id, debt_id, project_id on public.finance_transactions
  for each row execute function private.fin_tx_project();
revoke execute on function private.fin_tx_project from public, anon, authenticated;

-- ---------------------------------------------------------------- funções (rodam com as permissões de quem chama)
-- Texto "normalizado" da descrição do banco: minúsculas, sem números/datas/pontuação.
create or replace function public.fin_norm(_t text)
returns text language sql immutable set search_path = '' as $$
  select left(btrim(regexp_replace(regexp_replace(
    translate(lower(coalesce(_t, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'),
    '[^a-z ]', ' ', 'g'), '\s+', ' ', 'g')), 60)
$$;

-- Categorias iniciais (só na primeira vez).
create or replace function public.fin_seed_categories()
returns int language plpgsql security invoker set search_path = '' as $$
declare uid uuid := (select auth.uid()); total int;
begin
  if uid is null then return 0; end if;
  if exists (select 1 from public.fin_categories where owner_id = uid) then return 0; end if;
  insert into public.fin_categories (owner_id, kind, name)
  select uid, x.k, x.nm from (values
    ('despesa', 'Moradia'), ('despesa', 'Contas da casa (luz, água, internet)'), ('despesa', 'Supermercado'), ('despesa', 'Alimentação fora'),
    ('despesa', 'Transporte'), ('despesa', 'Combustível'), ('despesa', 'Saúde'), ('despesa', 'Educação'), ('despesa', 'Lazer'),
    ('despesa', 'Vestuário'), ('despesa', 'Cuidados pessoais'), ('despesa', 'Assinaturas'), ('despesa', 'Pets'),
    ('despesa', 'Impostos e taxas'), ('despesa', 'Seguros'), ('despesa', 'Tarifas bancárias'), ('despesa', 'Juros e encargos'),
    ('despesa', 'Presentes e doações'), ('despesa', 'Investimento em bens e projetos'), ('despesa', 'Pagamento de dívidas'),
    ('despesa', 'Outras despesas'),
    ('receita', 'Salário'), ('receita', 'Pró-labore'), ('receita', 'Honorários e serviços'), ('receita', 'Rendimentos'),
    ('receita', 'Aluguéis recebidos'), ('receita', 'Venda de bens'), ('receita', 'Receita rural'), ('receita', 'Reembolsos'),
    ('receita', 'Outras receitas'),
    ('transferencia', 'Transferência entre contas'), ('transferencia', 'Aplicação e resgate'), ('transferencia', 'Pagamento da fatura do cartão')
  ) as x(k, nm);
  get diagnostics total = row_count;
  return total;
end $$;

-- Concilia uma linha do extrato: cria o lançamento, liga ao bem/projeto/dívida e (se pedir) aprende a regra.
create or replace function public.fin_reconcile(_line uuid, _category uuid, _description text default null,
  _asset uuid default null, _asset_entry_kind text default null, _project uuid default null, _debt uuid default null,
  _learn boolean default true, _auto boolean default false)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  l public.fin_statement_lines;
  tx uuid;
  k text;
  cat_kind text;
  pat text;
begin
  select * into l from public.fin_statement_lines where id = _line and owner_id = (select auth.uid());
  if not found then raise exception 'Linha do extrato não encontrada'; end if;
  if l.status = 'conciliado' then return l.transaction_id; end if;
  k := case when l.amount_cents < 0 then 'despesa' else 'receita' end;
  if _category is not null then
    select kind into cat_kind from public.fin_categories where id = _category;
    if cat_kind is null then raise exception 'Categoria não encontrada'; end if;
    if cat_kind <> 'transferencia' and cat_kind <> k then raise exception 'A categoria é de % e o valor é de %', cat_kind, k; end if;
  end if;
  insert into public.finance_transactions (owner_id, kind, status, amount_cents, occurred_on, description, category, category_id,
    account_id, asset_id, project_id, debt_id, reconciled, auto_reconciled)
  values (l.owner_id, k, 'realizado', abs(l.amount_cents), l.posted_on, coalesce(nullif(btrim(_description), ''), l.description),
    (select name from public.fin_categories where id = _category), _category, l.account_id, _asset, _project, _debt, true, _auto)
  returning id into tx;
  if _asset is not null then
    insert into public.fin_asset_entries (owner_id, asset_id, kind, entry_on, amount_cents, transaction_id)
    values (l.owner_id, _asset, coalesce(_asset_entry_kind, case k when 'despesa' then 'compra' else 'rendimento' end), l.posted_on, abs(l.amount_cents), tx);
  end if;
  if _debt is not null and k = 'despesa' then
    insert into public.fin_debt_payments (owner_id, debt_id, paid_on, amount_cents, transaction_id)
    values (l.owner_id, _debt, l.posted_on, abs(l.amount_cents), tx);
  end if;
  update public.fin_statement_lines set status = 'conciliado', transaction_id = tx where id = l.id;
  if _learn and not _auto then
    pat := public.fin_norm(l.description);
    if length(pat) >= 2 then
      insert into public.fin_rules (owner_id, pattern, kind, category_id, description, asset_id, asset_entry_kind, project_id, debt_id)
      values (l.owner_id, pat, k, _category, nullif(btrim(_description), ''), _asset, _asset_entry_kind, _project, _debt)
      on conflict (owner_id, pattern, kind) do update set category_id = excluded.category_id, description = excluded.description,
        asset_id = excluded.asset_id, asset_entry_kind = excluded.asset_entry_kind, project_id = excluded.project_id,
        debt_id = excluded.debt_id, hits = public.fin_rules.hits + 1, updated_at = now();
    end if;
  end if;
  return tx;
end $$;

-- Concilia sozinho as linhas pendentes que batem com uma regra aprendida.
create or replace function public.fin_auto_reconcile(_account uuid default null)
returns int language plpgsql security invoker set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in
    select l.id, ru.category_id, ru.description, ru.asset_id, ru.asset_entry_kind, ru.project_id, ru.debt_id
      from public.fin_statement_lines l
      join public.fin_rules ru on ru.owner_id = l.owner_id and ru.auto
        and ru.pattern = public.fin_norm(l.description)
        and ru.kind = case when l.amount_cents < 0 then 'despesa' else 'receita' end
     where l.owner_id = (select auth.uid()) and l.status = 'pendente' and (_account is null or l.account_id = _account)
  loop
    perform public.fin_reconcile(r.id, r.category_id, r.description, r.asset_id, r.asset_entry_kind, r.project_id, r.debt_id, false, true);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Desfaz a conciliação: apaga o lançamento criado e devolve a linha para "pendente".
create or replace function public.fin_unreconcile(_line uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare tx uuid;
begin
  select transaction_id into tx from public.fin_statement_lines where id = _line and owner_id = (select auth.uid());
  update public.fin_statement_lines set status = 'pendente', transaction_id = null where id = _line and owner_id = (select auth.uid());
  if tx is not null then delete from public.finance_transactions where id = tx and owner_id = (select auth.uid()); end if;
end $$;

revoke execute on function public.fin_seed_categories, public.fin_reconcile, public.fin_auto_reconcile, public.fin_unreconcile from public, anon;
grant execute on function public.fin_norm, public.fin_seed_categories, public.fin_reconcile, public.fin_auto_reconcile, public.fin_unreconcile to authenticated;

-- ---------------------------------------------------------------- arquivos (extratos em PDF e declaração do IR)
do $$
begin
  if to_regclass('storage.objects') is null then return; end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('finance-files', 'finance-files', false, 15728640, array['application/pdf'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  execute $p$create policy "financas: dono envia arquivo" on storage.objects for insert to authenticated
    with check (bucket_id = 'finance-files' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  execute $p$create policy "financas: dono le arquivo" on storage.objects for select to authenticated
    using (bucket_id = 'finance-files' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  execute $p$create policy "financas: dono apaga arquivo" on storage.objects for delete to authenticated
    using (bucket_id = 'finance-files' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
end $$;
