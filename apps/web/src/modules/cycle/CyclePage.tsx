import { CalendarHeart, ChevronLeft, ChevronRight, FileUp, Info, Sparkles, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { PendingDrafts } from '../../components/PendingDrafts'
import { EmptyState, PageHeader, Spinner } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { MODULES, todayISO } from '../config'
import { ModulePage } from '../ModulePage'
import { BarChart, useShown } from '../wellness/charts'

interface Entry { id: string; kind: 'menstruacao' | 'sintoma_ciclo'; started_on: string; ended_on: string | null; flow: string | null; symptoms: string[] | null }

// ------------------------------------------------------------------ datas (sempre ao meio-dia UTC, sem fuso)
const toD = (iso: string) => new Date(`${iso}T12:00:00Z`)
const toISO = (d: Date) => d.toISOString().slice(0, 10)
const addDays = (iso: string, n: number) => { const d = toD(iso); d.setUTCDate(d.getUTCDate() + n); return toISO(d) }
const diff = (a: string, b: string) => Math.round((toD(b).getTime() - toD(a).getTime()) / 86400000)
const br = (iso: string) => iso.slice(8, 10) + '/' + iso.slice(5, 7)
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

type Phase = 'menstrual' | 'folicular' | 'fertil' | 'ovulacao' | 'lutea'
const PHASES: Record<Phase, { label: string; stroke: string; bg: string; dot: string; text: string }> = {
  menstrual: { label: 'Menstruação', stroke: 'stroke-rose-500', bg: 'bg-rose-500', dot: 'bg-rose-500', text: 'O revestimento do útero descama e sai como menstruação. Os hormônios estão no ponto mais baixo; cansaço e cólica são comuns.' },
  folicular: { label: 'Fase folicular', stroke: 'stroke-sky-400', bg: 'bg-sky-400', dot: 'bg-sky-400', text: 'O estrogênio sobe e um folículo amadurece no ovário. Costuma trazer mais energia e disposição.' },
  fertil: { label: 'Janela fértil', stroke: 'stroke-teal-400', bg: 'bg-teal-400', dot: 'bg-teal-400', text: 'Dias com maior chance de gravidez: o espermatozoide sobrevive alguns dias até a ovulação.' },
  ovulacao: { label: 'Ovulação (estimada)', stroke: 'stroke-emerald-600', bg: 'bg-emerald-600', dot: 'bg-emerald-600', text: 'O óvulo é liberado, em geral cerca de 14 dias antes da próxima menstruação.' },
  lutea: { label: 'Fase lútea', stroke: 'stroke-amber-400', bg: 'bg-amber-400', dot: 'bg-amber-400', text: 'A progesterona sobe para preparar o útero. No fim dela podem surgir sintomas pré-menstruais (TPM).' },
}

interface Model {
  starts: { start: string; end: string }[]
  lengths: number[]
  avg: number
  assumed: boolean
  source: 'medido' | 'informado' | 'padrao'
  measured: number | null
  periodLen: number
  last: string
  day: number
  ovulation: number
  fertile: [number, number]
  next: string
  spread: number
}
function phaseOf(day: number, m: Pick<Model, 'periodLen' | 'ovulation' | 'fertile'>): Phase {
  if (day <= m.periodLen) return 'menstrual'
  if (day === m.ovulation) return 'ovulacao'
  if (day >= m.fertile[0] && day <= m.fertile[1]) return 'fertil'
  if (day < m.fertile[0]) return 'folicular'
  return 'lutea'
}

interface Settings { cycle_length: number | null; period_length: number | null }

interface Imported { start: string; end: string | null; flow: string | null; symptoms: string[] }
/** Importar o histórico do app antigo (PDF ou print): a IA lê, a pessoa confere e salva. */
function CycleImport({ owner, existing, onDone }: { owner: string; existing: Set<string>; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [res, setRes] = useState<{ app_name: string | null; periods: Imported[]; cycle_length: number | null; period_length: number | null } | null>(null)
  const [pick, setPick] = useState<Set<string>>(new Set())
  const [useLen, setUseLen] = useState(true)
  async function read(file: File) {
    setErr(''); setRes(null)
    const ext = (file.name.split('.').pop() ?? '').toLowerCase()
    if (!['pdf', 'jpg', 'jpeg', 'png', 'webp'].includes(ext)) return setErr('Envie PDF, JPG, PNG ou WEBP.')
    if (file.size > 15 * 1024 * 1024) return setErr('Arquivo maior que 15 MB.')
    setBusy(true)
    const path = `${owner}/ciclo/${crypto.randomUUID()}.${ext}`
    const up = await supabase.storage.from('health-files').upload(path, file, { contentType: file.type || undefined })
    if (up.error) { setBusy(false); return setErr(up.error.message) }
    const { data, error } = await supabase.functions.invoke('cycle-import', { body: { path } })
    setBusy(false)
    if (error) {
      let msg = 'Não consegui ler o arquivo.'
      try { msg = (await (error as { context?: Response }).context?.json())?.error ?? msg } catch { /* padrão */ }
      return setErr(msg)
    }
    setRes(data)
    setPick(new Set((data.periods as Imported[]).filter((p) => !existing.has(p.start)).map((p) => p.start)))
  }
  async function save() {
    if (!res) return
    setBusy(true); setErr('')
    const rows = res.periods.filter((p) => pick.has(p.start)).map((p) => ({ kind: 'menstruacao', started_on: p.start, ended_on: p.end, flow: p.flow, symptoms: p.symptoms.length ? p.symptoms : null, notes: `Importado${res.app_name ? ` do ${res.app_name}` : ' do app anterior'}` }))
    const ins = rows.length ? await supabase.from('cycle_entries').insert(rows) : { error: null }
    if (!ins.error && useLen && (res.cycle_length || res.period_length)) {
      await supabase.from('cycle_settings').upsert({ owner_id: owner, ...(res.cycle_length ? { cycle_length: res.cycle_length } : {}), ...(res.period_length && res.period_length <= 12 ? { period_length: res.period_length } : {}) }, { onConflict: 'owner_id' })
    }
    setBusy(false)
    if (ins.error) return setErr(ins.error.message)
    setOpen(false); setRes(null); onDone()
  }
  const br = (d: string) => d.split('-').reverse().join('/')
  if (!open) return <button className="btn-outline" onClick={() => setOpen(true)}><FileUp className="size-4" /> Importar do app antigo</button>
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={() => !busy && setOpen(false)}>
      <div onClick={(e) => e.stopPropagation()} className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl dark:bg-stone-900">
        <div className="mb-3 flex items-center justify-between"><h2 className="font-display text-xl font-semibold">Importar do app antigo</h2><button className="btn-ghost !p-2" onClick={() => setOpen(false)} aria-label="Fechar"><X className="size-5" /></button></div>
        {!res && <>
          <p className="mb-3 text-sm text-stone-600 dark:text-stone-300">No app que você usava (Flo, Clue, Meu Calendário…), gere o relatório ou exporte em PDF. Também serve print da tela com as datas. Eu leio as menstruações e você confere antes de salvar.</p>
          <label className={`btn-primary w-full ${busy ? 'pointer-events-none opacity-60' : ''}`}>
            {busy ? <Spinner /> : <FileUp className="size-4" />} {busy ? 'Lendo o arquivo… (até 1 minuto)' : 'Escolher PDF ou print'}
            <input type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f) }} />
          </label>
          <p className="mt-2 text-[11px] text-stone-500">Conta como 1 leitura de arquivo do seu plano.</p>
        </>}
        {res && <>
          <p className="mb-2 text-sm">Encontrei <b>{res.periods.length}</b> menstruação(ões){res.app_name ? ` do ${res.app_name}` : ''}. Desmarque o que não quiser.</p>
          <ul className="mb-3 max-h-72 space-y-1 overflow-y-auto">
            {[...res.periods].reverse().map((p) => {
              const dup = existing.has(p.start)
              return (
                <li key={p.start}>
                  <label className={`flex items-center gap-3 rounded-xl border px-3 py-2 text-sm ${dup ? 'opacity-50' : ''}`}>
                    <input type="checkbox" className="size-4 accent-brand-600" disabled={dup} checked={pick.has(p.start)} onChange={() => setPick((s) => { const n = new Set(s); if (n.has(p.start)) n.delete(p.start); else n.add(p.start); return n })} />
                    <span className="flex-1">{br(p.start)}{p.end ? ` a ${br(p.end)}` : ''}{p.flow ? ` · ${p.flow}` : ''}{p.symptoms.length ? ` · ${p.symptoms.join(', ')}` : ''}</span>
                    {dup && <span className="text-[11px]">já registrada</span>}
                  </label>
                </li>
              )
            })}
          </ul>
          {(res.cycle_length || res.period_length) && (
            <label className="mb-3 flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-600" checked={useLen} onChange={(e) => setUseLen(e.target.checked)} />
              Usar a média do app antigo{res.cycle_length ? `: ciclo de ${res.cycle_length} dias` : ''}{res.period_length ? `, menstruação de ${res.period_length} dias` : ''}</label>
          )}
          <button className="btn-primary w-full" disabled={busy || (!pick.size && !useLen)} onClick={() => void save()}>{busy ? <Spinner /> : null} Salvar {pick.size} registro(s)</button>
        </>}
        {err && <p className="mt-2 text-sm text-rose-600">{err}</p>}
      </div>
    </div>
  )
}

function buildModel(entries: Entry[], today: string, cfg: Settings | null): Model | null {
  const per = entries.filter((e) => e.kind === 'menstruacao').sort((a, b) => a.started_on.localeCompare(b.started_on))
  // Registros a menos de 10 dias um do outro são a mesma menstruação.
  const starts: { start: string; end: string | null }[] = []
  for (const e of per) {
    const prev = starts[starts.length - 1]
    if (prev && diff(prev.start, e.started_on) < 10) { if (e.ended_on && (!prev.end || e.ended_on > prev.end)) prev.end = e.ended_on; continue }
    starts.push({ start: e.started_on, end: e.ended_on })
  }
  if (!starts.length) return null
  const lengths: number[] = []
  for (let i = 1; i < starts.length; i++) { const d = diff(starts[i - 1].start, starts[i].start); if (d >= 18 && d <= 50) lengths.push(d) }
  const recent = lengths.slice(-6)
  const measured = recent.length ? Math.round(recent.reduce((s, x) => s + x, 0) / recent.length) : null
  // A duração que a pessoa informou vale até haver 3 ciclos medidos; sem nenhuma, usa 28.
  const informed = cfg?.cycle_length ?? null
  const source: Model['source'] = informed && recent.length < 3 ? 'informado' : measured ? 'medido' : informed ? 'informado' : 'padrao'
  const avg = source === 'informado' ? informed! : source === 'medido' ? measured! : 28
  const assumed = source !== 'medido'
  const durs = starts.filter((s) => s.end).map((s) => diff(s.start, s.end!) + 1).filter((x) => x >= 1 && x <= 12)
  const periodLen = durs.length ? Math.round(durs.reduce((s, x) => s + x, 0) / durs.length) : (cfg?.period_length ?? 5)
  const last = starts[starts.length - 1].start
  const ovulation = Math.max(periodLen + 2, avg - 14)
  const spread = recent.length >= 2 ? Math.max(2, Math.ceil((Math.max(...recent) - Math.min(...recent)) / 2)) : 3
  return {
    starts: starts.map((s) => ({ start: s.start, end: s.end ?? addDays(s.start, periodLen - 1) })),
    lengths, avg, assumed, source, measured, periodLen, last, day: diff(last, today) + 1, ovulation,
    fertile: [Math.max(periodLen + 1, ovulation - 5), ovulation + 1], next: addDays(last, avg), spread,
  }
}

// ------------------------------------------------------------------ roda do ciclo
function CycleWheel({ m }: { m: Model }) {
  const shown = useShown(80)
  const size = 260, cx = size / 2, r = 104, sw = 22
  const n = m.avg
  const gap = n > 40 ? 0.6 : 1.2 // graus entre os dias
  const arc = (i: number) => {
    const a0 = (i / n) * 360 + gap / 2 - 90, a1 = ((i + 1) / n) * 360 - gap / 2 - 90
    const p = (a: number) => [cx + r * Math.cos((a * Math.PI) / 180), cx + r * Math.sin((a * Math.PI) / 180)]
    const [x0, y0] = p(a0), [x1, y1] = p(a1)
    return `M${x0.toFixed(2)},${y0.toFixed(2)} A${r},${r} 0 0 1 ${x1.toFixed(2)},${y1.toFixed(2)}`
  }
  const late = m.day > n
  const dayShown = Math.min(m.day, n)
  const angle = ((dayShown - 0.5) / n) * 360
  const ph = late ? null : phaseOf(m.day, m)
  const toNext = diff(todayISO(), m.next)
  return (
    <div className="relative mx-auto" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Dia ${m.day} do ciclo`}>
        {Array.from({ length: n }, (_, i) => {
          const p = phaseOf(i + 1, m)
          const past = i + 1 < m.day
          return (
            <path key={i} d={arc(i)} fill="none" strokeWidth={sw} strokeLinecap="butt"
              className={`${PHASES[p].stroke} transition-opacity duration-500 motion-reduce:transition-none`}
              style={{ opacity: shown ? (past ? 0.45 : 1) : 0, transitionDelay: `${i * 22}ms` }} />
          )
        })}
        {/* marcador de hoje */}
        <g style={{ transform: `rotate(${shown ? angle : 0}deg)`, transformOrigin: `${cx}px ${cx}px`, transition: 'transform 1.4s cubic-bezier(.22,1,.36,1) .3s' }}>
          <circle cx={cx} cy={cx - r} r={sw / 2 + 5} className="fill-white stroke-stone-900 dark:fill-stone-950 dark:stroke-white" strokeWidth={3} />
          <circle cx={cx} cy={cx - r} r={4} className="fill-stone-900 dark:fill-white" />
        </g>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center px-12 text-center">
        <span className="text-xs uppercase tracking-wide text-stone-500">{late ? 'Atraso' : 'Hoje é o dia'}</span>
        <span className="font-display text-5xl font-semibold tabular-nums leading-none">{late ? `+${m.day - n}` : m.day}</span>
        <span className="text-xs text-stone-500">{late ? 'dias além da média' : `de ~${n} dias`}</span>
        {ph && <span className={`mt-2 rounded-full px-2.5 py-0.5 text-xs font-semibold text-white ${PHASES[ph].bg}`}>{PHASES[ph].label}</span>}
        <span className="mt-2 text-xs text-stone-600 dark:text-stone-300">
          {toNext > 0 ? <>Próxima em <b>{toNext} {toNext === 1 ? 'dia' : 'dias'}</b></> : toNext === 0 ? <b>Prevista para hoje</b> : <>Prevista há {-toNext} dias</>}
        </span>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ calendário
function MonthCalendar({ m }: { m: Model }) {
  const today = todayISO()
  const [ym, setYm] = useState(() => ({ y: Number(today.slice(0, 4)), mo: Number(today.slice(5, 7)) - 1 }))
  const shown = useShown(60)
  const first = `${ym.y}-${String(ym.mo + 1).padStart(2, '0')}-01`
  const daysIn = new Date(Date.UTC(ym.y, ym.mo + 1, 0)).getUTCDate()
  const lead = toD(first).getUTCDay()
  const classify = (iso: string): { kind: 'registrado' | 'previsto' | 'fertil' | 'ovulacao' | null } => {
    if (m.starts.some((s) => iso >= s.start && iso <= s.end)) return { kind: 'registrado' }
    // previsões a partir da última menstruação (até 6 ciclos à frente)
    const d = diff(m.last, iso)
    if (d < 0) return { kind: null }
    const k = Math.floor(d / m.avg)
    if (k > 6) return { kind: null }
    const dayInCycle = (d % m.avg) + 1
    if (k >= 1 && dayInCycle <= m.periodLen) return { kind: 'previsto' }
    if (dayInCycle === m.ovulation) return { kind: 'ovulacao' }
    if (dayInCycle >= m.fertile[0] && dayInCycle <= m.fertile[1]) return { kind: 'fertil' }
    return { kind: null }
  }
  const STYLE = {
    registrado: 'bg-rose-500 text-white',
    previsto: 'border-2 border-dashed border-rose-400 text-rose-700 dark:text-rose-300',
    fertil: 'bg-teal-100 text-teal-900 dark:bg-teal-900/50 dark:text-teal-100',
    ovulacao: 'bg-emerald-600 text-white',
  }
  const shift = (n: number) => setYm(({ y, mo }) => { const t = mo + n; return { y: y + Math.floor(t / 12), mo: ((t % 12) + 12) % 12 } })
  return (
    <section className="card">
      <div className="mb-3 flex items-center justify-between">
        <button className="btn-ghost !p-1.5" onClick={() => shift(-1)} aria-label="Mês anterior"><ChevronLeft className="size-5" /></button>
        <h3 className="font-medium capitalize">{MONTHS[ym.mo]} de {ym.y}</h3>
        <button className="btn-ghost !p-1.5" onClick={() => shift(1)} aria-label="Próximo mês"><ChevronRight className="size-5" /></button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-stone-500">{['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => <div key={i}>{d}</div>)}</div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {Array.from({ length: lead }, (_, i) => <div key={`e${i}`} />)}
        {Array.from({ length: daysIn }, (_, i) => {
          const iso = addDays(first, i)
          const c = classify(iso).kind
          return (
            <div key={iso} className={`grid aspect-square place-items-center rounded-full text-sm tabular-nums transition-all duration-500 motion-reduce:transition-none ${c ? STYLE[c] : ''} ${iso === today ? 'ring-2 ring-stone-900 ring-offset-2 ring-offset-white dark:ring-white dark:ring-offset-stone-900' : ''}`}
              style={{ opacity: shown ? 1 : 0, transform: shown ? 'scale(1)' : 'scale(.6)', transitionDelay: `${i * 12}ms` }}>
              {i + 1}
            </div>
          )
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-stone-600 dark:text-stone-400">
        <span className="flex items-center gap-1.5"><span className="size-3 rounded-full bg-rose-500" /> Menstruação registrada</span>
        <span className="flex items-center gap-1.5"><span className="size-3 rounded-full border-2 border-dashed border-rose-400" /> Prevista</span>
        <span className="flex items-center gap-1.5"><span className="size-3 rounded-full bg-teal-200 dark:bg-teal-800" /> Janela fértil</span>
        <span className="flex items-center gap-1.5"><span className="size-3 rounded-full bg-emerald-600" /> Ovulação</span>
      </div>
    </section>
  )
}

function SymptomBars({ items }: { items: [string, number][] }) {
  const shown = useShown(100)
  const max = Math.max(1, ...items.map(([, n]) => n))
  return (
    <ul className="space-y-1.5">
      {items.slice(0, 8).map(([t, n], i) => (
        <li key={t}>
          <div className="mb-0.5 flex justify-between text-sm"><span className="capitalize">{t}</span><span className="tabular-nums text-stone-500">{n}×</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800">
            <div className="h-full rounded-full bg-rose-400 transition-[width] duration-700 ease-out" style={{ width: shown ? `${(n / max) * 100}%` : '0%', transitionDelay: `${i * 60}ms` }} />
          </div>
        </li>
      ))}
    </ul>
  )
}

// ------------------------------------------------------------------ duração informada
function CycleSettingsForm({ cfg, onDone, cancelable = true }: { cfg: Settings | null; onDone: (c: Settings | null) => void; cancelable?: boolean }) {
  const [len, setLen] = useState(String(cfg?.cycle_length ?? ''))
  const [per, setPer] = useState(String(cfg?.period_length ?? ''))
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function save() {
    const c = len ? Number(len) : null, p = per ? Number(per) : null
    if (c !== null && (!Number.isInteger(c) || c < 18 || c > 60)) { setErr('O ciclo deve ter entre 18 e 60 dias.'); return }
    if (p !== null && (!Number.isInteger(p) || p < 1 || p > 12)) { setErr('A menstruação deve durar entre 1 e 12 dias.'); return }
    setBusy(true)
    const { error } = await supabase.from('cycle_settings').upsert({ cycle_length: c, period_length: p })
    setBusy(false)
    if (error) { setErr('Não foi possível salvar. Tente de novo.'); return }
    onDone({ cycle_length: c, period_length: p })
  }
  return (
    <div className="mt-3 rounded-xl border border-stone-200 p-3 text-sm dark:border-stone-700">
      <div className="grid grid-cols-2 gap-2">
        <label className="block"><span className="text-xs text-stone-500">Meu ciclo dura (dias)</span><input className="input mt-1" inputMode="numeric" value={len} onChange={(e) => setLen(e.target.value.replace(/\D/g, ''))} placeholder="ex.: 36" /></label>
        <label className="block"><span className="text-xs text-stone-500">Menstruação dura (dias)</span><input className="input mt-1" inputMode="numeric" value={per} onChange={(e) => setPer(e.target.value.replace(/\D/g, ''))} placeholder="ex.: 5" /></label>
      </div>
      {err && <p className="mt-2 text-xs text-rose-600">{err}</p>}
      <div className="mt-2 flex justify-end gap-2">
        {cancelable && <button className="btn-ghost !py-1 text-xs" onClick={() => onDone(null)}>Cancelar</button>}
        <button className="btn-primary !py-1 text-xs" disabled={busy} onClick={() => void save()}>Salvar</button>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ página
export function CyclePage({ ownerId, embedded = false }: { ownerId?: string; embedded?: boolean }) {
  const { session } = useAuth()
  const owner = ownerId ?? session!.user.id
  const readOnly = owner !== session?.user.id
  const [rows, setRows] = useState<Entry[] | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [phaseInfo, setPhaseInfo] = useState<Phase | null>(null)
  const [cfg, setCfg] = useState<Settings | null>(null)
  const [editCfg, setEditCfg] = useState(false)

  const load = useCallback(async () => {
    const { data } = await supabase.from('cycle_entries').select('id, kind, started_on, ended_on, flow, symptoms')
      .eq('owner_id', owner).order('started_on', { ascending: false }).limit(500)
    const { data: c } = await supabase.from('cycle_settings').select('cycle_length, period_length').eq('owner_id', owner).maybeSingle()
    setCfg((c ?? null) as Settings | null)
    setRows((data ?? []) as Entry[])
  }, [owner])
  useEffect(() => { void load() }, [load, refresh])

  const m = useMemo(() => (rows ? buildModel(rows, todayISO(), cfg) : null), [rows, cfg])
  const symptoms = useMemo(() => {
    const from = addDays(todayISO(), -183)
    const c = new Map<string, number>()
    ;(rows ?? []).filter((r) => r.started_on >= from).forEach((r) => (r.symptoms ?? []).forEach((s) => { const k = s.trim().toLowerCase(); if (k) c.set(k, (c.get(k) ?? 0) + 1) }))
    return [...c.entries()].sort((a, b) => b[1] - a[1])
  }, [rows])
  const history = useMemo(() => {
    if (!m) return []
    const out: { key: string; label: string; a: number }[] = []
    for (let i = 1; i < m.starts.length; i++) out.push({ key: m.starts[i - 1].start, label: br(m.starts[i - 1].start), a: diff(m.starts[i - 1].start, m.starts[i].start) })
    return out.slice(-8)
  }, [m])

  const ph = m && m.day <= m.avg ? phaseOf(m.day, m) : null
  const info = phaseInfo ?? ph

  return (
    <div>
      {!embedded && (
        <PageHeader title="Ciclo menstrual" subtitle="Seu ciclo em fases, com previsões estimadas a partir dos seus registros."
          actions={!readOnly && <div className="flex flex-wrap gap-2"><CycleImport owner={owner} existing={new Set((rows ?? []).filter((r) => r.kind === 'menstruacao').map((r) => r.started_on))} onDone={() => setRefresh((k) => k + 1)} /><Link to="/app/assistente" className="btn-outline"><Sparkles className="size-4" /> Pelo assistente</Link></div>} />
      )}
      {!embedded && !readOnly && <PendingDrafts moduleKey="ciclo" moduleName="Ciclo" onDecided={() => setRefresh((k) => k + 1)} />}

      {rows === null ? <Spinner className="size-6" /> : !m ? (
        <div className="mb-6">
          <EmptyState icon={CalendarHeart} title="Registre sua última menstruação">
            {readOnly ? 'A cliente ainda não registrou menstruações.' : 'Com o primeiro registro (data de início) já aparece a roda do ciclo. A partir do segundo, as previsões usam a sua média.'}
          </EmptyState>
          {!readOnly && <div className="mx-auto mt-3 max-w-sm"><CycleSettingsForm cfg={cfg} cancelable={false} onDone={(c) => { if (c) setCfg(c) }} /></div>}
        </div>
      ) : (
        <div className="mb-8 space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="card">
              <CycleWheel key={`${m.last}-${m.avg}`} m={m} />
              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-stone-100 p-2 dark:bg-stone-800"><div className="text-[11px] text-stone-500">{m.source === 'medido' ? 'Ciclo médio' : m.source === 'informado' ? 'Ciclo informado' : 'Ciclo (padrão)'}</div><div className="font-display text-lg font-semibold">{m.avg} dias</div></div>
                <div className="rounded-xl bg-stone-100 p-2 dark:bg-stone-800"><div className="text-[11px] text-stone-500">Menstruação</div><div className="font-display text-lg font-semibold">~{m.periodLen} dias</div></div>
                <div className="rounded-xl bg-rose-50 p-2 dark:bg-rose-950/40"><div className="text-[11px] text-stone-500">Próxima</div><div className="font-display text-lg font-semibold">{br(m.next)}</div></div>
              </div>
              <p className="mt-3 text-center text-xs text-stone-500">
                Previsão: entre <b>{br(addDays(m.next, -m.spread))}</b> e <b>{br(addDays(m.next, m.spread))}</b>.
                {m.source === 'padrao' && ' Usando 28 dias (média comum): informe a duração do seu ciclo ou registre mais menstruações.'}
                {m.source === 'informado' && ` Usando os ${m.avg} dias informados${m.measured ? ` (medido até agora: ${m.measured} dias)` : ''} até haver 3 ciclos registrados.`}
              </p>
              {!readOnly && (editCfg
                ? <CycleSettingsForm cfg={cfg} onDone={(c) => { setEditCfg(false); if (c) setCfg(c) }} />
                : <button className="btn-ghost mx-auto mt-1 flex !py-1 text-xs" onClick={() => setEditCfg(true)}>{cfg?.cycle_length ? `Meu ciclo: ${cfg.cycle_length} dias · alterar` : 'Informar a duração do meu ciclo'}</button>)}
            </section>

            <section className="card">
              <h3 className="mb-3 text-sm font-semibold">As fases do ciclo</h3>
              <div className="flex h-4 overflow-hidden rounded-full">
                {(['menstrual', 'folicular', 'fertil', 'ovulacao', 'lutea'] as Phase[]).map((p) => {
                  const days = Array.from({ length: m.avg }, (_, i) => phaseOf(i + 1, m)).filter((x) => x === p).length
                  return <button key={p} onClick={() => setPhaseInfo(p)} className={`${PHASES[p].bg} transition-opacity ${info && info !== p ? 'opacity-40' : ''}`} style={{ width: `${(days / m.avg) * 100}%` }} aria-label={PHASES[p].label} />
                })}
              </div>
              <ul className="mt-4 space-y-2">
                {(['menstrual', 'folicular', 'fertil', 'ovulacao', 'lutea'] as Phase[]).map((p) => {
                  const ds = Array.from({ length: m.avg }, (_, i) => i + 1).filter((d) => phaseOf(d, m) === p)
                  const active = info === p
                  return (
                    <li key={p}>
                      <button onClick={() => setPhaseInfo(active ? null : p)} className={`w-full rounded-xl border p-2.5 text-left transition ${active ? 'border-stone-400 bg-stone-50 dark:border-stone-600 dark:bg-stone-800/60' : 'border-transparent'}`}>
                        <div className="flex items-center gap-2 text-sm">
                          <span className={`size-3 shrink-0 rounded-full ${PHASES[p].dot}`} />
                          <span className="font-medium">{PHASES[p].label}</span>
                          <span className="ml-auto text-xs tabular-nums text-stone-500">{ds.length ? (ds.length === 1 ? `dia ${ds[0]}` : `dias ${ds[0]}–${ds[ds.length - 1]}`) : ''}</span>
                          {ph === p && <span className="badge bg-stone-900 text-white dark:bg-white dark:text-stone-900">agora</span>}
                        </div>
                        {active && <p className="mt-1.5 text-sm text-stone-600 motion-safe:animate-[fadein_.3s_ease-out] dark:text-stone-300">{PHASES[p].text}</p>}
                      </button>
                    </li>
                  )
                })}
              </ul>
              <p className="mt-3 flex items-start gap-1.5 text-[11px] text-stone-500"><Info className="mt-0.5 size-3.5 shrink-0" /> Datas de ovulação e janela fértil são estimativas. Não use como método contraceptivo.</p>
            </section>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <MonthCalendar m={m} />
            <section className="card">
              <h3 className="mb-2 text-sm font-semibold">Duração dos últimos ciclos</h3>
              {history.length ? (
                <>
                  <BarChart data={history} goal={m.avg} aLabel="Duração" unit="dias" aClass="fill-rose-400" height={160} />
                  <p className="mt-1 text-xs text-stone-500">A linha tracejada é a sua média. Ciclos entre 21 e 35 dias são considerados comuns em adultas.</p>
                </>
              ) : <p className="text-sm text-stone-500">Aparece a partir do segundo ciclo registrado.</p>}
              {symptoms.length > 0 && (
                <>
                  <h3 className="mb-2 mt-5 text-sm font-semibold">Sintomas mais frequentes (6 meses)</h3>
                  <SymptomBars items={symptoms} />
                </>
              )}
            </section>
          </div>
        </div>
      )}

      <h3 className="mb-2 text-sm font-semibold text-stone-600 dark:text-stone-300">Registros</h3>
      <ModulePage key={refresh} config={MODULES.ciclo} ownerId={ownerId} embedded onChanged={() => setRefresh((k) => k + 1)} hideSummary />
      {!embedded && <p className="mt-8 text-xs text-stone-500">Estimativas baseadas nos seus registros. Ciclos muito irregulares, atrasos longos ou dor intensa merecem conversa com um profissional de saúde.</p>}
    </div>
  )
}
