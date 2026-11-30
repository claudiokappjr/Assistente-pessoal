-- Implantação guiada de cliente pelo profissional.

-- Profissional cadastra o WhatsApp do cliente e recebe um código para o cliente ativar
-- (o cliente confirma mandando o código do próprio celular). Só para clientes vinculados.
create or replace function public.pro_onboard_whatsapp(_client uuid, _phone text)
returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); idn public.whatsapp_identities; c text;
begin
  if not exists (select 1 from public.professional_client_links where professional_id = me and client_id = _client and status in ('invited', 'active')) then
    raise exception 'Cliente não vinculado a você' using errcode = '42501';
  end if;
  if _phone !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'Número de WhatsApp inválido'; end if;
  select * into idn from public.whatsapp_identities where phone_e164 = _phone;
  if idn.id is not null and idn.user_id <> _client then raise exception 'Este número já está ligado a outra conta'; end if;
  if idn.id is not null and idn.verified_at is not null then return 'verificado'; end if;
  c := lpad(((('x' || substr(md5(gen_random_uuid()::text), 1, 8))::bit(32)::int & 2147483647) % 1000000)::text, 6, '0');
  if idn.id is null then
    insert into public.whatsapp_identities (user_id, phone_e164, verify_code, verify_expires_at) values (_client, _phone, c, now() + interval '7 days');
  else
    update public.whatsapp_identities set verify_code = c, verify_expires_at = now() + interval '7 days' where id = idn.id;
  end if;
  insert into public.audit_logs (actor_id, subject_id, action, table_name, changes)
  values (me, _client, 'whatsapp_onboard', 'whatsapp_identities', jsonb_build_object('motivo', 'profissional cadastrou o WhatsApp do cliente na implantação'));
  return c;
end $$;
revoke all on function public.pro_onboard_whatsapp(uuid, text) from public, anon;
grant execute on function public.pro_onboard_whatsapp(uuid, text) to authenticated;

-- Situação da implantação (sem dados de saúde): criou a senha, ativou o WhatsApp,
-- autorizou módulos, tem consulta marcada.
create or replace function public.pro_client_onboarding(_client uuid)
returns jsonb language plpgsql security definer stable set search_path = '' as $$
declare me uuid := (select auth.uid()); lk public.professional_client_links; r jsonb;
begin
  select * into lk from public.professional_client_links where professional_id = me and client_id = _client;
  if lk.id is null then raise exception 'Cliente não vinculado a você' using errcode = '42501'; end if;
  select jsonb_build_object(
    'link_status', lk.status,
    'name', (select full_name from public.profiles where id = _client),
    'email', (select email from auth.users where id = _client),
    'signed_in', (select last_sign_in_at is not null from auth.users where id = _client),
    'whatsapp', coalesce((select jsonb_build_object('status', case when w.verified_at is not null then 'verificado' else 'pendente' end,
                                 'phone_end', right(w.phone_e164, 4),
                                 -- número completo só para cliente que já aceitou o vínculo
                                 'phone', case when lk.status = 'active' then w.phone_e164 end)
                            from public.whatsapp_identities w where w.user_id = _client order by (w.verified_at is not null) desc, w.created_at desc limit 1),
                         jsonb_build_object('status', 'nenhum')),
    'granted', coalesce((select jsonb_agg(module_key) from public.consent_grants where professional_id = me and client_id = _client and revoked_at is null), '[]'),
    'pending', coalesce((select jsonb_agg(module_key) from public.consent_requests where professional_id = me and client_id = _client and status = 'pendente'), '[]'),
    'next_appointment', (select min(starts_at) from public.pro_appointments where owner_id = me and client_id = _client and starts_at > now() and status <> 'cancelada')
  ) into r;
  return r;
end $$;
revoke all on function public.pro_client_onboarding(uuid) from public, anon;
grant execute on function public.pro_client_onboarding(uuid) to authenticated;
