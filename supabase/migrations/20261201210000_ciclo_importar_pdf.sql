-- Importar o PDF do app antigo de ciclo conta como leitura de arquivo (limite de PDFs do plano)
-- e entra no custo de PDFs da calculadora (não em "outras IA").
create or replace function public.ai_quota_check(_user uuid, _kind text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare _limit int; _used int;
begin
  if _kind <> 'pdf' then raise exception 'Tipo inválido'; end if;
  _limit := private.plan_limit(_user, 'pdfs_mes');
  select count(*) into _used from public.ai_usage_log
   where owner_id = _user and fn in ('finance-doc-parse', 'health-doc-parse', 'cycle-import') and created_at >= private.month_start();
  return jsonb_build_object('allowed', _limit is null or _used < _limit, 'used', _used, 'limit', _limit);
end $$;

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
    'pdfs_used', (select count(*) from public.ai_usage_log where owner_id = _uid and fn in ('finance-doc-parse', 'health-doc-parse', 'cycle-import') and created_at >= private.month_start())
  );
end $$;

create or replace function public.admin_cost_extras()
returns jsonb language plpgsql security definer stable set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Acesso negado' using errcode = '42501'; end if;
  return jsonb_build_object(
    'por_usuario', (select coalesce(jsonb_agg(jsonb_build_object('h_in', h_in, 'h_out', h_out, 's_in', s_in, 's_out', s_out)), '[]'::jsonb) from (
        select sum(tokens_in) filter (where model not like '%sonnet%') h_in, sum(tokens_out) filter (where model not like '%sonnet%') h_out,
               sum(tokens_in) filter (where model like '%sonnet%') s_in, sum(tokens_out) filter (where model like '%sonnet%') s_out
          from public.ai_usage_log
         where created_at >= now() - interval '30 days' and owner_id is not null
           and fn not in ('finance-doc-parse', 'health-doc-parse', 'cycle-import', 'content-refresh')
         group by owner_id) u),
    'usuarios_ativos', (select count(distinct owner_id) from (
        select owner_id from public.assistant_messages where created_at >= now() - interval '30 days'
        union select owner_id from public.ai_usage_log where created_at >= now() - interval '30 days' and owner_id is not null) x),
    'conteudo', (select jsonb_build_object(
        'h_in', coalesce(sum(tokens_in) filter (where model not like '%sonnet%'), 0), 'h_out', coalesce(sum(tokens_out) filter (where model not like '%sonnet%'), 0),
        's_in', coalesce(sum(tokens_in) filter (where model like '%sonnet%'), 0), 's_out', coalesce(sum(tokens_out) filter (where model like '%sonnet%'), 0))
      from public.ai_usage_log where fn = 'content-refresh' and created_at >= now() - interval '31 days')
  );
end $$;
