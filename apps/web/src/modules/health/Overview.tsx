import { Apple, CalendarClock, Dumbbell, Pill } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { todayISO } from '../config'
import { WeightCard } from '../wellness/WeightCard'
import { HealthProfileCard } from '../wellness/HealthProfile'

const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const fmt = (n: number) => Math.round(n).toLocaleString('pt-BR')

interface Data {
  food: { kcal: number | null; logged_on: string }[]
  ex: { duration_min: number | null; kcal: number | null }[]
  meds: { name: string; dose: string | null }[]
  next: { title: string; starts_at: string }[]
}

function Box({ icon: I, title, to, children }: { icon: typeof Apple; title: string; to?: string; children: ReactNode }) {
  return (
    <section className="card">
      <div className="mb-1 flex items-center gap-2"><I className="size-5 text-brand-600" /><h3 className="flex-1 text-sm font-semibold">{title}</h3>{to && <Link to={to} className="text-xs font-semibold text-brand-700 dark:text-brand-300">abrir →</Link>}</div>
      {children}
    </section>
  )
}

/** Resumo da Saúde: junta o que foi registrado em Nutrição, Exercícios, Remédios e Agenda. */
export function HealthOverview({ owner, readOnly }: { owner: string; readOnly: boolean }) {
  const [d, setD] = useState<Data | null>(null)
  useEffect(() => {
    const from = addDays(todayISO(), -6)
    void Promise.all([
      supabase.from('food_logs').select('kcal, logged_on').eq('owner_id', owner).gte('logged_on', from),
      supabase.from('exercise_logs').select('duration_min, kcal').eq('owner_id', owner).gte('performed_on', from),
      supabase.from('medications').select('name, dose').eq('owner_id', owner).or(`ended_on.is.null,ended_on.gte.${todayISO()}`).order('name'),
      supabase.from('agenda_events').select('title, starts_at').eq('owner_id', owner).eq('done', false)
        .or('consultation_id.not.is.null,pro_appointment_id.not.is.null').gte('starts_at', new Date().toISOString()).order('starts_at').limit(3),
    ]).then(([f, e, m, a]) => setD({ food: (f.data ?? []) as Data['food'], ex: (e.data ?? []) as Data['ex'], meds: (m.data ?? []) as Data['meds'], next: (a.data ?? []) as Data['next'] }))
  }, [owner])

  const none = readOnly ? 'Sem registros (ou sem autorização para este módulo).' : 'Nada registrado nos últimos 7 dias.'
  const foodDays = d ? new Set(d.food.filter((x) => x.kcal).map((x) => x.logged_on)).size : 0
  const kcal = d ? d.food.reduce((s, x) => s + (Number(x.kcal) || 0), 0) : 0
  const exMin = d ? d.ex.reduce((s, x) => s + (x.duration_min ?? 0), 0) : 0
  const exKcal = d ? d.ex.reduce((s, x) => s + (Number(x.kcal) || 0), 0) : 0

  return (
    <div className="space-y-4">
      <p className="text-sm text-stone-500">O que você registra em outros módulos aparece aqui junto: peso, alimentação, treinos, remédios e próximas consultas.</p>
      <HealthProfileCard owner={owner} readOnly={readOnly} />
      <WeightCard owner={owner} readOnly={readOnly} />
      <div className="grid gap-4 md:grid-cols-2">
        <Box icon={Apple} title="Alimentação · 7 dias" to={readOnly ? undefined : '/app/nutricao'}>
          {!d ? null : foodDays ? <p className="text-sm">Média de <b>{fmt(kcal / foodDays)} kcal</b> por dia, em {foodDays} dia(s) com registro.</p> : <p className="text-sm text-stone-500">{none}</p>}
        </Box>
        <Box icon={Dumbbell} title="Exercícios · 7 dias" to={readOnly ? undefined : '/app/exercicios'}>
          {!d ? null : d.ex.length ? <p className="text-sm"><b>{d.ex.length}</b> treino(s), <b>{fmt(exMin)} min</b>{exKcal > 0 && <> e cerca de <b>{fmt(exKcal)} kcal</b> gastas</>}.</p> : <p className="text-sm text-stone-500">{none}</p>}
        </Box>
        <Box icon={Pill} title="Remédios em uso">
          {!d ? null : d.meds.length ? <ul className="text-sm">{d.meds.slice(0, 6).map((m) => <li key={m.name}>• {m.name}{m.dose && <span className="text-stone-500"> — {m.dose}</span>}</li>)}</ul> : <p className="text-sm text-stone-500">Nenhum remédio em uso cadastrado.</p>}
        </Box>
        <Box icon={CalendarClock} title="Próximas consultas" to={readOnly ? undefined : '/app/agenda'}>
          {!d ? null : d.next.length ? (
            <ul className="text-sm">{d.next.map((n) => <li key={n.starts_at + n.title}>• {new Date(n.starts_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })} — {n.title}</li>)}</ul>
          ) : <p className="text-sm text-stone-500">Nenhuma. Retornos marcados em Consultas e consultas marcadas pelo seu profissional entram aqui e na Agenda.</p>}
        </Box>
      </div>
    </div>
  )
}
