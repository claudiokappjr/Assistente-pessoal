-- Descobrir o que a Meta cobra de verdade: cada envio guarda o id da mensagem (wamid)
-- e, quando a Meta avisa o status, guardamos se ela foi cobrada (billable) e em qual categoria.
alter table public.whatsapp_outbound_log
  add column wamid text unique,
  add column billable boolean,
  add column pricing_category text,
  add column pricing_type text;

-- Chamado pelo webhook (service_role) com o "pricing" que a Meta manda no status.
create or replace function public.whatsapp_log_pricing(_wamid text, _billable boolean, _category text, _type text)
returns void language sql security definer set search_path = '' as $$
  update public.whatsapp_outbound_log
     set billable = _billable, pricing_category = left(_category, 40), pricing_type = left(_type, 60)
   where wamid = _wamid;
$$;
revoke all on function public.whatsapp_log_pricing(text, boolean, text, text) from public, anon, authenticated;

create or replace function public.admin_whatsapp_usage()
returns jsonb language plpgsql security definer stable set search_path = '' as $$
declare start timestamptz := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
begin
  if not exists (select 1 from public.user_roles where user_id = (select auth.uid()) and role = 'admin') then
    raise exception 'Acesso negado' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'since', start,
    'reaction', (select count(*) from public.whatsapp_outbound_log where sent_at >= start and kind = 'reaction'),
    'text', (select count(*) from public.whatsapp_outbound_log where sent_at >= start and kind in ('text', 'interactive', 'outro')),
    'template', (select count(*) from public.whatsapp_outbound_log where sent_at >= start and kind = 'template'),
    'total', (select count(*) from public.whatsapp_outbound_log where sent_at >= start),
    -- O que a própria Meta informou (por tipo de mensagem): cobrada, grátis ou ainda sem informação.
    'meta', (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from (
       select kind as k, jsonb_build_object(
         'cobradas', count(*) filter (where billable),
         'gratis', count(*) filter (where billable = false),
         'sem_info', count(*) filter (where billable is null),
         'tipos', coalesce(jsonb_agg(distinct pricing_type) filter (where pricing_type is not null), '[]'::jsonb)) as v
       from public.whatsapp_outbound_log where sent_at >= start group by kind) x)
  );
end $$;
revoke all on function public.admin_whatsapp_usage() from public, anon;
grant execute on function public.admin_whatsapp_usage() to authenticated;
