import { CalendarDays, Check, NotebookPen, ChevronLeft, ChevronRight, CircleDollarSign, Pencil, Plus, Trash2, UserX, Video, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { Alert, EmptyState, PageHeader, Spinner } from '../../components/ui'
import { errorMessage, supabase } from '../../lib/supabase'
import { money, todayISO } from '../../modules/config'
import { BarChart, MeterBar, useCountUp } from '../../modules/wellness/charts'

export interface Appointment {
  id: string; owner_id: string; client_id: string | null; client_name: string; starts_at: string; duration_min: number
  mode: 'presencial' | 'online'; location: string | null; status: 'agendada' | 'realizada' | 'cancelada' | 'faltou'
  price_cents: number | null; payment_status: 'pendente' | 'pago' | 'isento'; paid_on: string | null; payment_method: string | null; notes: string | null
}

// ------------------------------------------------------------------ datas no fuso de São Paulo
const TZ = 'America/Sao_Paulo'
const localParts = (iso: string) => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso))
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? ''
  return { date: `${g('year')}-${g('month')}-${g('day')}`, time: `${g('hour')}:${g('minute')}` }
}
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const mondayOf = (iso: string) => { const wd = new Date(`${iso}T12:00:00Z`).getUTCDay(); return addDays(iso, -((wd + 6) % 7)) }
const startOf = (date: string) => new Date(`${date}T00:00:00-03:00`).toISOString()
const dayTitle = (date: string) => new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`))
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

export const STATUS: Record<Appointment['status'], { label: string; cls: string }> = {
  agendada: { label: 'Agendada', cls: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300' },
  realizada: { label: 'Realizada', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' },
  cancelada: { label: 'Cancelada', cls: 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-400' },
  faltou: { label: 'Faltou', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
}
const PAY: Record<Appointment['payment_status'], { label: string; cls: string }> = {
  pendente: { label: 'A receber', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
  pago: { label: 'Pago', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' },
  isento: { label: 'Sem cobrança', cls: 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-400' },
}

async function fetchRange(from: string, to: string) {
  const { data } = await supabase.from('pro_appointments').select('*').gte('starts_at', startOf(from)).lt('starts_at', startOf(to)).order('starts_at')
  return (data ?? []) as Appointment[]
}
async function patch(id: string, p: Partial<Appointment>) {
  const { error } = await supabase.from('pro_appointments').update(p).eq('id', id)
  return error ? errorMessage(error) : null
}

function useClients() {
  const { session } = useAuth()
  const [clients, setClients] = useState<{ id: string; name: string }[]>([])
  useEffect(() => {
    void (async () => {
      const { data: links } = await supabase.from('professional_client_links').select('client_id').eq('professional_id', session!.user.id).in('status', ['invited', 'active'])
      const ids = (links ?? []).map((l) => l.client_id)
      if (!ids.length) return setClients([])
      const { data: ps } = await supabase.from('profiles').select('id, full_name').in('id', ids)
      setClients(ids.map((id) => ({ id, name: (ps ?? []).find((p) => p.id === id)?.full_name ?? 'Cliente' })).sort((a, b) => a.name.localeCompare(b.name)))
    })()
  }, [session])
  return clients
}

// ------------------------------------------------------------------ formulário
function AppointmentForm({ initial, day, onClose, onSaved }: { initial: Appointment | null; day: string; onClose: () => void; onSaved: () => void }) {
  const clients = useClients()
  const lp = initial ? localParts(initial.starts_at) : null
  const [f, setF] = useState({
    client: initial?.client_id ?? (initial ? 'avulso' : ''), client_name: initial?.client_name ?? '',
    date: lp?.date ?? day, time: lp?.time ?? '09:00', duration_min: String(initial?.duration_min ?? 50), mode: initial?.mode ?? 'presencial',
    location: initial?.location ?? '', status: initial?.status ?? 'agendada', price: initial?.price_cents != null ? (initial.price_cents / 100).toFixed(2).replace('.', ',') : '',
    payment_status: initial?.payment_status ?? 'pendente', paid_on: initial?.paid_on ?? '', payment_method: initial?.payment_method ?? '', notes: initial?.notes ?? '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))

  async function save(e: FormEvent) {
    e.preventDefault(); setError('')
    const linked = f.client && f.client !== 'avulso' ? clients.find((c) => c.id === f.client) : null
    const name = linked?.name ?? f.client_name.trim()
    if (!name) return setError('Escolha o cliente ou escreva o nome.')
    const price = f.price.trim() ? Math.round(Number(f.price.replace(/\./g, '').replace(',', '.')) * 100) : null
    if (price != null && !Number.isFinite(price)) return setError('Valor inválido. Use o formato 200,00')
    const row = {
      client_id: linked?.id ?? null, client_name: name, starts_at: new Date(`${f.date}T${f.time}:00-03:00`).toISOString(),
      duration_min: Number(f.duration_min) || 50, mode: f.mode, location: f.location.trim() || null, status: f.status, price_cents: price,
      payment_status: f.payment_status, paid_on: f.payment_status === 'pago' ? (f.paid_on || null) : null,
      payment_method: f.payment_method.trim() || null, notes: f.notes.trim() || null,
    }
    setBusy(true)
    const { error } = initial ? await supabase.from('pro_appointments').update(row).eq('id', initial.id) : await supabase.from('pro_appointments').insert(row)
    setBusy(false)
    if (error) return setError(/row-level|policy/i.test(error.message) ? 'Seu cadastro profissional precisa estar aprovado, e o cliente precisa estar vinculado a você.' : errorMessage(error))
    onSaved()
  }
  async function remove() {
    if (!initial || !confirm('Apagar esta consulta?')) return
    await supabase.from('pro_appointments').delete().eq('id', initial.id)
    onSaved()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <form onSubmit={save} onClick={(e) => e.stopPropagation()} className="max-h-[92dvh] w-full max-w-lg space-y-3 overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-3xl dark:bg-stone-900">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold">{initial ? 'Editar consulta' : 'Nova consulta'}</h2>
          <button type="button" className="btn-ghost !p-2" onClick={onClose} aria-label="Fechar"><X className="size-5" /></button>
        </div>
        <label className="block"><span className="label">Cliente</span>
          <select className="input" value={f.client} onChange={set('client')} required>
            <option value="" disabled>Escolha…</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            <option value="avulso">Outra pessoa (não cadastrada)</option>
          </select></label>
        {f.client === 'avulso' && <label className="block"><span className="label">Nome</span><input className="input" value={f.client_name} onChange={set('client_name')} required /></label>}
        <div className="grid grid-cols-3 gap-2">
          <label className="col-span-2 block"><span className="label">Data</span><input type="date" className="input" value={f.date} onChange={set('date')} required /></label>
          <label className="block"><span className="label">Hora</span><input type="time" className="input" value={f.time} onChange={set('time')} required /></label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="label">Duração (min)</span><input inputMode="numeric" className="input" value={f.duration_min} onChange={set('duration_min')} /></label>
          <label className="block"><span className="label">Formato</span>
            <select className="input" value={f.mode} onChange={set('mode')}><option value="presencial">Presencial</option><option value="online">Online</option></select></label>
        </div>
        {f.mode === 'online'
          ? <p className="rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-900 dark:bg-sky-950/40 dark:text-sky-200"><Video className="mr-1 inline size-3.5" />A chamada de vídeo é feita aqui no app. Se a pessoa tiver cadastro, o botão "Entrar" aparece para ela também.</p>
          : <label className="block"><span className="label">Local</span><input className="input" value={f.location} onChange={set('location')} /></label>}
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="label">Situação</span>
            <select className="input" value={f.status} onChange={set('status')}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
          <label className="block"><span className="label">Valor (R$)</span><input inputMode="decimal" className="input" value={f.price} onChange={set('price')} placeholder="200,00" /></label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="label">Pagamento</span>
            <select className="input" value={f.payment_status} onChange={set('payment_status')}>{Object.entries(PAY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
          {f.payment_status === 'pago'
            ? <label className="block"><span className="label">Pago em</span><input type="date" className="input" value={f.paid_on} onChange={set('paid_on')} /></label>
            : <div />}
        </div>
        {f.payment_status === 'pago' && <label className="block"><span className="label">Forma de pagamento</span><input className="input" value={f.payment_method} onChange={set('payment_method')} placeholder="Pix, cartão, dinheiro…" /></label>}
        <label className="block"><span className="label">Observações (só você vê)</span><textarea className="input min-h-16" value={f.notes} onChange={set('notes')} /></label>
        {error && <Alert>{error}</Alert>}
        <div className="flex items-center gap-2">
          {initial && <button type="button" className="btn-danger" onClick={() => void remove()}><Trash2 className="size-4" /> Apagar</button>}
          <button className="btn-primary ml-auto" disabled={busy}>{busy && <Spinner />} Salvar</button>
        </div>
      </form>
    </div>
  )
}

// ------------------------------------------------------------------ cartão de consulta
function AppointmentCard({ a, onEdit, onChanged }: { a: Appointment; onEdit: () => void; onChanged: () => void }) {
  const [error, setError] = useState('')
  const t = localParts(a.starts_at).time
  const act = async (p: Partial<Appointment>) => { const e = await patch(a.id, p); if (e) setError(e); else onChanged() }
  const isPast = new Date(a.starts_at).getTime() < Date.now()
  return (
    <li className={`rounded-2xl border bg-white p-3 dark:bg-stone-900 ${a.status === 'cancelada' ? 'border-stone-200 opacity-60 dark:border-stone-800' : 'border-stone-200 dark:border-stone-800'}`}>
      <div className="flex items-start gap-3">
        <div className="w-14 shrink-0 text-center">
          <div className="font-display text-lg font-semibold tabular-nums leading-tight">{t}</div>
          <div className="text-[11px] text-stone-500">{a.duration_min} min</div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium">{a.client_name}</span>
            {a.mode === 'online' && <Video className="size-3.5 text-stone-400" aria-label="Online" />}
          </div>
          <div className="mt-1 flex flex-wrap gap-1">
            <span className={`badge ${STATUS[a.status].cls}`}>{STATUS[a.status].label}</span>
            {a.price_cents != null && a.status !== 'cancelada' && <span className={`badge ${PAY[a.payment_status].cls}`}>{PAY[a.payment_status].label} · {money(a.price_cents)}</span>}
          </div>
          {a.location && <div className="mt-1 truncate text-xs text-stone-500">{a.location}</div>}
        </div>
        <button className="btn-ghost !p-1.5" onClick={onEdit} aria-label="Editar"><Pencil className="size-4" /></button>
      </div>
      {a.status !== 'cancelada' && (
        <div className="mt-2 flex flex-wrap gap-1.5 pl-[68px]">
          {a.mode === 'online' && a.status === 'agendada' && <Link to={`/pro/consulta/${a.id}`} className="btn-primary !px-2.5 !py-1 text-xs"><Video className="size-3.5" /> Entrar na chamada</Link>}
          {a.client_id && <Link to={`/pro/clientes/${a.client_id}?prontuario=1&consulta=${a.id}`} className="btn-outline !px-2.5 !py-1 text-xs"><NotebookPen className="size-3.5" /> Prontuário</Link>}
          {a.status === 'agendada' && isPast && <button className="btn-outline !px-2.5 !py-1 text-xs" onClick={() => void act({ status: 'realizada' })}><Check className="size-3.5" /> Realizada</button>}
          {a.status === 'agendada' && isPast && <button className="btn-ghost !px-2.5 !py-1 text-xs" onClick={() => void act({ status: 'faltou' })}><UserX className="size-3.5" /> Faltou</button>}
          {a.payment_status === 'pendente' && a.price_cents != null && <button className="btn-outline !px-2.5 !py-1 text-xs" onClick={() => void act({ payment_status: 'pago' })}><CircleDollarSign className="size-3.5" /> Marcar pago</button>}
          {a.status === 'agendada' && !isPast && <button className="btn-ghost !px-2.5 !py-1 text-xs text-stone-500" onClick={() => confirm('Cancelar esta consulta?') && void act({ status: 'cancelada' })}><X className="size-3.5" /> Cancelar</button>}
        </div>
      )}
      {error && <div className="mt-2"><Alert>{error}</Alert></div>}
    </li>
  )
}

// ------------------------------------------------------------------ agenda (semana)
export function ProAgendaPage() {
  const today = todayISO()
  const [week, setWeek] = useState(() => mondayOf(today))
  const [rows, setRows] = useState<Appointment[] | null>(null)
  const [editing, setEditing] = useState<{ a: Appointment | null; day: string } | null>(null)
  const load = useCallback(async () => setRows(await fetchRange(week, addDays(week, 7))), [week])
  useEffect(() => { setRows(null); void load() }, [load])

  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i))
  const byDay = useMemo(() => {
    const m = new Map<string, Appointment[]>()
    ;(rows ?? []).forEach((a) => { const d = localParts(a.starts_at).date; m.set(d, [...(m.get(d) ?? []), a]) })
    return m
  }, [rows])
  const active = (rows ?? []).filter((a) => a.status !== 'cancelada')
  const expected = active.reduce((s, a) => s + (a.payment_status !== 'isento' ? a.price_cents ?? 0 : 0), 0)
  const label = `${days[0].slice(8, 10)}/${days[0].slice(5, 7)} a ${days[6].slice(8, 10)}/${days[6].slice(5, 7)}`

  return (
    <div>
      <PageHeader title="Agenda profissional" subtitle="Suas consultas da semana. Os valores e observações só você vê."
        actions={<div className="flex gap-2"><Link to="/pro/financeiro" className="btn-outline"><CircleDollarSign className="size-4" /> Financeiro</Link><button className="btn-primary" onClick={() => setEditing({ a: null, day: today >= week && today < addDays(week, 7) ? today : week })}><Plus className="size-4" /> Nova consulta</button></div>} />
      <div className="mb-4 flex items-center justify-between">
        <button className="btn-ghost !p-2" onClick={() => setWeek((w) => addDays(w, -7))} aria-label="Semana anterior"><ChevronLeft className="size-5" /></button>
        <div className="text-center">
          <div className="font-medium">Semana {label}</div>
          {week !== mondayOf(today) && <button className="text-xs text-brand-700 underline dark:text-brand-300" onClick={() => setWeek(mondayOf(today))}>voltar para hoje</button>}
        </div>
        <button className="btn-ghost !p-2" onClick={() => setWeek((w) => addDays(w, 7))} aria-label="Próxima semana"><ChevronRight className="size-5" /></button>
      </div>

      {/* faixa dos dias */}
      <div className="mb-5 grid grid-cols-7 gap-1">
        {days.map((d) => {
          const n = (byDay.get(d) ?? []).filter((a) => a.status !== 'cancelada').length
          return (
            <a key={d} href={`#dia-${d}`} className={`rounded-xl py-2 text-center ${d === today ? 'bg-stone-900 text-white dark:bg-white dark:text-stone-900' : 'bg-stone-100 dark:bg-stone-800'}`}>
              <div className="text-[11px] uppercase opacity-70">{new Intl.DateTimeFormat('pt-BR', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`)).replace('.', '')}</div>
              <div className="font-display text-lg font-semibold leading-tight">{d.slice(8, 10)}</div>
              <div className="mx-auto mt-0.5 flex h-1.5 justify-center gap-0.5">{Array.from({ length: Math.min(n, 5) }, (_, i) => <span key={i} className="size-1.5 rounded-full bg-brand-500" />)}</div>
            </a>
          )
        })}
      </div>

      {rows && <div className="mb-5 grid grid-cols-3 gap-2 text-center">
        <div className="card !p-3"><div className="text-[11px] text-stone-500">Consultas</div><div className="font-display text-xl font-semibold">{active.length}</div></div>
        <div className="card !p-3"><div className="text-[11px] text-stone-500">Realizadas</div><div className="font-display text-xl font-semibold">{active.filter((a) => a.status === 'realizada').length}</div></div>
        <div className="card !p-3"><div className="text-[11px] text-stone-500">Valor da semana</div><div className="font-display text-xl font-semibold">{money(expected)}</div></div>
      </div>}

      {rows === null ? <Spinner className="size-6" /> : rows.length === 0 ? (
        <EmptyState icon={CalendarDays} title="Nenhuma consulta nesta semana" action={<button className="btn-primary" onClick={() => setEditing({ a: null, day: today >= week && today < addDays(week, 7) ? today : week })}><Plus className="size-4" /> Marcar consulta</button>}>
          Marque consultas com seus clientes ou com pessoas ainda não cadastradas.
        </EmptyState>
      ) : (
        <div className="space-y-5">
          {days.filter((d) => byDay.has(d)).map((d) => (
            <section key={d} id={`dia-${d}`}>
              <h3 className={`mb-2 text-xs font-medium uppercase tracking-wide ${d === today ? 'text-brand-700 dark:text-brand-300' : 'text-stone-500'}`}>{d === today ? 'Hoje · ' : ''}{dayTitle(d)}</h3>
              <ul className="space-y-2">{byDay.get(d)!.map((a) => <AppointmentCard key={a.id} a={a} onEdit={() => setEditing({ a, day: d })} onChanged={() => void load()} />)}</ul>
            </section>
          ))}
        </div>
      )}
      {editing && <AppointmentForm initial={editing.a} day={editing.day} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load() }} />}
    </div>
  )
}

// ------------------------------------------------------------------ financeiro
function Money({ cents, className = '' }: { cents: number; className?: string }) {
  const v = useCountUp(cents)
  return <span className={`tabular-nums ${className}`}>{money(v)}</span>
}

export function ProFinancePage() {
  const today = todayISO()
  const [ym, setYm] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 }))
  const [rows, setRows] = useState<Appointment[] | null>(null)
  const [editing, setEditing] = useState<Appointment | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const monthStart = (y: number, m: number) => `${y + Math.floor(m / 12)}-${String((((m % 12) + 12) % 12) + 1).padStart(2, '0')}-01`
  const from6 = monthStart(ym.y, ym.m - 5)
  const toNext = monthStart(ym.y, ym.m + 1)
  const load = useCallback(async () => setRows(await fetchRange(from6, toNext)), [from6, toNext])
  useEffect(() => { setRows(null); void load() }, [load])

  const key = monthStart(ym.y, ym.m).slice(0, 7)
  const month = (rows ?? []).filter((a) => localParts(a.starts_at).date.startsWith(key))
  const charged = (a: Appointment) => a.payment_status !== 'isento' && a.status !== 'cancelada' ? a.price_cents ?? 0 : 0
  const sum = (xs: Appointment[]) => xs.reduce((s, a) => s + charged(a), 0)
  const received = month.filter((a) => a.payment_status === 'pago')
  const owed = month.filter((a) => a.payment_status === 'pendente' && (a.status === 'realizada' || a.status === 'faltou'))
  const upcoming = month.filter((a) => a.status === 'agendada' && a.payment_status === 'pendente')
  const total = sum(month.filter((a) => a.status !== 'cancelada'))
  const count = (s: Appointment['status']) => month.filter((a) => a.status === s).length

  const chart = Array.from({ length: 6 }, (_, i) => {
    const k = monthStart(ym.y, ym.m - 5 + i).slice(0, 7)
    const xs = (rows ?? []).filter((a) => localParts(a.starts_at).date.startsWith(k))
    return { key: k, label: MONTHS_SHORT[Number(k.slice(5, 7)) - 1], a: sum(xs.filter((a) => a.payment_status === 'pago')) / 100, b: sum(xs.filter((a) => a.payment_status === 'pendente')) / 100 }
  })
  const byClient = useMemo(() => {
    const m = new Map<string, { n: number; total: number; paid: number }>()
    month.filter((a) => a.status !== 'cancelada').forEach((a) => {
      const c = m.get(a.client_name) ?? { n: 0, total: 0, paid: 0 }
      c.n++; c.total += charged(a); if (a.payment_status === 'pago') c.paid += charged(a)
      m.set(a.client_name, c)
    })
    return [...m.entries()].sort((a, b) => b[1].total - a[1].total)
  }, [month])
  const shift = (n: number) => setYm(({ y, m }) => { const t = m + n; return { y: y + Math.floor(t / 12), m: ((t % 12) + 12) % 12 } })
  const list = sel === 'recebido' ? received : sel === 'receber' ? owed : sel === 'realizar' ? upcoming : null

  return (
    <div>
      <PageHeader title="Financeiro das consultas" subtitle="Quanto você já recebeu, o que falta receber e o que ainda vai acontecer."
        actions={<Link to="/pro/agenda" className="btn-outline"><CalendarDays className="size-4" /> Agenda</Link>} />
      <div className="mb-4 flex items-center justify-between">
        <button className="btn-ghost !p-2" onClick={() => shift(-1)} aria-label="Mês anterior"><ChevronLeft className="size-5" /></button>
        <div className="font-medium capitalize">{MONTHS[ym.m]} de {ym.y}</div>
        <button className="btn-ghost !p-2" onClick={() => shift(1)} aria-label="Próximo mês"><ChevronRight className="size-5" /></button>
      </div>

      {rows === null ? <Spinner className="size-6" /> : (
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-3">
            {([['recebido', 'Recebido', received, 'text-emerald-600', 'Consultas pagas'], ['receber', 'A receber', owed, 'text-amber-600', 'Já atendidas, ainda não pagas'], ['realizar', 'A realizar', upcoming, 'text-sky-600', 'Agendadas, ainda por acontecer']] as const).map(([k, l, xs, c, hint]) => (
              <button key={k} onClick={() => setSel(sel === k ? null : k)} className={`card !p-4 text-left transition ${sel === k ? 'ring-2 ring-stone-900 dark:ring-white' : ''}`}>
                <div className="text-xs text-stone-500">{l} · {xs.length}</div>
                <Money key={`${key}-${k}`} cents={sum(xs)} className={`font-display text-2xl font-semibold ${c}`} />
                <div className="text-[11px] text-stone-500">{hint}</div>
              </button>
            ))}
          </div>

          {list && (
            <section className="card">
              <h3 className="mb-2 text-sm font-semibold">{sel === 'recebido' ? 'Recebidos' : sel === 'receber' ? 'A receber' : 'A realizar'} em {MONTHS[ym.m]}</h3>
              {list.length === 0 ? <p className="text-sm text-stone-500">Nada aqui.</p> : (
                <ul className="divide-y divide-stone-100 dark:divide-stone-800">
                  {list.map((a) => {
                    const p = localParts(a.starts_at)
                    return (
                      <li key={a.id} className="flex items-center gap-3 py-2 text-sm">
                        <span className="w-20 shrink-0 tabular-nums text-stone-500">{p.date.slice(8, 10)}/{p.date.slice(5, 7)} {p.time}</span>
                        <span className="min-w-0 flex-1 truncate">{a.client_name}</span>
                        <span className="shrink-0 tabular-nums font-medium">{money(charged(a))}</span>
                        {a.payment_status === 'pendente' && <button className="btn-outline !px-2 !py-1 text-xs" onClick={() => void patch(a.id, { payment_status: 'pago' }).then(load)}>Pago</button>}
                        <button className="btn-ghost !p-1" onClick={() => setEditing(a)} aria-label="Editar"><Pencil className="size-3.5" /></button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="card">
              <h3 className="mb-3 text-sm font-semibold">Situação do mês</h3>
              <div className="space-y-3">
                <MeterBar label="Recebido do total" value={sum(received) / 100} goal={total / 100 || null} unit="R$" color="bg-emerald-500" />
                <MeterBar label="Consultas realizadas" value={count('realizada')} goal={month.filter((a) => a.status !== 'cancelada').length || null} unit="" color="bg-sky-500" delay={120} />
              </div>
              <div className="mt-4 grid grid-cols-4 gap-2 text-center text-xs">
                {(Object.keys(STATUS) as Appointment['status'][]).map((s) => (
                  <div key={s} className={`rounded-xl p-2 ${STATUS[s].cls}`}><div className="font-display text-lg font-semibold">{count(s)}</div>{STATUS[s].label}{s === 'cancelada' || s === 'faltou' ? '' : 's'}</div>
                ))}
              </div>
            </section>
            <section className="card">
              <h3 className="mb-1 text-sm font-semibold">Últimos 6 meses (R$)</h3>
              <div className="mb-2 flex gap-3 text-xs text-stone-500"><span className="flex items-center gap-1"><span className="size-2.5 rounded-sm bg-emerald-500" /> Recebido</span><span className="flex items-center gap-1"><span className="size-2.5 rounded-sm bg-amber-400" /> A receber / a realizar</span></div>
              <BarChart key={key} data={chart} aLabel="Recebido" bLabel="Em aberto" unit="R$" aClass="fill-emerald-500" bClass="fill-amber-400" selected={key} height={170}
                onSelect={(k) => setYm({ y: Number(k.slice(0, 4)), m: Number(k.slice(5, 7)) - 1 })} />
            </section>
          </div>

          {byClient.length > 0 && (
            <section className="card">
              <h3 className="mb-2 text-sm font-semibold">Por cliente</h3>
              <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
                {byClient.map(([name, c]) => (
                  <li key={name} className="flex items-center gap-3 py-2">
                    <span className="min-w-0 flex-1 truncate">{name}</span>
                    <span className="text-xs text-stone-500">{c.n} {c.n === 1 ? 'consulta' : 'consultas'}</span>
                    <span className="w-24 text-right tabular-nums">{money(c.total)}</span>
                    <span className={`w-24 text-right text-xs ${c.paid >= c.total ? 'text-emerald-600' : 'text-amber-600'}`}>{c.paid >= c.total ? 'quitado' : `falta ${money(c.total - c.paid)}`}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="text-xs text-stone-500">Os valores entram no mês da consulta. Consultas canceladas e "sem cobrança" não somam.</p>
        </div>
      )}
      {editing && <AppointmentForm initial={editing} day={today} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load() }} />}
    </div>
  )
}

// ------------------------------------------------------------------ resumo do dia (painel)
export function TodayAppointments() {
  const today = todayISO()
  const [rows, setRows] = useState<Appointment[] | null>(null)
  useEffect(() => { void fetchRange(today, addDays(today, 1)).then(setRows) }, [today])
  const xs = (rows ?? []).filter((a) => a.status !== 'cancelada')
  return (
    <section className="card">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="font-medium">Consultas de hoje</h3>
        <Link to="/pro/agenda" className="text-sm text-brand-700 underline dark:text-brand-300">Abrir agenda</Link>
      </div>
      {rows === null ? <Spinner /> : xs.length === 0 ? <p className="text-sm text-stone-500">Nenhuma consulta hoje.</p> : (
        <ul className="space-y-1.5 text-sm">
          {xs.map((a) => <li key={a.id} className="flex items-center gap-2"><span className="w-12 tabular-nums text-stone-500">{localParts(a.starts_at).time}</span><span className="flex-1 truncate">{a.client_name}</span><span className={`badge ${STATUS[a.status].cls}`}>{STATUS[a.status].label}</span></li>)}
        </ul>
      )}
    </section>
  )
}
