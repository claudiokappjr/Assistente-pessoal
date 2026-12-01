-- O administrador liga/desliga módulos de qualquer usuário, por cima do plano,
-- e define o que um profissional pode atender (módulos com que ele trabalha).
-- A escolha do admin fica guardada à parte e vale mesmo quando o plano muda.

create table public.user_module_overrides (
  user_id uuid not null references auth.users(id) on delete cascade,
  module_key text not null references public.modules(key) on delete cascade,
  enabled boolean not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (user_id, module_key)
);
alter table public.user_module_overrides enable row level security;
-- Sem políticas: só as funções de admin abaixo mexem nesta tabela.
comment on table public.user_module_overrides is 'Módulo liberado ou bloqueado pelo admin para um usuário, por cima do plano.';

-- Plano primeiro; depois as escolhas do admin.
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
  insert into public.user_modules (user_id, module_key, enabled)
  select o.user_id, o.module_key, o.enabled
    from public.user_module_overrides o join public.modules m on m.key = o.module_key and m.is_active
   where o.user_id = _user
  on conflict (user_id, module_key) do update set enabled = excluded.enabled
   where public.user_modules.enabled is distinct from excluded.enabled;
end $$;

-- Lista para a tela do admin: por módulo, se está no plano, a escolha do admin e o resultado.
create or replace function public.admin_user_modules(_user uuid)
returns table (module_key text, name text, in_plan boolean, override boolean, enabled boolean, is_pro boolean, pro_allowed boolean)
language plpgsql stable security definer set search_path = '' as $$
declare _pro text[]; _is_pro boolean;
begin
  if not private.is_admin() then raise exception 'Acesso negado'; end if;
  select s.pro_modules into _pro
    from public.subscriptions s join public.plans p on p.id = s.plan_id
   where s.user_id = _user and p.audience = 'professional' and s.status <> 'canceled'
   order by s.created_at desc limit 1;
  _is_pro := _pro is not null;
  return query
    select m.key, m.name,
           exists (select 1 from public.subscriptions s join public.plan_modules pm on pm.plan_id = s.plan_id
                    where s.user_id = _user and s.status = 'active' and pm.module_key = m.key),
           o.enabled,
           coalesce(um.enabled, false),
           _is_pro,
           _is_pro and m.key = any(_pro)
      from public.modules m
      left join public.user_module_overrides o on o.user_id = _user and o.module_key = m.key
      left join public.user_modules um on um.user_id = _user and um.module_key = m.key
     where m.is_active
     order by m.sort_order nulls last, m.name;
end $$;

-- _mode: 'plano' (segue o plano), 'liberado' ou 'bloqueado'.
create or replace function public.admin_set_user_module(_user uuid, _module text, _mode text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Acesso negado'; end if;
  if not exists (select 1 from public.modules where key = _module and is_active) then raise exception 'Módulo inválido'; end if;
  if _mode = 'plano' then
    delete from public.user_module_overrides where user_id = _user and module_key = _module;
  elsif _mode in ('liberado', 'bloqueado') then
    insert into public.user_module_overrides (user_id, module_key, enabled, updated_by)
    values (_user, _module, _mode = 'liberado', (select auth.uid()))
    on conflict (user_id, module_key) do update set enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now();
  else
    raise exception 'Opção inválida';
  end if;
  perform private.sync_user_modules(_user);
end $$;

-- O que o profissional pode atender (módulos que ele usa com os clientes).
create or replace function public.admin_set_pro_module(_user uuid, _module text, _allowed boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare _sub uuid;
begin
  if not private.is_admin() then raise exception 'Acesso negado'; end if;
  if not exists (select 1 from public.modules where key = _module and is_active) then raise exception 'Módulo inválido'; end if;
  select s.id into _sub
    from public.subscriptions s join public.plans p on p.id = s.plan_id
   where s.user_id = _user and p.audience = 'professional' and s.status <> 'canceled'
   order by s.created_at desc limit 1;
  if _sub is null then raise exception 'Este usuário não tem plano de profissional. Use "Editar plano" para criar um.'; end if;
  update public.subscriptions
     set pro_modules = case when _allowed then (select array_agg(distinct x) from unnest(array_append(pro_modules, _module)) x)
                            else array_remove(pro_modules, _module) end
   where id = _sub;
end $$;

revoke execute on function public.admin_user_modules(uuid), public.admin_set_user_module(uuid, text, text), public.admin_set_pro_module(uuid, text, boolean) from public, anon;
revoke execute on function private.sync_user_modules(uuid) from public, anon;
