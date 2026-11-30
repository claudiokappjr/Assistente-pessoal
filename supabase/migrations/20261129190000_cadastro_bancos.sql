-- Cadastro de bancos: cada conta aponta para um banco (sem nomes duplicados como "Banco do brasil" / "Banco do Brasil").
create table public.fin_banks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  code text check (length(code) <= 5),
  cnpj text check (length(cnpj) <= 20),
  aliases text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index fin_banks_owner_name on public.fin_banks(owner_id, lower(name));
create trigger fin_banks_updated_at before update on public.fin_banks for each row execute function private.set_updated_at();
alter table public.fin_banks enable row level security;
revoke all on public.fin_banks from anon;
grant select, insert, update, delete on public.fin_banks to authenticated;
create policy "dono e profissional autorizado leem" on public.fin_banks for select to authenticated
  using (owner_id = (select auth.uid()) or private.has_consent(owner_id, 'financas'));
create policy "dono cria" on public.fin_banks for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "dono edita" on public.fin_banks for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "dono apaga" on public.fin_banks for delete to authenticated using (owner_id = (select auth.uid()));

alter table public.fin_accounts add column bank_id uuid references public.fin_banks(id) on delete set null;

-- Bancos mais comuns (código, CNPJ e apelidos para reconhecer nomes vindos do IR/extrato).
create or replace function private.fin_default_banks()
returns table (name text, code text, cnpj text, aliases text[]) language sql immutable set search_path = '' as $$
  values
    ('Banco do Brasil', '001', '00.000.000/0001-91', array['banco do brasil', 'bb ', 'bb', 'rende facil']),
    ('Caixa Econômica Federal', '104', '00.360.305/0001-04', array['caixa economica', 'caixa', 'cef']),
    ('Bradesco', '237', '60.746.948/0001-12', array['bradesco']),
    ('Itaú', '341', '60.701.190/0001-04', array['itau']),
    ('Santander', '033', '90.400.888/0001-42', array['santander']),
    ('Nubank', '260', '18.236.120/0001-58', array['nubank', 'nu pagamentos']),
    ('Banco Inter', '077', '00.416.968/0001-01', array['inter ', 'banco inter']),
    ('C6 Bank', '336', '31.872.495/0001-72', array['c6']),
    ('XP Investimentos', '102', '02.332.886/0001-04', array['xp ', 'xp']),
    ('BTG Pactual', '208', '30.306.294/0001-45', array['btg']),
    ('Mercado Pago', '323', '10.573.521/0001-91', array['mercado pago', 'mercadopago']),
    ('PagBank', '290', '08.561.701/0001-01', array['pagbank', 'pagseguro']),
    ('Sicoob', '756', null, array['sicoob', 'bancoob']),
    ('Sicredi', '748', null, array['sicredi']),
    ('Banrisul', '041', '92.702.067/0001-96', array['banrisul']),
    ('Safra', '422', '58.160.789/0001-28', array['safra']),
    ('Banco Original', '212', '92.894.922/0001-08', array['original']),
    ('Rico', null, null, array['rico']),
    ('Avenue Securities', null, '61.384.004/0001-05', array['avenue'])
$$;

-- Liga cada conta sem banco ao banco certo (pelo código "Banco 001", CNPJ ou nome); cria o banco se não existir.
create or replace function public.fin_match_banks()
returns int language plpgsql security invoker set search_path = '' as $$
declare me uuid := (select auth.uid()); a record; b uuid; n int := 0; txt text; bcode text;
begin
  insert into public.fin_banks (owner_id, name, code, cnpj, aliases)
  select me, d.name, d.code, d.cnpj, d.aliases from private.fin_default_banks() d
   where not exists (select 1 from public.fin_banks x where x.owner_id = me and lower(x.name) = lower(d.name));
  for a in select id, name, bank, account_ref from public.fin_accounts where owner_id = me and bank_id is null loop
    txt := ' ' || public.fin_norm(coalesce(a.bank, '') || ' ' || a.name) || ' ';
    bcode := substring(coalesce(a.account_ref, '') from '(?i)banco\s*0*(\d{1,3})');
    b := null;
    if bcode is not null then
      select f.id into b from public.fin_banks f where f.owner_id = me and ltrim(f.code, '0') = bcode order by f.created_at limit 1;
    end if;
    if b is null and a.account_ref ~ '\d{2}\.\d{3}\.\d{3}/\d{4}-\d{2}' then
      select id into b from public.fin_banks where owner_id = me and cnpj = substring(a.account_ref from '\d{2}\.\d{3}\.\d{3}/\d{4}-\d{2}') limit 1;
    end if;
    if b is null then
      select id into b from public.fin_banks f where f.owner_id = me
         and exists (select 1 from unnest(f.aliases || array[public.fin_norm(f.name)]) al where txt like '% ' || btrim(al) || ' %')
       order by length(f.name) desc limit 1;
    end if;
    if b is null and nullif(btrim(a.bank), '') is not null then
      select id into b from public.fin_banks where owner_id = me and public.fin_norm(name) = public.fin_norm(a.bank) limit 1;
      if b is null then
        insert into public.fin_banks (owner_id, name) values (me, btrim(a.bank)) returning id into b;
      end if;
    end if;
    if b is not null then
      update public.fin_accounts set bank_id = b, bank = (select name from public.fin_banks where id = b) where id = a.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.fin_match_banks() from public, anon;
grant execute on function public.fin_match_banks() to authenticated;

-- O banco da conta precisa ser do mesmo dono.
create or replace function private.fin_account_bank_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.bank_id is not null and not exists (select 1 from public.fin_banks where id = new.bank_id and owner_id = new.owner_id) then
    raise exception 'Banco não encontrado' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger fin_accounts_bank_owner before insert or update of bank_id on public.fin_accounts for each row execute function private.fin_account_bank_owner();
