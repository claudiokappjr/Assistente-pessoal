-- Ligação entre módulos: o que se registra num aparece no outro.
-- 1) Histórico de peso (Saúde, Nutrição e Exercícios usam o mesmo): o peso mais
--    recente atualiza as metas; mudar o peso nas metas vira um registro.
-- 2) Retorno marcado numa consulta (Saúde) vira compromisso na Agenda.
-- 3) Consulta marcada pelo profissional aparece na Agenda do cliente.
-- 4) Assistente entende "pesei 80 kg" e "meu ciclo dura 36 dias".

create table public.body_weights (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  measured_on date not null default (now() at time zone 'America/Sao_Paulo')::date,
  weight_kg numeric(5,1) not null check (weight_kg between 20 and 400),
  notes text check (length(notes) <= 500),
  source_draft_id uuid unique references public.assistant_drafts(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index body_weights_owner_idx on public.body_weights(owner_id, measured_on desc);
create trigger body_weights_updated_at before update on public.body_weights for each row execute function private.set_updated_at();
alter table public.body_weights enable row level security;
revoke all on public.body_weights from anon;
create policy "peso: dono e profissional autorizado leem" on public.body_weights for select to authenticated
  using (owner_id = (select auth.uid()) or private.has_consent(owner_id, 'saude')
         or private.has_consent(owner_id, 'nutricao') or private.has_consent(owner_id, 'exercicios'));
create policy "peso: dono gerencia" on public.body_weights for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Peso mais recente -> metas (usadas nas contas de calorias).
create or replace function private.body_weight_to_goals()
returns trigger language plpgsql security definer set search_path = '' as $$
declare latest numeric;
begin
  -- O registro que acabou de entrar vale se não houver nenhum de data posterior.
  if exists (select 1 from public.body_weights where owner_id = new.owner_id and measured_on > new.measured_on) then
    select weight_kg into latest from public.body_weights where owner_id = new.owner_id
      order by measured_on desc, created_at desc limit 1;
  else
    latest := new.weight_kg;
  end if;
  insert into public.wellness_goals (owner_id, weight_kg) values (new.owner_id, latest)
    on conflict (owner_id) do update set weight_kg = excluded.weight_kg
    where public.wellness_goals.weight_kg is distinct from excluded.weight_kg;
  return null;
end $$;
create trigger body_weights_to_goals after insert or update of weight_kg, measured_on on public.body_weights
  for each row execute function private.body_weight_to_goals();

-- Peso mudado nas metas -> registro no histórico (se diferente do último).
create or replace function private.goals_weight_to_history()
returns trigger language plpgsql security definer set search_path = '' as $$
declare latest numeric;
begin
  if new.weight_kg is null or new.weight_kg not between 20 and 400 then return null; end if;
  if tg_op = 'UPDATE' and new.weight_kg is not distinct from old.weight_kg then return null; end if;
  select weight_kg into latest from public.body_weights where owner_id = new.owner_id
    order by measured_on desc, created_at desc limit 1;
  if latest is distinct from round(new.weight_kg, 1) then
    insert into public.body_weights (owner_id, weight_kg, notes) values (new.owner_id, round(new.weight_kg, 1), 'Informado nas metas');
  end if;
  return null;
end $$;
create trigger wellness_goals_weight_history after insert or update of weight_kg on public.wellness_goals
  for each row execute function private.goals_weight_to_history();

-- Agenda ligada a consultas.
alter table public.agenda_events
  add column consultation_id uuid unique references public.consultations(id) on delete cascade,
  add column pro_appointment_id uuid unique references public.pro_appointments(id) on delete cascade;

create or replace function private.consultation_return_to_agenda()
returns trigger language plpgsql security definer set search_path = '' as $$
declare t text := 'Retorno: ' || coalesce(nullif(btrim(new.professional_name), ''), new.specialty);
begin
  if new.next_return_on is null then
    update public.agenda_events set done = true where consultation_id = new.id and not done;
    return null;
  end if;
  insert into public.agenda_events (owner_id, kind, title, starts_at, location, consultation_id, notes)
  values (new.owner_id, 'compromisso', t, (new.next_return_on + time '09:00') at time zone 'America/Sao_Paulo',
          new.location, new.id, 'Criado a partir da consulta em Saúde. Ajuste o horário se precisar.')
  on conflict (consultation_id) do update set
    title = excluded.title, location = excluded.location, done = false,
    -- mantém o horário que a pessoa ajustou; muda só a data
    starts_at = (new.next_return_on + (public.agenda_events.starts_at at time zone 'America/Sao_Paulo')::time) at time zone 'America/Sao_Paulo';
  return null;
end $$;
create trigger consultations_return_to_agenda after insert or update of next_return_on, professional_name, specialty, location
  on public.consultations for each row execute function private.consultation_return_to_agenda();

create or replace function private.pro_appointment_to_client_agenda()
returns trigger language plpgsql security definer set search_path = '' as $$
declare pro text;
begin
  if new.client_id is null then return null; end if;
  select coalesce(nullif(btrim(full_name), ''), 'profissional') into pro from public.profiles where id = new.owner_id;
  insert into public.agenda_events (owner_id, kind, title, starts_at, duration_min, location, with_whom, done, pro_appointment_id)
  values (new.client_id, 'compromisso',
          case when new.status = 'cancelada' then 'Cancelada: consulta com ' else 'Consulta com ' end || coalesce(pro, 'profissional'),
          new.starts_at, new.duration_min,
          case when new.mode = 'online' then 'Online (link em Minhas consultas)' else new.location end,
          pro, new.status <> 'agendada', new.id)
  on conflict (pro_appointment_id) do update set
    title = excluded.title, starts_at = excluded.starts_at, duration_min = excluded.duration_min,
    location = excluded.location, done = excluded.done;
  return null;
end $$;
create trigger pro_appointments_to_client_agenda after insert or update of starts_at, duration_min, mode, location, status, client_id
  on public.pro_appointments for each row execute function private.pro_appointment_to_client_agenda();

-- Retornos já marcados e consultas futuras já existentes entram na agenda.
insert into public.agenda_events (owner_id, kind, title, starts_at, location, consultation_id, notes)
select owner_id, 'compromisso', 'Retorno: ' || coalesce(nullif(btrim(professional_name), ''), specialty),
       (next_return_on + time '09:00') at time zone 'America/Sao_Paulo', location, id,
       'Criado a partir da consulta em Saúde. Ajuste o horário se precisar.'
from public.consultations where next_return_on >= (now() at time zone 'America/Sao_Paulo')::date
on conflict (consultation_id) do nothing;
insert into public.agenda_events (owner_id, kind, title, starts_at, duration_min, location, with_whom, pro_appointment_id)
select a.client_id, 'compromisso', 'Consulta com ' || coalesce(nullif(btrim(p.full_name), ''), 'profissional'), a.starts_at, a.duration_min,
       case when a.mode = 'online' then 'Online (link em Minhas consultas)' else a.location end, p.full_name, a.id
from public.pro_appointments a left join public.profiles p on p.id = a.owner_id
where a.client_id is not null and a.status = 'agendada' and a.starts_at >= now()
on conflict (pro_appointment_id) do nothing;

-- Peso que já estava nas metas vira o primeiro ponto do histórico.
insert into public.body_weights (owner_id, measured_on, weight_kg, notes)
select owner_id, (updated_at at time zone 'America/Sao_Paulo')::date, round(weight_kg, 1), 'Informado nas metas'
from public.wellness_goals g where weight_kg between 20 and 400
  and not exists (select 1 from public.body_weights b where b.owner_id = g.owner_id);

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

  elsif _d.module_key = 'memorias' then
    insert into public.memory_entries (owner_id, kind, content, tags, occurred_on, source_draft_id)
    values (_d.owner_id,
            case when _d.kind in ('nota', 'ideia', 'acontecimento') then _d.kind else 'nota' end,
            coalesce(nullif(d ->> 'texto', ''), _d.title), private.json_text_array(d -> 'tags'), dt, _d.id)
    on conflict (source_draft_id) do nothing;
  end if;
end $$;
revoke execute on function private.promote_draft from public, anon;
