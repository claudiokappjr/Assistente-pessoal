-- Treino de musculação costuma vir só com séries/repetições, sem duração.
-- Sem duração não dava para estimar o gasto (ficava "sem_duracao" e o painel
-- de Nutrição mostrava 0). Agora a duração é estimada pelas séries
-- (~2 min por série com descanso; 2,5 min se forem muitas repetições) e fica
-- marcada como estimada, para a tela mostrar "~".
alter table public.exercise_logs add column if not exists duration_estimated boolean not null default false;

create or replace function private.exercise_kcal_status()
returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(new.sets, 0) > 0 and (
       coalesce(new.duration_min, 0) = 0
       or (tg_op = 'UPDATE' and new.duration_estimated and new.duration_min is not distinct from old.duration_min
           and (new.sets is distinct from old.sets or new.reps is distinct from old.reps))) then
    new.duration_min := greatest(2, ceil(new.sets * case when coalesce(new.reps, 0) >= 20 then 2.5 else 2 end))::int;
    new.duration_estimated := true;
  elsif tg_op = 'UPDATE' and new.duration_min is distinct from old.duration_min then
    new.duration_estimated := false;
  end if;

  if tg_op = 'INSERT' then
    new.kcal_status := case when new.kcal is not null then 'manual'
                            when coalesce(new.duration_min, 0) = 0 then 'sem_duracao' else 'pendente' end;
  elsif new.kcal_status is distinct from old.kcal_status then
    null;
  elsif new.kcal is distinct from old.kcal then
    new.kcal_status := 'manual';
  elsif new.activity is distinct from old.activity or new.duration_min is distinct from old.duration_min
     or new.intensity is distinct from old.intensity or new.distance_km is distinct from old.distance_km
     or new.load_kg is distinct from old.load_kg then
    new.kcal_status := case when coalesce(new.duration_min, 0) = 0 then 'sem_duracao' else 'pendente' end;
  end if;
  return new;
end $$;
revoke execute on function private.exercise_kcal_status from public, anon;

-- Treinos já registrados sem duração, mas com séries: estima agora.
update public.exercise_logs set sets = sets where kcal_status = 'sem_duracao' and coalesce(sets, 0) > 0;
