-- Novos registros pessoais:
--  * Cultura (Memórias): livros, séries, filmes, músicas, podcasts — resumo e nota de 0 a 10.
--  * Lugares (Memórias): restaurantes e lugares que quer ir ou já foi.
--  * Lista de compras livre (Nutrição): qualquer coisa para comprar, além das receitas.
-- Tudo também pelo assistente/WhatsApp ("li O Alquimista, nota 8", "quero ir no restaurante X",
-- "comprar leite e pão").

create table public.media_entries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null default 'livro' check (kind in ('livro', 'serie', 'filme', 'musica', 'podcast', 'outro')),
  title text not null check (length(btrim(title)) between 1 and 200),
  creator text check (length(creator) <= 200),
  status text not null default 'concluido' check (status in ('quero', 'andamento', 'concluido', 'abandonado')),
  rating numeric(3, 1) check (rating between 0 and 10),
  review text check (length(review) <= 5000),
  consumed_on date not null default (now() at time zone 'America/Sao_Paulo')::date,
  source_draft_id uuid unique references public.assistant_drafts(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index media_entries_owner_idx on public.media_entries(owner_id, consumed_on desc);

create table public.places (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  kind text not null default 'restaurante' check (kind in ('restaurante', 'bar', 'cafe', 'viagem', 'passeio', 'loja', 'outro')),
  city text check (length(city) <= 200),
  status text not null default 'quero_ir' check (status in ('quero_ir', 'fui')),
  rating numeric(3, 1) check (rating between 0 and 10),
  notes text check (length(notes) <= 3000),
  link text check (link is null or link ~ '^https?://'),
  visited_on date,
  source_draft_id uuid unique references public.assistant_drafts(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index places_owner_idx on public.places(owner_id, status);

create table public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  quantity text check (length(quantity) <= 60),
  done boolean not null default false,
  done_at timestamptz,
  item_order int not null default 0,
  source_draft_id uuid unique references public.assistant_drafts(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index shopping_items_owner_idx on public.shopping_items(owner_id, done);

do $$
declare t record;
begin
  for t in select * from (values ('media_entries', 'memorias'), ('places', 'memorias'), ('shopping_items', 'nutricao')) as x(tbl, module) loop
    execute format('create trigger %I before update on public.%I for each row execute function private.set_updated_at()', t.tbl || '_updated_at', t.tbl);
    execute format('alter table public.%I enable row level security', t.tbl);
    execute format('revoke all on public.%I from anon', t.tbl);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t.tbl);
    execute format($p$create policy "dono e profissional autorizado leem" on public.%I for select to authenticated
      using (owner_id = (select auth.uid()) or private.has_consent(owner_id, %L))$p$, t.tbl, t.module);
    execute format($p$create policy "dono cria" on public.%I for insert to authenticated with check (owner_id = (select auth.uid()))$p$, t.tbl);
    execute format($p$create policy "dono edita" on public.%I for update to authenticated
      using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))$p$, t.tbl);
    execute format($p$create policy "dono apaga" on public.%I for delete to authenticated using (owner_id = (select auth.uid()))$p$, t.tbl);
  end loop;
end $$;

-- Item comprado guarda quando foi marcado (itens marcados há mais de 7 dias somem da lista).
create or replace function private.shopping_done_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.done_at := case when new.done then coalesce(case when tg_op = 'UPDATE' and old.done then old.done_at end, now()) end;
  return new;
end $$;
create trigger shopping_items_done_at before insert or update on public.shopping_items
  for each row execute function private.shopping_done_at();

-- Rascunho confirmado -> registro (inclui cultura, lugar e compra).
create or replace function private.promote_draft(_d public.assistant_drafts)
returns void language plpgsql security definer set search_path = '' as $$
declare
  d jsonb := coalesce(_d.data, '{}'::jsonb);
  dt date := coalesce(private.try_date(d ->> 'data'), private.try_date(d ->> 'data_inicio'),
                      (_d.created_at at time zone 'America/Sao_Paulo')::date);
begin
  if _d.module_key is null then return; end if;

  if _d.module_key in ('saude', 'nutricao', 'exercicios') and _d.kind = 'peso' then
    if private.try_num(coalesce(d ->> 'peso_kg', d ->> 'peso')) between 20 and 400 then
      insert into public.body_weights (owner_id, measured_on, weight_kg, source_draft_id)
      values (_d.owner_id, dt, round(private.try_num(coalesce(d ->> 'peso_kg', d ->> 'peso')), 1), _d.id)
      on conflict (source_draft_id) do nothing;
    end if;

  elsif _d.module_key = 'financas' and _d.kind in ('despesa', 'receita', 'conta_a_pagar', 'conta_a_receber') then
    insert into public.finance_transactions (owner_id, kind, status, amount_cents, occurred_on, due_on, description,
                                             category, payment_method, installments, source_draft_id)
    values (_d.owner_id,
            case when _d.kind in ('receita', 'conta_a_receber') then 'receita' else 'despesa' end,
            case when _d.kind like 'conta_a_%' then 'previsto' else 'realizado' end,
            coalesce(round(private.try_num(d ->> 'valor_centavos'))::bigint, 0),
            dt, private.try_date(d ->> 'vencimento'),
            coalesce(nullif(d ->> 'descricao', ''), _d.title), d ->> 'categoria', d ->> 'forma_pagamento',
            nullif(round(private.try_num(d ->> 'parcelas')), 0)::int, _d.id)
    on conflict (source_draft_id) do nothing;

  elsif _d.module_key = 'agenda' then
    insert into public.agenda_events (owner_id, kind, title, starts_at, duration_min, location, with_whom, source_draft_id)
    values (_d.owner_id,
            case when _d.kind = 'lembrete' then 'lembrete' else 'compromisso' end,
            coalesce(nullif(d ->> 'titulo', ''), _d.title),
            (dt + coalesce(private.try_time(d ->> 'horario'), time '09:00')) at time zone 'America/Sao_Paulo',
            round(private.try_num(d ->> 'duracao_min'))::int, d ->> 'local', d ->> 'com_quem', _d.id)
    on conflict (source_draft_id) do nothing;

  elsif _d.module_key = 'exercicios' then
    insert into public.exercise_logs (owner_id, activity, performed_on, duration_min, sets, reps, load_kg, distance_km, source_draft_id)
    values (_d.owner_id, coalesce(nullif(d ->> 'atividade', ''), _d.title), dt,
            round(private.try_num(d ->> 'duracao_min'))::int, round(private.try_num(d ->> 'series'))::int,
            round(private.try_num(d ->> 'repeticoes'))::int, private.try_num(d ->> 'carga_kg'),
            private.try_num(d ->> 'distancia_km'), _d.id)
    on conflict (source_draft_id) do nothing;

  elsif _d.module_key = 'nutricao' and _d.kind = 'compra' then
    insert into public.shopping_items (owner_id, name, quantity, source_draft_id, item_order)
    select _d.owner_id, left(btrim(x.item), 120), case when x.n = 1 then nullif(d ->> 'quantidade', '') end, case when x.n = 1 then _d.id end, x.n
      from jsonb_array_elements_text(case when jsonb_typeof(d -> 'itens') = 'array' then d -> 'itens'
                                          else to_jsonb(regexp_split_to_array(coalesce(nullif(d ->> 'itens', ''), _d.title), '\s*[,;]\s*')) end) with ordinality as x(item, n)
     where btrim(x.item) <> ''
    on conflict (source_draft_id) do nothing;

  elsif _d.module_key = 'nutricao' then
    insert into public.food_logs (owner_id, kind, meal, items, water_ml, logged_on, logged_time, source_draft_id)
    values (_d.owner_id, case when _d.kind = 'agua' then 'agua' else 'refeicao' end,
            coalesce(d ->> 'refeicao', case when _d.kind = 'agua' then null else _d.title end),
            private.json_text_array(d -> 'alimentos'),
            round(private.try_num(d ->> 'quantidade_ml'))::int, dt, private.try_time(d ->> 'horario'), _d.id)
    on conflict (source_draft_id) do nothing;

  elsif _d.module_key = 'saude' and _d.kind = 'medicamento' then
    insert into public.medications (owner_id, name, dose, frequency, started_on, source_draft_id)
    values (_d.owner_id, coalesce(nullif(d ->> 'medicamento', ''), nullif(d ->> 'descricao', ''), _d.title),
            d ->> 'dose', d ->> 'frequencia', dt, _d.id)
    on conflict (source_draft_id) do nothing;

  elsif _d.module_key = 'saude' and _d.kind = 'consulta' then
    insert into public.consultations (owner_id, consulted_on, specialty, professional_name, location, summary, source_draft_id)
    values (_d.owner_id, dt, coalesce(nullif(d ->> 'especialidade', ''), 'Não informada'),
            d ->> 'profissional', d ->> 'local', coalesce(nullif(d ->> 'descricao', ''), _d.title), _d.id)
    on conflict (source_draft_id) do nothing;

  elsif _d.module_key = 'ciclo' and _d.kind = 'duracao_ciclo' then
    if round(private.try_num(coalesce(d ->> 'duracao_dias', d ->> 'duracao'))) between 18 and 60 then
      insert into public.cycle_settings (owner_id, cycle_length)
      values (_d.owner_id, round(private.try_num(coalesce(d ->> 'duracao_dias', d ->> 'duracao')))::int)
      on conflict (owner_id) do update set cycle_length = excluded.cycle_length;
    end if;

  elsif _d.module_key = 'saude' and _d.kind in ('sintoma', 'exame') then
    insert into public.health_entries (owner_id, kind, description, intensity, medication, dose, occurred_on, occurred_time, source_draft_id)
    values (_d.owner_id, _d.kind, coalesce(nullif(d ->> 'descricao', ''), _d.title),
            least(10, greatest(0, round(private.try_num(d ->> 'intensidade'))))::int,
            d ->> 'medicamento', d ->> 'dose', dt, private.try_time(d ->> 'horario'), _d.id)
    on conflict (source_draft_id) do nothing;

  elsif _d.module_key = 'psicanalise' and _d.kind in ('sonho', 'insight') then
    insert into public.psy_entries (owner_id, kind, content, emotions, occurred_on, source_draft_id)
    values (_d.owner_id, _d.kind, coalesce(nullif(d ->> 'relato', ''), _d.title),
            private.json_text_array(d -> 'emocoes'), dt, _d.id)
    on conflict (source_draft_id) do nothing;

  elsif _d.module_key = 'ciclo' and _d.kind in ('menstruacao', 'sintoma_ciclo') then
    insert into public.cycle_entries (owner_id, kind, started_on, flow, symptoms, intensity, source_draft_id)
    values (_d.owner_id, _d.kind, dt,
            case lower(coalesce(d ->> 'fluxo', '')) when 'leve' then 'leve' when 'moderado' then 'moderado'
                 when 'intenso' then 'intenso' else null end,
            private.json_text_array(d -> 'sintomas'),
            least(10, greatest(0, round(private.try_num(d ->> 'intensidade'))))::int, _d.id)
    on conflict (source_draft_id) do nothing;

  elsif _d.module_key = 'memorias' and _d.kind = 'cultura' then
    insert into public.media_entries (owner_id, kind, title, creator, status, rating, review, consumed_on, source_draft_id)
    values (_d.owner_id,
            case when d ->> 'tipo' in ('livro', 'serie', 'filme', 'musica', 'podcast') then d ->> 'tipo' else 'outro' end,
            coalesce(nullif(d ->> 'titulo', ''), _d.title), nullif(d ->> 'autor', ''),
            case when d ->> 'status' in ('quero', 'andamento', 'concluido', 'abandonado') then d ->> 'status' else 'concluido' end,
            case when private.try_num(d ->> 'nota') between 0 and 10 then round(private.try_num(d ->> 'nota') * 2) / 2 end,
            nullif(d ->> 'resumo', ''), dt, _d.id)
    on conflict (source_draft_id) do nothing;

  elsif _d.module_key = 'memorias' and _d.kind = 'lugar' then
    insert into public.places (owner_id, name, kind, city, status, rating, notes, visited_on, source_draft_id)
    values (_d.owner_id, coalesce(nullif(d ->> 'nome', ''), _d.title),
            case when d ->> 'tipo_lugar' in ('restaurante', 'bar', 'cafe', 'viagem', 'passeio', 'loja') then d ->> 'tipo_lugar' else 'outro' end,
            nullif(d ->> 'cidade', ''),
            case when d ->> 'status' = 'fui' then 'fui' else 'quero_ir' end,
            case when private.try_num(d ->> 'nota') between 0 and 10 then round(private.try_num(d ->> 'nota') * 2) / 2 end,
            nullif(d ->> 'observacao', ''), case when d ->> 'status' = 'fui' then dt end, _d.id)
    on conflict (source_draft_id) do nothing;

  elsif _d.module_key = 'memorias' then
    insert into public.memory_entries (owner_id, kind, content, tags, occurred_on, source_draft_id)
    values (_d.owner_id,
            case when _d.kind in ('nota', 'ideia', 'acontecimento') then _d.kind else 'nota' end,
            coalesce(nullif(d ->> 'texto', ''), _d.title), private.json_text_array(d -> 'tags'), dt, _d.id)
    on conflict (source_draft_id) do nothing;
  end if;
end $$;
revoke execute on function private.promote_draft from public, anon;
