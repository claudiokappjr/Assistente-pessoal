-- Convite para criar a senha (cliente cadastrado só com o e-mail).
-- O link é nosso (/convite/<código>): vale 14 dias e só é gasto quando a pessoa salva a senha,
-- então a "prévia" do WhatsApp ao colar o link não estraga o convite.
-- Guardamos só o hash do código. Só o servidor (Edge Function) lê e grava esta tabela.
create table public.account_invites (
  token_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index account_invites_user_idx on public.account_invites (user_id);
alter table public.account_invites enable row level security;
revoke all on public.account_invites from anon, authenticated;

-- Boas-vindas (instalar, nome, dados básicos, religião) só para quem entra a partir de agora:
-- quem já usa o app não passa por ela.
update public.profiles set onboarded_at = coalesce(onboarded_at, now()) where onboarded_at is null;

-- Profissional vê quais clientes dele ainda não entraram (para mostrar o link de cadastro na lista).
create or replace function public.pro_clients_never_signed_in()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select l.client_id
    from public.professional_client_links l
    join auth.users u on u.id = l.client_id
   where l.professional_id = auth.uid() and l.status in ('invited', 'active') and u.last_sign_in_at is null
$$;
revoke all on function public.pro_clients_never_signed_in() from public, anon;
grant execute on function public.pro_clients_never_signed_in() to authenticated;
