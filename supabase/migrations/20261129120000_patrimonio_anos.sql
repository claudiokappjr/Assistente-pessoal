-- Patrimônio por ano: guarda os valores da declaração do IR (31/12 do ano anterior e do ano-calendário)
-- também nas contas e dívidas, para mostrar a evolução lado a lado com a situação de hoje. Só acréscimos.
alter table public.fin_assets add column irpf_year int check (irpf_year between 1990 and 2100);
alter table public.fin_accounts
  add column irpf_year int check (irpf_year between 1990 and 2100),
  add column irpf_value_prev_cents bigint,
  add column irpf_value_cents bigint,
  add column irpf_code text,
  add column notes text;
alter table public.fin_debts
  add column irpf_year int check (irpf_year between 1990 and 2100),
  add column irpf_value_prev_cents bigint,
  add column irpf_value_cents bigint;

-- Bens já trazidos de uma declaração: descobre o ano pela primeira compra "Saldo da declaração".
update public.fin_assets a set irpf_year = extract(year from e.entry_on)::int
  from public.fin_asset_entries e
 where e.asset_id = a.id and a.irpf_year is null and a.irpf_code is not null and e.notes like 'Saldo da declaração%';
update public.fin_debts set irpf_year = extract(year from started_on)::int, irpf_value_cents = principal_cents
 where irpf_year is null and started_on is not null and notes like 'Saldo devedor em 31/12/%';
