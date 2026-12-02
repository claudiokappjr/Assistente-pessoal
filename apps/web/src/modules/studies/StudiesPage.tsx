import { BookOpenCheck, CalendarPlus, Check, ChevronLeft, ChevronRight, Clock, GraduationCap, Plus, RefreshCw, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { Alert, EmptyState, PageHeader, Spinner } from '../../components/ui'
import { errorMessage, supabase } from '../../lib/supabase'
import { todayISO } from '../config'
import { addDays, buildPlan, weeklyMinutes, type Prefs, type Slot, type Topic } from './schedule'

interface Session { id: string; topic_id: string | null; kind: 'estudo' | 'revisao'; planned_on: string; start_time: string | null; minutes: number; done: boolean; agenda_event_id: string | null }
const WD = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const PRIO: Record<number, string> = { 3: 'Alta', 2: 'Média', 1: 'Baixa' }
const DEFAULT_PREFS: Prefs = { mode: 'livre', minutes_per_day: 60, weekdays: [1, 2, 3, 4, 5], preferred_time: '19:00', session_minutes: 50, reviews: true }
const br = (d: string) => d.split('-').reverse().slice(0, 2).join('/')
const hm = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}` : `${m} min`)
const dayName = (d: string) => new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`)).replace('.', '')
const weekStart = (d: string) => addDays(d, -new Date(`${d}T12:00:00Z`).getUTCDay())

export function StudiesPage({ ownerId }: { ownerId?: string }) {
  const { session } = useAuth()
  const owner = ownerId ?? session!.user.id
  const readOnly = owner !== session?.user.id
  const [params, setParams] = useSearchParams()
  const tab = (['cronograma', 'temas', 'tempo'].includes(params.get('aba') ?? '') ? params.get('aba') : 'cronograma') as 'cronograma' | 'temas' | 'tempo'
  const setTab = (t: string) => setParams(t === 'cronograma' ? {} : { aba: t }, { replace: true })
  const [topics, setTopics] = useState<Topic[] | null>(null)
  const [prefs, setPrefs] = useState<Prefs | null>(null)
  const [slots, setSlots] = useState<(Slot & { id?: string })[]>([])
  const [sessions, setSessions] = useState<Session[]>([])
  const [msg, setMsg] = useState<{ kind: 'error' | 'success' | 'info'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const [t, p, s, ss] = await Promise.all([
      supabase.from('study_topics').select('*').eq('owner_id', owner).order('done').order('deadline', { nullsFirst: false }).order('created_at'),
      supabase.from('study_prefs').select('*').eq('owner_id', owner).maybeSingle(),
      supabase.from('study_slots').select('*').eq('owner_id', owner).order('weekday').order('start_time'),
      supabase.from('study_sessions').select('*').eq('owner_id', owner).gte('planned_on', addDays(todayISO(), -60)).order('planned_on').order('start_time', { nullsFirst: true }).limit(2000),
    ])
    setTopics(((t.data ?? []) as Topic[]).map((x) => ({ ...x, hours: Number(x.hours) })))
    setPrefs((p.data as Prefs | null) ?? null)
    setSlots(((s.data ?? []) as Slot[]).map((x) => ({ ...x, start_time: x.start_time.slice(0, 5), end_time: x.end_time.slice(0, 5) })))
    setSessions((ss.data ?? []) as Session[])
  }, [owner])
  useEffect(() => { void load() }, [load])

  const byId = useMemo(() => new Map((topics ?? []).map((t) => [t.id, t])), [topics])
  const doneMin = useMemo(() => {
    const m = new Map<string, number>()
    for (const s of sessions) if (s.done && s.kind === 'estudo' && s.topic_id) m.set(s.topic_id, (m.get(s.topic_id) ?? 0) + s.minutes)
    return m
  }, [sessions])

  async function generate() {
    if (!topics?.some((t) => !t.done)) return setMsg({ kind: 'info', text: 'Cadastre os temas primeiro (aba Temas).' })
    const p = prefs ?? DEFAULT_PREFS
    if (!weeklyMinutes(p, slots)) return setMsg({ kind: 'info', text: 'Diga quanto tempo você tem (aba Meu tempo).' })
    setBusy(true); setMsg(null)
    const today = todayISO()
    const plan = buildPlan(topics, doneMin, p, slots, today)
    // Troca só o que ainda não foi feito, de hoje em diante (e tira da agenda o que tinha ido para lá).
    const old = sessions.filter((s) => !s.done && s.planned_on >= today)
    const evs = old.map((s) => s.agenda_event_id).filter(Boolean) as string[]
    if (old.length) await supabase.from('study_sessions').delete().in('id', old.map((s) => s.id))
    if (evs.length) await supabase.from('agenda_events').delete().in('id', evs)
    for (let i = 0; i < plan.sessions.length; i += 500) {
      const { error } = await supabase.from('study_sessions').insert(plan.sessions.slice(i, i + 500))
      if (error) { setBusy(false); return setMsg({ kind: 'error', text: errorMessage(error) }) }
    }
    setBusy(false)
    const lateTxt = plan.late.length ? ` Atenção: não dá tempo de terminar ${plan.late.map((t) => `"${t.title}"`).join(', ')} até a data. Aumente o tempo de estudo ou reduza as horas.` : ''
    setMsg({ kind: plan.late.length ? 'info' : 'success', text: `Cronograma pronto: ${plan.sessions.length} sessões${plan.end ? `, termina em ${br(plan.end)}` : ''}.${lateTxt}` })
    void load()
  }

  async function toAgenda() {
    const p = prefs ?? DEFAULT_PREFS
    const today = todayISO()
    const next = sessions.filter((s) => !s.done && !s.agenda_event_id && s.planned_on >= today && s.planned_on <= addDays(today, 13))
    if (!next.length) return setMsg({ kind: 'info', text: 'As próximas 2 semanas já estão na agenda (ou não há sessões).' })
    setBusy(true)
    const minutesUsed = new Map<string, number>()
    for (const s of next) {
      const t = s.topic_id ? byId.get(s.topic_id) : null
      // Sem horário fixo: começa no horário preferido e encaixa uma sessão depois da outra.
      let start = s.start_time
      if (!start) {
        const base = (p.preferred_time ?? '19:00').slice(0, 5).split(':').map(Number)
        const used = minutesUsed.get(s.planned_on) ?? 0
        const m = base[0] * 60 + base[1] + used
        start = `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
        minutesUsed.set(s.planned_on, used + s.minutes)
      }
      const { data, error } = await supabase.from('agenda_events').insert({
        kind: 'compromisso', title: `${s.kind === 'revisao' ? 'Revisar' : 'Estudar'}: ${t?.title ?? 'estudos'}`,
        starts_at: new Date(`${s.planned_on}T${start.slice(0, 5)}:00-03:00`).toISOString(), duration_min: s.minutes, notify_before_min: 10,
      }).select('id').single()
      if (error) { setBusy(false); return setMsg({ kind: 'error', text: errorMessage(error) }) }
      await supabase.from('study_sessions').update({ agenda_event_id: data.id }).eq('id', s.id)
    }
    setBusy(false)
    setMsg({ kind: 'success', text: `${next.length} sessões das próximas 2 semanas foram para a Agenda, com aviso 10 min antes.` })
    void load()
  }

  async function toggle(s: Session) {
    setSessions((xs) => xs.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)))
    await supabase.from('study_sessions').update({ done: !s.done }).eq('id', s.id)
    if (s.agenda_event_id) await supabase.from('agenda_events').update({ done: !s.done }).eq('id', s.agenda_event_id)
  }

  if (topics === null) return <Spinner className="size-6" />
  return (
    <div>
      <PageHeader title="Estudos" subtitle="Seus temas, seu tempo e um cronograma que se ajusta." />
      <div className="mb-4 flex gap-1 overflow-x-auto">
        {[['cronograma', 'Cronograma', CalendarPlus], ['temas', 'Temas', BookOpenCheck], ['tempo', 'Meu tempo', Clock]].map(([k, l, I]) => {
          const Icon = I as typeof Clock
          return <button key={k as string} onClick={() => setTab(k as string)} className={`flex shrink-0 items-center gap-1.5 rounded-2xl px-3 py-2 text-sm font-medium ${tab === k ? 'bg-brand-600 text-white' : 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300'}`}><Icon className="size-4" /> {l as string}</button>
        })}
      </div>
      {msg && <div className="mb-3"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      {tab === 'temas' && <TopicsTab topics={topics} doneMin={doneMin} readOnly={readOnly} onChanged={() => void load()} />}
      {tab === 'tempo' && <TimeTab prefs={prefs ?? DEFAULT_PREFS} slots={slots} readOnly={readOnly} onSaved={() => { void load(); setMsg({ kind: 'success', text: 'Tempo salvo. Toque em "Gerar cronograma" na aba Cronograma.' }); setTab('cronograma') }} />}
      {tab === 'cronograma' && (
        <PlanTab sessions={sessions} byId={byId} topics={topics} readOnly={readOnly} busy={busy}
          onGenerate={() => void generate()} onAgenda={() => void toAgenda()} onToggle={(s) => void toggle(s)} goTopics={() => setTab('temas')} />
      )}
    </div>
  )
}

function PlanTab({ sessions, byId, topics, readOnly, busy, onGenerate, onAgenda, onToggle, goTopics }: {
  sessions: Session[]; byId: Map<string, Topic>; topics: Topic[]; readOnly: boolean; busy: boolean
  onGenerate: () => void; onAgenda: () => void; onToggle: (s: Session) => void; goTopics: () => void
}) {
  const today = todayISO()
  const [week, setWeek] = useState(weekStart(today))
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i))
  const future = sessions.filter((s) => s.planned_on >= today)
  const total = sessions.filter((s) => s.kind === 'estudo').reduce((a, s) => a + s.minutes, 0)
  const done = sessions.filter((s) => s.kind === 'estudo' && s.done).reduce((a, s) => a + s.minutes, 0)
  if (!topics.length) return <EmptyState icon={GraduationCap} title="Comece pelos temas" action={<button className="btn-primary" onClick={goTopics}><Plus className="size-4" /> Cadastrar temas</button>}>Coloque o que precisa estudar, quantas horas acha que leva e a data da prova (se tiver). Depois diga seu tempo livre e o app monta o cronograma.</EmptyState>
  return (
    <div className="space-y-4">
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={busy} onClick={onGenerate}>{busy ? <Spinner /> : <RefreshCw className="size-4" />} {future.length ? 'Refazer cronograma' : 'Gerar cronograma'}</button>
          {future.length > 0 && <button className="btn-outline" disabled={busy} onClick={onAgenda}><CalendarPlus className="size-4" /> Pôr na Agenda (com aviso)</button>}
        </div>
      )}
      {total > 0 && (
        <div className="card !py-3">
          <div className="mb-1 flex justify-between text-sm"><span>Estudado</span><b>{hm(done)} de {hm(total)}</b></div>
          <div className="h-2.5 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800"><div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.min(100, (done / total) * 100)}%` }} /></div>
        </div>
      )}
      <div className="flex items-center justify-between">
        <button className="btn-ghost !p-2" aria-label="Semana anterior" onClick={() => setWeek(addDays(week, -7))}><ChevronLeft className="size-5" /></button>
        <span className="font-medium">Semana de {br(days[0])} a {br(days[6])}</span>
        <button className="btn-ghost !p-2" aria-label="Próxima semana" onClick={() => setWeek(addDays(week, 7))}><ChevronRight className="size-5" /></button>
      </div>
      {!sessions.length ? <p className="text-sm text-stone-500">Ainda não há cronograma. Toque em "Gerar cronograma".</p> : days.map((d) => {
        const list = sessions.filter((s) => s.planned_on === d)
        return (
          <div key={d}>
            <div className={`mb-1 text-sm font-semibold capitalize ${d === today ? 'text-brand-700' : 'text-stone-600 dark:text-stone-300'}`}>{dayName(d)}{d === today ? ' · hoje' : ''}</div>
            {list.length ? <ul className="space-y-1.5">{list.map((s) => {
              const t = s.topic_id ? byId.get(s.topic_id) : null
              return (
                <li key={s.id} className={`flex items-center gap-3 rounded-2xl border-2 border-stone-200 bg-white px-3 py-2 dark:border-stone-700 dark:bg-stone-900 ${s.done ? 'opacity-60' : ''}`}>
                  <button disabled={readOnly} onClick={() => onToggle(s)} aria-label={s.done ? 'Desmarcar' : 'Marcar como estudado'} className={`flex size-7 shrink-0 items-center justify-center rounded-full border-2 ${s.done ? 'border-emerald-500 bg-emerald-500 text-white' : s.kind === 'revisao' ? 'border-amber-400' : 'border-brand-400'}`}>{s.done && <Check className="size-4" />}</button>
                  <div className="min-w-0 flex-1">
                    <div className={`truncate font-medium ${s.done ? 'line-through' : ''}`}>{s.kind === 'revisao' ? 'Revisar: ' : ''}{t?.title ?? 'Tema apagado'}</div>
                    <div className="text-xs text-stone-500">{[s.start_time?.slice(0, 5), hm(s.minutes), t?.subject, s.agenda_event_id ? 'na agenda' : null].filter(Boolean).join(' · ')}</div>
                  </div>
                </li>
              )
            })}</ul> : <p className="pl-1 text-xs text-stone-400">—</p>}
          </div>
        )
      })}
    </div>
  )
}

function TopicsTab({ topics, doneMin, readOnly, onChanged }: { topics: Topic[]; doneMin: Map<string, number>; readOnly: boolean; onChanged: () => void }) {
  const [f, setF] = useState({ title: '', subject: '', hours: '4', priority: '2', deadline: '' })
  const [err, setErr] = useState('')
  async function add() {
    const titles = f.title.split('\n').map((x) => x.trim()).filter(Boolean)
    if (!titles.length) return setErr('Escreva o tema.')
    const hours = Number(f.hours.replace(',', '.'))
    if (!(hours > 0)) return setErr('Horas precisa ser um número maior que zero.')
    const { error } = await supabase.from('study_topics').insert(titles.map((title) => ({ title: title.slice(0, 200), subject: f.subject.trim() || null, hours, priority: Number(f.priority), deadline: f.deadline || null })))
    if (error) return setErr(errorMessage(error))
    setErr(''); setF({ ...f, title: '' }); onChanged()
  }
  async function patch(t: Topic, p: Partial<Topic>) { await supabase.from('study_topics').update(p).eq('id', t.id); onChanged() }
  async function remove(t: Topic) { if (confirm(`Apagar "${t.title}" e as sessões dele?`)) { await supabase.from('study_topics').delete().eq('id', t.id); onChanged() } }
  return (
    <div className="space-y-4">
      {!readOnly && (
        <div className="card space-y-2">
          <label className="label" htmlFor="tema">Tema (um por linha, se quiser colar vários)</label>
          <textarea id="tema" className="input" rows={2} placeholder={'Ex.: Direito Constitucional – princípios\nMatemática – porcentagem'} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <label className="text-xs">Matéria<input className="input mt-1" value={f.subject} maxLength={100} onChange={(e) => setF({ ...f, subject: e.target.value })} placeholder="Opcional" /></label>
            <label className="text-xs">Horas que leva<input className="input mt-1" inputMode="decimal" value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} /></label>
            <label className="text-xs">Importância<select className="input mt-1" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="3">Alta</option><option value="2">Média</option><option value="1">Baixa</option></select></label>
            <label className="text-xs">Prova / prazo<input type="date" className="input mt-1" value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} /></label>
          </div>
          {err && <Alert>{err}</Alert>}
          <button className="btn-primary" onClick={() => void add()}><Plus className="size-4" /> Adicionar</button>
        </div>
      )}
      {topics.length === 0 ? <p className="text-sm text-stone-500">Nenhum tema ainda.</p> : (
        <ul className="space-y-2">{topics.map((t) => {
          const d = doneMin.get(t.id) ?? 0, pct = Math.min(100, (d / (t.hours * 60)) * 100)
          return (
            <li key={t.id} className={`card !p-3 ${t.done ? 'opacity-60' : ''}`}>
              <div className="flex items-start gap-2">
                <button disabled={readOnly} onClick={() => void patch(t, { done: !t.done })} aria-label={t.done ? 'Reabrir tema' : 'Marcar tema como concluído'} className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border-2 ${t.done ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-stone-300'}`}>{t.done && <Check className="size-3.5" />}</button>
                <div className="min-w-0 flex-1">
                  <div className={`font-medium ${t.done ? 'line-through' : ''}`}>{t.title}</div>
                  <div className="text-xs text-stone-500">{[t.subject, `${String(t.hours).replace('.', ',')} h`, `importância ${PRIO[t.priority].toLowerCase()}`, t.deadline && `prova ${br(t.deadline)}`].filter(Boolean).join(' · ')}</div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800"><div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} /></div>
                </div>
                {!readOnly && <button className="text-stone-400 hover:text-rose-600" aria-label="Apagar tema" onClick={() => void remove(t)}><Trash2 className="size-4" /></button>}
              </div>
            </li>
          )
        })}</ul>
      )}
    </div>
  )
}

function TimeTab({ prefs, slots, readOnly, onSaved }: { prefs: Prefs; slots: Slot[]; readOnly: boolean; onSaved: () => void }) {
  const [p, setP] = useState<Prefs>({ ...prefs, preferred_time: prefs.preferred_time?.slice(0, 5) ?? '19:00' })
  const [ss, setSs] = useState<Slot[]>(slots.length ? slots : [{ weekday: 1, start_time: '19:00', end_time: '21:00' }])
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function save() {
    if (p.mode === 'livre' && !p.weekdays.length) return setErr('Escolha pelo menos um dia.')
    if (p.mode === 'horarios' && ss.some((s) => s.end_time <= s.start_time)) return setErr('Cada horário precisa terminar depois de começar.')
    setBusy(true); setErr('')
    const { error } = await supabase.from('study_prefs').upsert({ ...p, preferred_time: p.preferred_time || null }, { onConflict: 'owner_id' })
    if (!error && p.mode === 'horarios') {
      const { data: me } = await supabase.auth.getUser()
      await supabase.from('study_slots').delete().eq('owner_id', me.user!.id)
      if (ss.length) { const r = await supabase.from('study_slots').insert(ss); if (r.error) { setBusy(false); return setErr(errorMessage(r.error)) } }
    }
    setBusy(false)
    if (error) return setErr(errorMessage(error))
    onSaved()
  }
  const week = weeklyMinutes(p, ss)
  return (
    <div className="card space-y-4">
      <div className="flex rounded-2xl bg-stone-100 p-1 dark:bg-stone-800">
        {[['livre', 'Tempo por dia'], ['horarios', 'Horários na semana']].map(([k, l]) => <button key={k} disabled={readOnly} onClick={() => setP({ ...p, mode: k as Prefs['mode'] })} className={`flex-1 rounded-xl py-1.5 text-sm font-medium ${p.mode === k ? 'bg-white shadow-sm dark:bg-stone-950' : 'text-stone-500'}`}>{l}</button>)}
      </div>
      {p.mode === 'livre' ? (
        <>
          <div>
            <span className="label">Dias em que estuda</span>
            <div className="flex flex-wrap gap-1.5">{WD.map((w, i) => <button key={w} disabled={readOnly} onClick={() => setP({ ...p, weekdays: p.weekdays.includes(i) ? p.weekdays.filter((x) => x !== i) : [...p.weekdays, i].sort() })} className={`badge border-2 !px-3 !py-1.5 ${p.weekdays.includes(i) ? 'border-brand-500 bg-brand-100 text-brand-800' : 'border-stone-300 text-stone-500'}`}>{w}</button>)}</div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">Tempo por dia<select className="input mt-1" disabled={readOnly} value={p.minutes_per_day} onChange={(e) => setP({ ...p, minutes_per_day: Number(e.target.value) })}>{[30, 45, 60, 90, 120, 180, 240, 300, 360, 480].map((m) => <option key={m} value={m}>{hm(m)}</option>)}</select></label>
            <label className="text-sm">Começo (para a agenda)<input type="time" className="input mt-1" disabled={readOnly} value={p.preferred_time ?? ''} onChange={(e) => setP({ ...p, preferred_time: e.target.value })} /></label>
          </div>
        </>
      ) : (
        <div className="space-y-2">
          <span className="label">Seus horários livres</span>
          {ss.map((s, i) => (
            <div key={i} className="flex items-center gap-2">
              <select className="input !w-24" disabled={readOnly} value={s.weekday} onChange={(e) => setSs(ss.map((x, k) => (k === i ? { ...x, weekday: Number(e.target.value) } : x)))}>{WD.map((w, k) => <option key={w} value={k}>{w}</option>)}</select>
              <input type="time" className="input" aria-label="Início" disabled={readOnly} value={s.start_time} onChange={(e) => setSs(ss.map((x, k) => (k === i ? { ...x, start_time: e.target.value } : x)))} />
              <span className="text-stone-400">às</span>
              <input type="time" className="input" aria-label="Fim" disabled={readOnly} value={s.end_time} onChange={(e) => setSs(ss.map((x, k) => (k === i ? { ...x, end_time: e.target.value } : x)))} />
              {!readOnly && <button className="text-stone-400 hover:text-rose-600" aria-label="Tirar horário" onClick={() => setSs(ss.filter((_, k) => k !== i))}><X className="size-4" /></button>}
            </div>
          ))}
          {!readOnly && <button className="btn-ghost !py-1 text-sm" onClick={() => setSs([...ss, { weekday: ss.length ? Math.min(6, ss[ss.length - 1].weekday + 1) : 1, start_time: '19:00', end_time: '21:00' }])}><Plus className="size-4" /> Mais um horário</button>}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm">Tamanho de cada sessão<select className="input mt-1" disabled={readOnly} value={p.session_minutes} onChange={(e) => setP({ ...p, session_minutes: Number(e.target.value) })}>{[25, 30, 45, 50, 60, 90].map((m) => <option key={m} value={m}>{m} min</option>)}</select></label>
        <label className="mt-6 flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-600" disabled={readOnly} checked={p.reviews} onChange={(e) => setP({ ...p, reviews: e.target.checked })} /> Revisões (1 e 7 dias depois)</label>
      </div>
      <p className="text-sm text-stone-600 dark:text-stone-300">Total: <b>{hm(week)}</b> por semana.</p>
      {err && <Alert>{err}</Alert>}
      {!readOnly && <button className="btn-primary w-full" disabled={busy} onClick={() => void save()}>{busy ? <Spinner /> : null} Salvar meu tempo</button>}
    </div>
  )
}
