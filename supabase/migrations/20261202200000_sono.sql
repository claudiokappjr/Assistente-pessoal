-- Diário do sono (dentro de Saúde). Modelo do "diário do sono" usado em consultório:
-- horários da noite + tempo para pegar no sono + despertares, e o que pode atrapalhar
-- (cafeína, álcool, telas, cochilo...). O app calcula horas dormidas e eficiência e gera relatório.
-- Profissional só vê com a autorização de "saude". Admin não vê (dado de saúde).
create table public.sleep_logs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  night_of date not null,                     -- dia em que a pessoa foi deitar
  bed_time time not null,                     -- foi para a cama
  try_sleep_time time,                        -- apagou a luz / tentou dormir
  latency_min int check (latency_min between 0 and 720),      -- quanto tempo levou para pegar no sono
  awakenings int check (awakenings between 0 and 50),
  waso_min int check (waso_min between 0 and 720),            -- tempo acordado no meio da noite
  wake_time time not null,                    -- acordou de vez
  out_of_bed_time time,                       -- saiu da cama
  quality int check (quality between 1 and 5),
  rested int check (rested between 1 and 5),  -- como acordou (cansado → descansado)
  nap_min int check (nap_min between 0 and 600),
  caffeine_late boolean,                      -- café/energético depois das 16h
  alcohol boolean,
  screens boolean,                            -- celular/TV na cama
  heavy_meal boolean,                         -- jantou pesado/tarde
  exercise boolean,
  stress boolean,
  snoring boolean,                            -- ronco ou pausas na respiração (alguém percebeu)
  nightmares boolean,
  sleep_aid text check (length(sleep_aid) <= 200),           -- remédio/chá para dormir
  notes text check (length(notes) <= 2000),
  source_draft_id uuid unique references public.assistant_drafts(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, night_of)
);
create index sleep_logs_owner_idx on public.sleep_logs(owner_id, night_of desc);
create trigger sleep_logs_updated_at before update on public.sleep_logs for each row execute function private.set_updated_at();
alter table public.sleep_logs enable row level security;
revoke all on public.sleep_logs from anon;
grant select, insert, update, delete on public.sleep_logs to authenticated;
create policy "dono e profissional autorizado leem" on public.sleep_logs for select to authenticated
  using (owner_id = (select auth.uid()) or private.has_consent(owner_id, 'saude'));
create policy "dono cria" on public.sleep_logs for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "dono edita" on public.sleep_logs for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "dono apaga" on public.sleep_logs for delete to authenticated using (owner_id = (select auth.uid()));
