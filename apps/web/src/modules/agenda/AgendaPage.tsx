import { Bell, CalendarDays, Check, ChevronLeft, ChevronRight, ListTodo, MapPin, Plus } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { PendingDrafts } from '../../components/PendingDrafts'
import { PushCard } from '../../components/PushCard'
import { PageHeader, Spinner } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { MODULES, type Row } from '../config'
import { RecordForm } from '../ModulePage'

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const WEEK = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']
const pad = (n: number) => String(n).padStart(2, '0')
const TZ = 'America/Sao_Paulo'
const localDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
const localTime = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
const todayKey = () => localDay(new Date().toISOString())
const dayTitle = (d: string) => new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', timeZone: TZ }).format(new Date(`${d}T12:00:00-03:00`))
const shortDay = (d: string) => new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', timeZone: TZ }).format(new Date(`${d}T12:00:00-03:00`)).replace('.', '')

interface Ev extends Row { id: string; title: string; kind: string; starts_at: string; done: boolean; duration_min: number | null; location: string | null; with_whom: string | null; notify_before_min: number | null }

/** Agenda: calendário do mês (todos os dias) e lista dia a dia, com check nos lembretes. */
export function AgendaPage() {
  const { session } = useAuth()
  const [params, setParams] = useSearchParams()
  const initial = params.get('dia') ?? todayKey()
  const [ym, setYm] = useState(() => ({ y: Number(initial.slice(0, 4)), m: Number(initial.slice(5, 7)) - 1 }))
  const [sel, setSel] = useState(initial)
  const aba = params.get('aba')
  const view = aba === 'lista' ? 'lista' : aba === 'lembretes' ? 'lembretes' : 'calendario'
  const [rows, setRows] = useState<Ev[] | null>(null)
  const [edit, setEdit] = useState<Ev | 'novo' | null>(null)
  const todayRef = useRef<HTMLDivElement>(null)

  const days = useMemo(() => {
    const n = new Date(ym.y, ym.m + 1, 0).getDate()
    return Array.from({ length: n }, (_, i) => `${ym.y}-${pad(ym.m + 1)}-${pad(i + 1)}`)
  }, [ym])

  const load = useCallback(async () => {
    if (!session) return
    const start = new Date(`${days[0]}T00:00:00-03:00`).toISOString()
    const end = new Date(new Date(`${days[days.length - 1]}T00:00:00-03:00`).getTime() + 86400000).toISOString()
    const { data } = await supabase.from('agenda_events').select('*').eq('owner_id', session.user.id).gte('starts_at', start).lt('starts_at', end).order('starts_at')
    setRows((data ?? []) as Ev[])
  }, [session, days])
  useEffect(() => { setRows(null); void load() }, [load])

  // Aba Lembretes: todos os lembretes em aberto (atrasados primeiro) e os feitos nos últimos 7 dias, de qualquer mês.
  const [rem, setRem] = useState<Ev[] | null>(null)
  const loadRem = useCallback(async () => {
    if (!session) return
    const { data } = await supabase.from('agenda_events').select('*').eq('owner_id', session.user.id).eq('kind', 'lembrete')
      .or(`done.eq.false,updated_at.gte.${new Date(Date.now() - 7 * 86400000).toISOString()}`).order('starts_at').limit(300)
    setRem((data ?? []) as Ev[])
  }, [session])
  useEffect(() => { if (view === 'lembretes') void loadRem() }, [view, loadRem])

  const byDay = useMemo(() => {
    const m = new Map<string, Ev[]>()
    for (const r of rows ?? []) { const k = localDay(r.starts_at); m.set(k, [...(m.get(k) ?? []), r]) }
    return m
  }, [rows])

  useEffect(() => { if (view === 'lista' && rows) todayRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }) }, [view, rows])

  function moveMonth(d: number) {
    const dt = new Date(ym.y, ym.m + d, 1)
    setYm({ y: dt.getFullYear(), m: dt.getMonth() })
    setSel(`${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-01`)
  }
  function goToday() { const t = todayKey(); setYm({ y: Number(t.slice(0, 4)), m: Number(t.slice(5, 7)) - 1 }); setSel(t) }
  async function toggle(e: Ev) {
    setRows((rs) => rs?.map((r) => (r.id === e.id ? { ...r, done: !r.done } : r)) ?? rs)
    setRem((rs) => rs?.map((r) => (r.id === e.id ? { ...r, done: !r.done } : r)) ?? rs)
    const { error } = await supabase.from('agenda_events').update({ done: !e.done }).eq('id', e.id)
    if (error) { void load(); void loadRem() }
  }
  const setView = (v: string) => { const p = new URLSearchParams(params); if (v === 'calendario') p.delete('aba'); else p.set('aba', v); setParams(p, { replace: true }) }

  const firstWeekday = new Date(ym.y, ym.m, 1).getDay()
  const today = todayKey()
  const Item = ({ e }: { e: Ev }) => (
    <li className={`flex items-center gap-3 rounded-2xl border-2 border-stone-200 bg-white px-3 py-2 dark:border-stone-700 dark:bg-stone-900 ${e.done ? 'opacity-60' : ''}`}>
      <button onClick={() => void toggle(e)} aria-label={e.done ? 'Desmarcar' : 'Marcar como feito'}
        className={`flex size-7 shrink-0 items-center justify-center rounded-full border-2 ${e.done ? 'border-emerald-500 bg-emerald-500 text-white' : e.kind === 'lembrete' ? 'border-amber-400' : 'border-brand-400'}`}>
        {e.done && <Check className="size-4" />}
      </button>
      <button className="min-w-0 flex-1 text-left" onClick={() => setEdit(e)}>
        <div className={`font-medium ${e.done ? 'line-through' : ''}`}>{e.title}</div>
        <div className="flex flex-wrap gap-x-2 text-xs text-stone-500">
          <span>{localTime(e.starts_at)}{e.duration_min ? ` · ${e.duration_min} min` : ''}</span>
          {e.kind === 'lembrete' && <span className="text-amber-700">lembrete</span>}
          {e.location && <span className="inline-flex items-center gap-0.5"><MapPin className="size-3" />{e.location}</span>}
          {e.with_whom && <span>com {e.with_whom}</span>}
          {e.notify_before_min != null && <span>🔔</span>}
        </div>
      </button>
    </li>
  )

  return (
    <div>
      <PageHeader title="Agenda e lembretes" subtitle="Compromissos e lembretes. Toque no círculo para marcar como feito."
        actions={<button className="btn-primary" onClick={() => setEdit('novo')}><Plus className="size-4" /> Novo</button>} />
      <PendingDrafts moduleKey="agenda" moduleName="Agenda" onDecided={() => void load()} />
      <PushCard compact />

      <div className="mb-3 flex items-center gap-2">
        <div className="flex rounded-2xl bg-stone-100 p-1 dark:bg-stone-800">
          <button onClick={() => setView('calendario')} className={`flex items-center gap-1 rounded-xl px-3 py-1.5 text-sm font-medium ${view === 'calendario' ? 'bg-white shadow-sm dark:bg-stone-950' : 'text-stone-500'}`}><CalendarDays className="size-4" /> Calendário</button>
          <button onClick={() => setView('lista')} className={`flex items-center gap-1 rounded-xl px-3 py-1.5 text-sm font-medium ${view === 'lista' ? 'bg-white shadow-sm dark:bg-stone-950' : 'text-stone-500'}`}><ListTodo className="size-4" /> Dia a dia</button>
          <button onClick={() => setView('lembretes')} className={`flex items-center gap-1 rounded-xl px-3 py-1.5 text-sm font-medium ${view === 'lembretes' ? 'bg-white shadow-sm dark:bg-stone-950' : 'text-stone-500'}`}><Bell className="size-4" /> Lembretes</button>
        </div>
        {view !== 'lembretes' && <div className="ml-auto flex items-center gap-1">
          <button className="btn-ghost !p-1.5" onClick={() => moveMonth(-1)} aria-label="Mês anterior"><ChevronLeft className="size-5" /></button>
          <span className="min-w-[8.5rem] text-center font-display font-semibold">{MONTHS[ym.m]} {ym.y}</span>
          <button className="btn-ghost !p-1.5" onClick={() => moveMonth(1)} aria-label="Próximo mês"><ChevronRight className="size-5" /></button>
        </div>}
      </div>
      {view !== 'lembretes' && <button className="mb-3 text-sm font-medium text-brand-700 underline" onClick={goToday}>Ir para hoje</button>}

      {view === 'lembretes' ? (
        !rem ? <Spinner className="size-6" /> : (
          <div className="space-y-4">
            <button className="btn-primary w-full" onClick={() => { setSel(today); setEdit('novo') }}><Plus className="size-4" /> Novo lembrete</button>
            {([
              ['Atrasados', rem.filter((e) => !e.done && localDay(e.starts_at) < today), 'text-rose-600'],
              ['Hoje', rem.filter((e) => !e.done && localDay(e.starts_at) === today), 'text-brand-700'],
              ['Próximos', rem.filter((e) => !e.done && localDay(e.starts_at) > today), 'text-stone-600 dark:text-stone-300'],
              ['Feitos (últimos 7 dias)', rem.filter((e) => e.done), 'text-stone-400'],
            ] as const).map(([t, list, cls]) => list.length > 0 && (
              <section key={t}>
                <h3 className={`mb-1.5 text-sm font-semibold ${cls}`}>{t} · {list.length}</h3>
                <ul className="space-y-2">{list.map((e) => (
                  <div key={e.id}>
                    {t !== 'Hoje' && <div className="mb-0.5 pl-1 text-[11px] capitalize text-stone-400">{shortDay(localDay(e.starts_at))}/{localDay(e.starts_at).slice(5, 7)}</div>}
                    <Item e={e} />
                  </div>
                ))}</ul>
              </section>
            ))}
            {rem.length === 0 && <p className="rounded-2xl border-2 border-dashed border-stone-200 p-4 text-center text-sm text-stone-500 dark:border-stone-700">Nenhum lembrete. Crie aqui ou mande pelo WhatsApp: "me lembra de pagar a luz sexta".</p>}
          </div>
        )
      ) : !rows ? <Spinner className="size-6" /> : view === 'calendario' ? (
        <>
          <div className="card !p-2 sm:!p-3">
            <div className="grid grid-cols-7 text-center text-[11px] font-semibold text-stone-400">{WEEK.map((w, i) => <div key={i} className="py-1">{w}</div>)}</div>
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: firstWeekday }, (_, i) => <div key={`v${i}`} />)}
              {days.map((d) => {
                const evs = byDay.get(d) ?? []
                const open = evs.filter((e) => !e.done).length
                return (
                  <button key={d} onClick={() => setSel(d)}
                    className={`flex aspect-square flex-col items-center justify-start rounded-xl pt-1 text-sm transition ${d === sel ? 'bg-brand-600 text-white' : d === today ? 'bg-brand-100 font-bold text-brand-800 dark:bg-brand-900/40 dark:text-brand-200' : 'hover:bg-stone-100 dark:hover:bg-stone-800'}`}>
                    <span>{Number(d.slice(8))}</span>
                    {evs.length > 0 && (
                      <span className="mt-0.5 flex gap-0.5">
                        {evs.slice(0, 3).map((e) => <span key={e.id} className={`size-1.5 rounded-full ${d === sel ? 'bg-white' : e.done ? 'bg-stone-300' : e.kind === 'lembrete' ? 'bg-amber-500' : 'bg-brand-500'}`} />)}
                      </span>
                    )}
                    {open > 3 && <span className="text-[9px] leading-none">+{open - 3}</span>}
                  </button>
                )
              })}
            </div>
          </div>
          <section className="mt-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-semibold first-letter:uppercase">{dayTitle(sel)}</h3>
              <button className="btn-ghost !py-1 text-sm" onClick={() => setEdit('novo')}><Plus className="size-4" /> Neste dia</button>
            </div>
            {(byDay.get(sel) ?? []).length ? <ul className="space-y-2">{(byDay.get(sel) ?? []).map((e) => <Item key={e.id} e={e} />)}</ul>
              : <p className="rounded-2xl border-2 border-dashed border-stone-200 p-4 text-center text-sm text-stone-500 dark:border-stone-700">Nada marcado neste dia.</p>}
          </section>
        </>
      ) : (
        <div className="space-y-3">
          {days.map((d) => {
            const evs = byDay.get(d) ?? []
            return (
              <div key={d} ref={d === today ? todayRef : undefined} className="scroll-mt-20">
                <div className="mb-1 flex items-center gap-2">
                  <span className={`text-sm font-semibold capitalize ${d === today ? 'text-brand-700' : 'text-stone-600 dark:text-stone-300'}`}>{shortDay(d)}{d === today ? ' · hoje' : ''}</span>
                  <span className="h-px flex-1 bg-stone-200 dark:bg-stone-700" />
                  <button className="text-stone-400 hover:text-brand-600" aria-label="Novo neste dia" onClick={() => { setSel(d); setEdit('novo') }}><Plus className="size-4" /></button>
                </div>
                {evs.length ? <ul className="space-y-2">{evs.map((e) => <Item key={e.id} e={e} />)}</ul> : <p className="pl-1 text-xs text-stone-400">—</p>}
              </div>
            )
          })}
        </div>
      )}

      {edit && (
        <RecordForm config={MODULES.agenda} initial={edit === 'novo' ? null : edit}
          presets={edit === 'novo' ? { ...(view === 'lembretes' ? { kind: 'lembrete' } : {}), starts_at: `${sel}T${sel === today ? new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(Date.now() + 3600000)) : '09:00'}` } : undefined}
          onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void load(); void loadRem() }} />
      )}
    </div>
  )
}
