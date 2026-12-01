-- =====================================================================
-- Planos, custos e regras de consumo
--  * ai_usage_log: custo de cada chamada de IA (só números, sem conteúdo).
--  * pricing_config: parâmetros da calculadora (dólar, preços, taxas...).
--  * Planos em pacotes (Essencial, Bem-estar, Completo) + plano interno do
--    cliente trazido pelo profissional (cliente_pro), com limites próprios.
--  * Publicar plano exige margem mínima no pior caso (trava).
--  * Reajuste: novos assinantes pagam o preço novo na hora; quem já assina
--    só depois de 30 dias de aviso. Redução vale na hora para todos.
--  * Cancelamento pelo próprio app e desistência em 7 dias (CDC art. 49).
-- =====================================================================

-- ---------------------------------------------------------------- consumo de IA
create table public.ai_usage_log (
  id bigint generated always as identity primary key,
  owner_id uuid references auth.users(id) on delete set null,
  fn text not null check (length(fn) <= 60),
  model text check (length(model) <= 80),
  tokens_in int not null default 0 check (tokens_in >= 0),
  tokens_out int not null default 0 check (tokens_out >= 0),
  created_at timestamptz not null default now()
);
create index ai_usage_log_owner_idx on public.ai_usage_log(owner_id, created_at);
create index ai_usage_log_fn_idx on public.ai_usage_log(fn, created_at);
alter table public.ai_usage_log enable row level security;
revoke all on public.ai_usage_log from anon, authenticated;

-- ---------------------------------------------------------------- parâmetros da calculadora
create table public.pricing_config (
  id boolean primary key default true check (id),
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
alter table public.pricing_config enable row level security;
revoke all on public.pricing_config from anon;
create policy "precos: admin le" on public.pricing_config for select to authenticated using ((select private.is_admin()));
create policy "precos: admin altera" on public.pricing_config for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
insert into public.pricing_config (data) values ('{
  "usd_brl": 5.20, "iof_pct": 3.5,
  "haiku_in": 0.10, "haiku_out": 0.50, "sonnet_in": 2.00, "sonnet_out": 10.00,
  "msg_cost_usd": 0.0013, "pdf_cost_usd": 0.08, "pdf_cost_worst_usd": 0.25,
  "wa_cost_usd": 0.0075, "wa_reacao_cobrada": "desconhecido",
  "uso_tipico_pct": 40,
  "cartao_pct": 2.99, "cartao_fixo": 0.49,
  "imposto_pct": 6, "fixo_mes": 260, "assinantes_previstos": 50,
  "margem_minima_pct": 40
}');

-- ---------------------------------------------------------------- planos
alter table public.plans
  add column description text check (length(description) <= 500),
  add column published boolean not null default false,
  add column highlight boolean not null default false,
  add column internal boolean not null default false,
  add column calc jsonb;
comment on column public.plans.published is 'Aparece na página de preços e no cadastro.';
comment on column public.plans.internal is 'Plano de uso interno (ex.: cliente trazido pelo profissional); nunca é vendido.';
comment on column public.plans.calc is 'Resultado da calculadora no momento da publicação (auditoria).';

-- Pacotes do usuário final. O "individual" existente vira o Completo (mantém quem já assina).
update public.plans set name = 'Completo', sort_order = 30,
  description = 'Todos os módulos: agenda, finanças, saúde, nutrição, exercícios, ciclo, psicologia e memórias.',
  limits = limits || '{"mensagens_ia_mes": 600, "pdfs_mes": 10}'::jsonb,
  price_monthly_cents = coalesce(price_monthly_cents, 3490), price_yearly_cents = coalesce(price_yearly_cents, 35880)
 where key = 'individual';
insert into public.plans (key, name, audience, sort_order, description, limits, price_monthly_cents, price_yearly_cents) values
  ('essencial', 'Essencial', 'individual', 10, 'Agenda, finanças e memórias organizadas pelo WhatsApp.', '{"mensagens_ia_mes": 300, "pdfs_mes": 5}', 1990, 19900),
  ('bem_estar', 'Bem-estar', 'individual', 20, 'Saúde, nutrição, exercícios, ciclo e psicologia, com agenda.', '{"mensagens_ia_mes": 300, "pdfs_mes": 5}', 2490, 24900)
on conflict (key) do nothing;
insert into public.plans (key, name, audience, sort_order, description, limits, internal) values
  ('cliente_pro', 'Cliente do profissional', 'individual', 90, 'Acesso incluído no plano do profissional.', '{"mensagens_ia_mes": 150, "pdfs_mes": 2}', true)
on conflict (key) do nothing;
insert into public.plan_modules (plan_id, module_key)
select p.id, m.key from public.plans p join public.modules m on
  (p.key = 'essencial' and m.key in ('agenda', 'financas', 'memorias'))
  or (p.key = 'bem_estar' and m.key in ('agenda', 'saude', 'nutricao', 'exercicios', 'ciclo', 'psicanalise'))
  or p.key = 'cliente_pro'
on conflict do nothing;

update public.plans set name = 'Start', price_monthly_cents = coalesce(price_monthly_cents, 6900),
  limits = limits || '{"mensagens_ia_mes": 300, "pdfs_mes": 10, "cliente_extra_cents": 490}'::jsonb,
  description = 'Prontuário com modelos, agenda, implantação guiada e app para até 10 clientes.' where key = 'pro_10';
update public.plans set name = 'Pro', price_monthly_cents = coalesce(price_monthly_cents, 12900),
  limits = limits || '{"mensagens_ia_mes": 300, "pdfs_mes": 20, "cliente_extra_cents": 490}'::jsonb,
  description = 'Tudo do Start, vídeo-consulta e cobranças, para até 30 clientes.' where key = 'pro_30';
update public.plans set name = 'Clínica',
  limits = limits || '{"mensagens_ia_mes": 600, "pdfs_mes": 40, "cliente_extra_cents": 490}'::jsonb,
  description = 'Para clínicas: até 100 clientes acompanhados.' where key = 'pro_100';

-- ---------------------------------------------------------------- assinaturas
alter table public.subscriptions
  add column billing_cycle text not null default 'mensal' check (billing_cycle in ('mensal', 'anual')),
  add column price_cents bigint check (price_cents >= 0),
  add column pending_price_cents bigint check (pending_price_cents >= 0),
  add column pending_effective_at timestamptz,
  add column price_notice_at timestamptz,
  add column cancel_requested_at timestamptz,
  add column cancel_reason text check (length(cancel_reason) <= 500),
  add column refund_requested boolean not null default false;
comment on column public.subscriptions.price_cents is 'Quanto esta pessoa paga por ciclo (mensal ou anual).';

-- Quem veio pelo profissional usa o plano interno do cliente (limites próprios).
create or replace function private.sponsored_plan()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.source = 'professional' then
    select id into new.plan_id from public.plans where key = 'cliente_pro';
  end if;
  return new;
end $$;
create trigger subscriptions_sponsored_plan before insert or update of source, plan_id on public.subscriptions
  for each row execute function private.sponsored_plan();
update public.subscriptions set plan_id = (select id from public.plans where key = 'cliente_pro') where source = 'professional';

-- Módulos liberados = módulos dos planos ativos da pessoa (pacotes).
create or replace function private.sync_user_modules(_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.user_modules (user_id, module_key, enabled)
  select distinct _user, pm.module_key, true
    from public.subscriptions s join public.plan_modules pm on pm.plan_id = s.plan_id
    join public.modules m on m.key = pm.module_key and m.is_active
   where s.user_id = _user and s.status = 'active'
  on conflict (user_id, module_key) do update set enabled = true where public.user_modules.enabled is distinct from true;
  update public.user_modules um set enabled = false
   where um.user_id = _user and um.enabled
     and not exists (select 1 from public.subscriptions s join public.plan_modules pm on pm.plan_id = s.plan_id
                      where s.user_id = _user and s.status = 'active' and pm.module_key = um.module_key);
end $$;

-- Limite do plano (o maior entre as assinaturas ativas; sem limite = null).
create or replace function private.plan_limit(_user uuid, _key text)
returns int language sql stable security definer set search_path = '' as $$
  select case when bool_or(p.limits ? _key) then max((p.limits ->> _key)::int) end
    from public.subscriptions s join public.plans p on p.id = s.plan_id
   where s.user_id = _user and s.status = 'active';
$$;

create or replace function private.month_start()
returns timestamptz language sql stable set search_path = '' as $$
  select date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
$$;

-- Chamado pelas funções de IA (service_role) antes de ler um PDF.
create or replace function public.ai_quota_check(_user uuid, _kind text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _limit int; _used int;
begin
  if _kind <> 'pdf' then raise exception 'Tipo inválido'; end if;
  _limit := private.plan_limit(_user, 'pdfs_mes');
  select count(*) into _used from public.ai_usage_log
   where owner_id = _user and fn in ('finance-doc-parse', 'health-doc-parse') and created_at >= private.month_start();
  return jsonb_build_object('allowed', _limit is null or _used < _limit, 'used', _used, 'limit', _limit);
end $$;
revoke all on function public.ai_quota_check(uuid, text) from public, anon, authenticated;

-- Reajustes que já venceram o aviso e cancelamentos no fim do período.
create or replace function private.apply_due_billing()
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.subscriptions set price_cents = pending_price_cents, pending_price_cents = null, pending_effective_at = null
   where pending_effective_at is not null and pending_effective_at <= now();
  update public.subscriptions set status = 'canceled', canceled_at = coalesce(canceled_at, now())
   where status = 'active' and cancel_requested_at is not null and current_period_end is not null and current_period_end <= now();
end $$;

-- ---------------------------------------------------------------- admin: salvar/publicar plano
create or replace function public.admin_save_plan(_p jsonb, _publish boolean default null, _margin_worst numeric default null, _calc jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _plan public.plans; _old_m bigint; _old_y bigint; _new_m bigint; _new_y bigint;
  _min numeric; _up int := 0; _down int := 0; _mods text[];
begin
  if not private.is_admin() then raise exception 'Acesso negado' using errcode = '42501'; end if;
  if coalesce(_p ->> 'key', '') !~ '^[a-z0-9_]{2,40}$' then raise exception 'Código do plano inválido (use letras minúsculas, números e _)'; end if;
  select (data ->> 'margem_minima_pct')::numeric into _min from public.pricing_config;

  select * into _plan from public.plans where key = _p ->> 'key';
  _old_m := _plan.price_monthly_cents; _old_y := _plan.price_yearly_cents;
  _new_m := case when _p ? 'price_monthly_cents' then nullif(_p ->> 'price_monthly_cents', '')::bigint else _old_m end;
  _new_y := case when _p ? 'price_yearly_cents' then nullif(_p ->> 'price_yearly_cents', '')::bigint else _old_y end;

  if coalesce(_publish, _plan.published, false) and not coalesce((_p ->> 'internal')::boolean, _plan.internal, false) then
    if _new_m is null then raise exception 'Defina o preço mensal antes de publicar'; end if;
    if _margin_worst is null or _margin_worst < _min then
      raise exception 'Trava: a margem no pior caso (% %%) está abaixo do mínimo de % %%. Aumente o preço ou reduza os limites.', round(coalesce(_margin_worst, 0), 1), _min;
    end if;
  end if;

  if _plan.id is null then
    insert into public.plans (key, name, audience, sort_order) values (_p ->> 'key', coalesce(nullif(_p ->> 'name', ''), _p ->> 'key'),
      coalesce(nullif(_p ->> 'audience', ''), 'individual')::public.plan_audience, coalesce((_p ->> 'sort_order')::int, 50))
    returning * into _plan;
  end if;
  update public.plans set
    name = coalesce(nullif(_p ->> 'name', ''), name),
    audience = coalesce(nullif(_p ->> 'audience', '')::public.plan_audience, audience),
    description = coalesce(_p ->> 'description', description),
    price_monthly_cents = _new_m, price_yearly_cents = _new_y,
    limits = coalesce(_p -> 'limits', limits),
    highlight = coalesce((_p ->> 'highlight')::boolean, highlight),
    sort_order = coalesce((_p ->> 'sort_order')::int, sort_order),
    published = coalesce(_publish, published),
    is_active = case when _publish then true else is_active end,
    calc = coalesce(_calc, calc)
   where id = _plan.id;
  if _p ? 'modules' then
    select coalesce(array_agg(x), '{}') into _mods from jsonb_array_elements_text(_p -> 'modules') x
     where x in (select key from public.modules);
    delete from public.plan_modules where plan_id = _plan.id and not (module_key = any (_mods));
    insert into public.plan_modules (plan_id, module_key) select _plan.id, unnest(_mods) on conflict do nothing;
    perform private.sync_user_modules(s.user_id) from public.subscriptions s where s.plan_id = _plan.id and s.status = 'active';
  end if;

  -- Quem já assina e paga: aumento só após 30 dias de aviso; redução vale já.
  update public.subscriptions s set price_cents = coalesce(s.price_cents, case s.billing_cycle when 'anual' then _old_y else _old_m end)
   where s.plan_id = _plan.id and s.source = 'payment' and s.status in ('active', 'past_due');
  with c as (
    select s.id, case s.billing_cycle when 'anual' then _new_y else _new_m end as novo from public.subscriptions s
     where s.plan_id = _plan.id and s.source = 'payment' and s.status in ('active', 'past_due') and s.price_cents is not null)
  update public.subscriptions s set pending_price_cents = c.novo, price_notice_at = now(),
         pending_effective_at = greatest(now() + interval '30 days', coalesce(s.current_period_end, now()))
    from c where c.id = s.id and c.novo is not null and c.novo > s.price_cents
     and s.pending_price_cents is distinct from c.novo;
  get diagnostics _up = row_count;
  with c as (
    select s.id, case s.billing_cycle when 'anual' then _new_y else _new_m end as novo from public.subscriptions s
     where s.plan_id = _plan.id and s.source = 'payment' and s.status in ('active', 'past_due'))
  update public.subscriptions s set price_cents = c.novo, pending_price_cents = null, pending_effective_at = null
    from c where c.id = s.id and c.novo is not null and c.novo < s.price_cents;
  get diagnostics _down = row_count;
  return jsonb_build_object('plan_id', _plan.id, 'aviso_aumento', _up, 'reducao_imediata', _down);
end $$;
revoke all on function public.admin_save_plan(jsonb, boolean, numeric, jsonb) from public, anon;
grant execute on function public.admin_save_plan(jsonb, boolean, numeric, jsonb) to authenticated;

create or replace function public.admin_unpublish_plan(_key text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Acesso negado' using errcode = '42501'; end if;
  update public.plans set published = false where key = _key;
end $$;
revoke all on function public.admin_unpublish_plan(text) from public, anon;
grant execute on function public.admin_unpublish_plan(text) to authenticated;

-- ---------------------------------------------------------------- admin: consumo medido
create or replace function public.admin_cost_measurements()
returns jsonb language plpgsql security definer stable set search_path = '' as $$
declare since timestamptz := now() - interval '90 days';
begin
  if not private.is_admin() then raise exception 'Acesso negado' using errcode = '42501'; end if;
  return jsonb_build_object(
    'mensagens', (select jsonb_build_object(
        'total', count(*),
        'revisadas', count(*) filter (where model like '%→%'),
        'h_in', round(avg(tokens_in) filter (where model not like '%→%')), 'h_out', round(avg(tokens_out) filter (where model not like '%→%')),
        'r_in', round(avg(tokens_in) filter (where model like '%→%')), 'r_out', round(avg(tokens_out) filter (where model like '%→%')))
      from public.assistant_messages where created_at >= since and tokens_in is not null),
    'por_usuario', (select jsonb_build_object('media', round(avg(n)), 'maior', max(n), 'usuarios', count(*)) from (
        select owner_id, count(*) n from public.assistant_messages where created_at >= now() - interval '30 days' group by owner_id) x),
    'funcoes', (select coalesce(jsonb_agg(jsonb_build_object('fn', fn, 'model', model, 'n', n, 'in', ain, 'out', aout, 'max_in', mxin, 'max_out', mxout) order by fn), '[]'::jsonb) from (
        select fn, model, count(*) n, round(avg(tokens_in)) ain, round(avg(tokens_out)) aout, max(tokens_in) mxin, max(tokens_out) mxout
          from public.ai_usage_log where created_at >= since group by fn, model) f),
    'whatsapp', (select coalesce(jsonb_object_agg(kind, jsonb_build_object('n', n, 'cobradas', c, 'gratis', g)), '{}'::jsonb) from (
        select kind, count(*) n, count(*) filter (where billable) c, count(*) filter (where billable = false) g
          from public.whatsapp_outbound_log where sent_at >= since group by kind) w),
    'assinantes', (select count(*) from public.subscriptions where status = 'active' and source = 'payment')
  );
end $$;
revoke all on function public.admin_cost_measurements() from public, anon;
grant execute on function public.admin_cost_measurements() to authenticated;

-- Cancelamentos, desistências e reajustes agendados (para o admin acompanhar e estornar).
create or replace function public.admin_billing_requests()
returns table (subscription_id uuid, user_name text, plan_name text, status public.subscription_status, price_cents bigint,
               pending_price_cents bigint, pending_effective_at timestamptz, cancel_requested_at timestamptz,
               refund_requested boolean, cancel_reason text, started_at timestamptz)
language plpgsql security definer stable set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Acesso negado' using errcode = '42501'; end if;
  return query
  select s.id, pr.full_name, p.name, s.status, s.price_cents, s.pending_price_cents, s.pending_effective_at,
         s.cancel_requested_at, s.refund_requested, s.cancel_reason, s.started_at
    from public.subscriptions s join public.plans p on p.id = s.plan_id left join public.profiles pr on pr.id = s.user_id
   where s.refund_requested or s.cancel_requested_at is not null or s.pending_price_cents is not null
   order by coalesce(s.cancel_requested_at, s.price_notice_at) desc nulls last
   limit 200;
end $$;
revoke all on function public.admin_billing_requests() from public, anon;
grant execute on function public.admin_billing_requests() to authenticated;

-- ---------------------------------------------------------------- página de preços (pública)
create or replace function public.public_plans()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'key', p.key, 'name', p.name, 'audience', p.audience, 'description', p.description,
    'price_monthly_cents', p.price_monthly_cents, 'price_yearly_cents', p.price_yearly_cents,
    'highlight', p.highlight, 'limits', p.limits,
    'modules', (select coalesce(jsonb_agg(jsonb_build_object('key', m.key, 'name', m.name) order by m.sort_order), '[]'::jsonb)
                  from public.plan_modules pm join public.modules m on m.key = pm.module_key and m.is_active where pm.plan_id = p.id)
  ) order by p.audience, p.sort_order), '[]'::jsonb)
  from public.plans p where p.published and p.is_active and not p.internal and p.price_monthly_cents is not null;
$$;
grant execute on function public.public_plans() to anon, authenticated;

-- ---------------------------------------------------------------- minha assinatura
create or replace function public.my_plan_usage()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _uid uuid := (select auth.uid()); _s record;
begin
  if _uid is null then raise exception 'Não autenticado' using errcode = '42501'; end if;
  perform private.apply_due_billing();
  select s.*, p.name as plan_name, p.key as plan_key, p.limits, sp.full_name as sponsor_name into _s
    from public.subscriptions s join public.plans p on p.id = s.plan_id left join public.profiles sp on sp.id = s.sponsor_id
   where s.user_id = _uid and s.status in ('active', 'past_due', 'pending_payment')
   order by (s.status = 'active') desc, s.created_at desc limit 1;
  if _s.id is null then return null; end if;
  return jsonb_build_object(
    'plan_name', _s.plan_name, 'plan_key', _s.plan_key, 'status', _s.status, 'source', _s.source, 'sponsor_name', _s.sponsor_name,
    'billing_cycle', _s.billing_cycle, 'price_cents', _s.price_cents,
    'pending_price_cents', _s.pending_price_cents, 'pending_effective_at', _s.pending_effective_at,
    'started_at', _s.started_at, 'current_period_end', _s.current_period_end,
    'cancel_requested_at', _s.cancel_requested_at, 'refund_requested', _s.refund_requested,
    'can_withdraw', _s.source = 'payment' and _s.started_at is not null and _s.started_at > now() - interval '7 days' and _s.cancel_requested_at is null,
    'msgs_limit', private.plan_limit(_uid, 'mensagens_ia_mes'),
    'msgs_used', (select count(*) from public.assistant_messages where owner_id = _uid and created_at >= private.month_start()),
    'pdfs_limit', private.plan_limit(_uid, 'pdfs_mes'),
    'pdfs_used', (select count(*) from public.ai_usage_log where owner_id = _uid and fn in ('finance-doc-parse', 'health-doc-parse') and created_at >= private.month_start())
  );
end $$;
revoke all on function public.my_plan_usage() from public, anon;
grant execute on function public.my_plan_usage() to authenticated;

-- Cancelar (no fim do período pago) ou desistir em até 7 dias (reembolso integral).
create or replace function public.request_cancellation(_reason text default null, _withdraw boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare _uid uuid := (select auth.uid()); _s public.subscriptions;
begin
  select * into _s from public.subscriptions where user_id = _uid and status in ('active', 'past_due', 'pending_payment')
   order by (status = 'active') desc, created_at desc limit 1;
  if _s.id is null then raise exception 'Você não tem assinatura para cancelar'; end if;
  if _s.source <> 'payment' then
    raise exception 'Seu acesso é incluído pelo seu profissional ou pela administração. Fale com eles para encerrar.';
  end if;
  if _withdraw then
    if _s.started_at is null or _s.started_at <= now() - interval '7 days' then
      raise exception 'O prazo de 7 dias para desistir já passou. Você ainda pode cancelar a renovação.';
    end if;
    update public.subscriptions set status = 'canceled', canceled_at = now(), cancel_requested_at = now(),
           refund_requested = true, cancel_reason = left(_reason, 500)
     where id = _s.id;
    return jsonb_build_object('result', 'desistencia');
  end if;
  update public.subscriptions set cancel_requested_at = now(), cancel_reason = left(_reason, 500),
         status = case when current_period_end is null or current_period_end <= now() or status = 'pending_payment' then 'canceled' else status end,
         canceled_at = case when current_period_end is null or current_period_end <= now() or status = 'pending_payment' then now() else canceled_at end
   where id = _s.id;
  return jsonb_build_object('result', 'cancelado', 'ate', _s.current_period_end);
end $$;
revoke all on function public.request_cancellation(text, boolean) from public, anon;
grant execute on function public.request_cancellation(text, boolean) to authenticated;

create or replace function public.undo_cancellation()
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.subscriptions set cancel_requested_at = null, cancel_reason = null
   where user_id = (select auth.uid()) and status = 'active' and cancel_requested_at is not null and not refund_requested;
  if not found then raise exception 'Não há cancelamento para desfazer'; end if;
end $$;
revoke all on function public.undo_cancellation() from public, anon;
grant execute on function public.undo_cancellation() to authenticated;
