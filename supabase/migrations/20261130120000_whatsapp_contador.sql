-- Contador de mensagens enviadas pelo WhatsApp (só tipo e data, sem conteúdo nem número da pessoa),
-- para acompanhar o custo: a Meta dá 1.000 mensagens de atendimento grátis por mês por número.
create table public.whatsapp_outbound_log (
  id bigint generated always as identity primary key,
  sent_at timestamptz not null default now(),
  kind text not null check (kind in ('text', 'reaction', 'interactive', 'template', 'outro')),
  phone_number_id text
);
create index whatsapp_outbound_log_sent_idx on public.whatsapp_outbound_log(sent_at);
alter table public.whatsapp_outbound_log enable row level security;
revoke all on public.whatsapp_outbound_log from anon, authenticated;

-- Resumo do mês (fuso de Brasília) só para administradores.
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
    'total', (select count(*) from public.whatsapp_outbound_log where sent_at >= start)
  );
end $$;
revoke all on function public.admin_whatsapp_usage() from public, anon;
grant execute on function public.admin_whatsapp_usage() to authenticated;
