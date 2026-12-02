-- Sugestões:
--  * Compra com dia marcado pelo assistente ("comprar kit de carne na terça") também aparece na Agenda,
--    como lembrete com check (antes ia só para a lista de compras).
--  * Sugestão implantada guarda quando foi implantada (o app mostra o check verde).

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
    -- Com dia marcado ("comprar na terça"), também vira lembrete na Agenda (aparece no calendário e dá para dar check).
    if private.try_date(d ->> 'data') is not null then
      insert into public.agenda_events (owner_id, kind, title, starts_at, location, source_draft_id)
      values (_d.owner_id, 'lembrete',
              left('Comprar: ' || coalesce(
                (select string_agg(btrim(x), ', ') from jsonb_array_elements_text(case when jsonb_typeof(d -> 'itens') = 'array' then d -> 'itens' else '[]'::jsonb end) x),
                nullif(d ->> 'itens', ''), _d.title), 200),
              (dt + coalesce(private.try_time(d ->> 'horario'), time '09:00')) at time zone 'America/Sao_Paulo',
              nullif(d ->> 'local', ''), _d.id)
      on conflict (source_draft_id) do nothing;
    end if;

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

-- Compras já confirmadas com dia futuro e sem lembrete: cria agora.
insert into public.agenda_events (owner_id, kind, title, starts_at, location, source_draft_id)
select d.owner_id, 'lembrete',
       left('Comprar: ' || coalesce((select string_agg(btrim(x), ', ') from jsonb_array_elements_text(case when jsonb_typeof(d.data -> 'itens') = 'array' then d.data -> 'itens' else '[]'::jsonb end) x), d.title), 200),
       (private.try_date(d.data ->> 'data') + coalesce(private.try_time(d.data ->> 'horario'), time '09:00')) at time zone 'America/Sao_Paulo',
       nullif(d.data ->> 'local', ''), d.id
  from public.assistant_drafts d
 where d.module_key = 'nutricao' and d.kind = 'compra' and d.status = 'confirmed'
   and private.try_date(d.data ->> 'data') >= (now() at time zone 'America/Sao_Paulo')::date
on conflict (source_draft_id) do nothing;

alter table public.suggestions add column if not exists done_at timestamptz;
create or replace function private.suggestion_done_at() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'feita' and old.status is distinct from 'feita' then new.done_at := now();
  elsif new.status <> 'feita' then new.done_at := null; end if;
  return new;
end $$;
drop trigger if exists suggestion_done_at on public.suggestions;
create trigger suggestion_done_at before update of status on public.suggestions
  for each row execute function private.suggestion_done_at();
update public.suggestions set done_at = updated_at where status = 'feita' and done_at is null;
