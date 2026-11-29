-- Aplicação automática da própria conta (ex.: BB Rende Fácil): o dinheiro continua no saldo da conta
-- (é assim que aparece na declaração do IR). Esses movimentos não mudam o saldo nem contam como
-- gasto/receita. Só acréscimos.
alter table public.fin_categories add column affects_balance boolean not null default true;

-- Categoria "neutra" de cada usuário (cria na primeira vez).
create or replace function public.fin_neutral_category()
returns uuid language plpgsql security invoker set search_path = '' as $$
declare c uuid; uid uuid := (select auth.uid());
begin
  select id into c from public.fin_categories where owner_id = uid and kind = 'transferencia' and not affects_balance order by created_at limit 1;
  if c is null then
    insert into public.fin_categories (owner_id, kind, name, affects_balance)
    values (uid, 'transferencia', 'Aplicação automática da conta (Rende Fácil)', false)
    on conflict (owner_id, kind, name) do update set affects_balance = false, archived = false returning id into c;
  end if;
  return c;
end $$;
revoke execute on function public.fin_neutral_category from public, anon;
grant execute on function public.fin_neutral_category to authenticated;

-- Quem já tem categorias ganha a nova.
insert into public.fin_categories (owner_id, kind, name, affects_balance)
select distinct owner_id, 'transferencia', 'Aplicação automática da conta (Rende Fácil)', false from public.fin_categories
on conflict (owner_id, kind, name) do nothing;

-- Novos usuários: já vem nas categorias iniciais.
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
  perform public.fin_neutral_category();
  return total + 1;
end $$;

-- Conciliação automática: regras aprendidas + movimentos do Rende Fácil (aplicação/resgate).
create or replace function public.fin_auto_reconcile(_account uuid default null)
returns int language plpgsql security invoker set search_path = '' as $$
declare r record; n int := 0; neutral uuid;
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
