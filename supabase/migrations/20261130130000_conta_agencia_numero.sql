-- Conta bancária pelas características (tipo, banco, agência, conta), sem precisar inventar um nome.
alter table public.fin_accounts add column agency text check (length(agency) <= 12);
alter table public.fin_accounts add column account_number text check (length(account_number) <= 24);
alter table public.fin_accounts add column name_is_auto boolean not null default false;

-- Preenche agência e conta das contas que já têm "Banco 001 Ag 0957 Conta 6236-7" (vindas do IR).
update public.fin_accounts set
  agency = coalesce(agency, substring(account_ref from '(?i)ag[eê]?n?c?i?a?\.?\s*([0-9]{1,6}(-[0-9xX])?)')),
  account_number = coalesce(account_number, substring(account_ref from '(?i)conta\s*([0-9.]{1,20}-?[0-9xX]?)')),
  bank_code = coalesce(bank_code, substring(account_ref from '(?i)banco\s*([0-9]{3})'))
 where account_ref ~* 'ag' or account_ref ~* 'conta';

-- Nome automático: "Conta corrente Banco do Brasil · Ag 0957 · Conta 6236-7".
-- Nome em branco = automático; nome digitado = apelido (fica como a pessoa escreveu).
create or replace function private.fin_account_autoname()
returns trigger language plpgsql set search_path = '' as $$
declare kind_label text; gen text;
begin
  kind_label := case new.kind when 'corrente' then 'Conta corrente' when 'poupanca' then 'Poupança' when 'cartao' then 'Cartão'
                  when 'investimento' then 'Conta investimento' when 'carteira' then 'Carteira' else 'Conta' end;
  gen := btrim(concat_ws(' · ',
    btrim(kind_label || ' ' || coalesce((select b.name from public.fin_banks b where b.id = new.bank_id), new.bank, '')),
    case when nullif(btrim(new.agency), '') is not null then 'Ag ' || btrim(new.agency) end,
    case when nullif(btrim(new.account_number), '') is not null then (case when new.kind = 'cartao' then 'final ' else 'Conta ' end) || btrim(new.account_number) end));
  if new.name is null or btrim(new.name) = '' then
    new.name := left(gen, 80); new.name_is_auto := true;
  elsif tg_op = 'UPDATE' and old.name_is_auto and new.name = old.name then
    new.name := left(gen, 80);
  elsif tg_op = 'UPDATE' and new.name is distinct from old.name then
    new.name_is_auto := false;
  end if;
  return new;
end $$;
create trigger fin_accounts_autoname before insert or update on public.fin_accounts for each row execute function private.fin_account_autoname();
