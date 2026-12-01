-- Registro de finanças vindo do assistente (app ou WhatsApp) agora cai na conta,
-- categoria e projeto certos: a IA recebe os nomes cadastrados pela pessoa e devolve
-- o nome exato; aqui o nome vira o vínculo. Nome que não existe fica sem vínculo
-- (nada é inventado) e a pessoa ajusta no Extrato.
create or replace function private.fin_tx_link_from_draft()
returns trigger language plpgsql security definer set search_path = '' as $$
declare d jsonb; _kind text;
begin
  if new.source_draft_id is null then return new; end if;
  select data into d from public.assistant_drafts where id = new.source_draft_id and owner_id = new.owner_id;
  if d is null then return new; end if;
  if new.account_id is null and nullif(btrim(d ->> 'conta'), '') is not null then
    select id into new.account_id from public.fin_accounts
     where owner_id = new.owner_id and not archived and lower(btrim(name)) = lower(btrim(d ->> 'conta')) limit 1;
  end if;
  if new.project_id is null and nullif(btrim(d ->> 'projeto'), '') is not null then
    select id into new.project_id from public.fin_projects
     where owner_id = new.owner_id and status <> 'cancelado' and lower(btrim(name)) = lower(btrim(d ->> 'projeto')) limit 1;
  end if;
  if new.category_id is null and nullif(btrim(new.category), '') is not null then
    _kind := new.kind;
    select id, name into new.category_id, new.category from public.fin_categories
     where owner_id = new.owner_id and not archived and merged_into is null and kind = _kind
       and lower(btrim(name)) = lower(btrim(new.category)) limit 1;
    if new.category_id is null then new.category := d ->> 'categoria'; end if;
  end if;
  return new;
end $$;
revoke execute on function private.fin_tx_link_from_draft from public, anon;

create trigger finance_tx_link_from_draft before insert on public.finance_transactions
  for each row execute function private.fin_tx_link_from_draft();
