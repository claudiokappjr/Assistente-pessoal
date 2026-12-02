-- Cadastrar o aparelho para avisos: se o mesmo celular já estava ligado a outra conta
-- (ex.: trocou de login), passa a avisar só a conta que está usando agora.
create or replace function public.push_register(_endpoint text, _p256dh text, _auth text, _ua text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'Não autenticado'; end if;
  if _endpoint !~ '^https://' or length(_endpoint) > 1000 or length(_p256dh) > 200 or length(_auth) > 100 then raise exception 'Aparelho inválido'; end if;
  insert into public.push_subscriptions (owner_id, endpoint, p256dh, auth, user_agent)
  values ((select auth.uid()), _endpoint, _p256dh, _auth, left(_ua, 200))
  on conflict (endpoint) do update set owner_id = excluded.owner_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent, created_at = now();
end $$;
revoke execute on function public.push_register from public, anon;
grant execute on function public.push_register to authenticated;
