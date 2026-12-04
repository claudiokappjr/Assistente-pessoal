import { CalendarDays, Maximize2, Minimize2, NotebookPen, PhoneOff, Video } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Alert, Spinner } from '../components/ui'
import { supabase } from '../lib/supabase'
import { todayISO } from '../modules/config'

// ------------------------------------------------------------------ chamada global (flutuante)
// A chamada fica num lugar fixo do app (fora das telas), então a pessoa pode navegar
// por todos os menus sem derrubar o vídeo. Só muda o tamanho da janela.
interface Call { appointmentId: string; url: string; role: 'pro' | 'client'; clientId: string | null; clientName: string | null }
interface CallCtx { call: Call | null; size: 'grande' | 'pequena'; setSize: (s: 'grande' | 'pequena') => void; start: (id: string) => Promise<string | null>; end: () => void }
const Ctx = createContext<CallCtx | null>(null)
export const useCall = () => useContext(Ctx)!

export function CallProvider({ children }: { children: ReactNode }) {
  const [call, setCall] = useState<Call | null>(null)
  const [size, setSize] = useState<'grande' | 'pequena'>('grande')
  const start = useCallback(async (id: string) => {
    if (call?.appointmentId === id) { setSize('grande'); return null }
    // Sessão aberta há muito tempo (ex.: tablet) pode estar vencida: renova e tenta de novo.
    const invoke = async () => {
      const { data: s } = await supabase.auth.getSession()
      return supabase.functions.invoke('video-room', { body: { appointment_id: id }, headers: s.session ? { Authorization: `Bearer ${s.session.access_token}` } : undefined })
    }
    let { data, error } = await invoke()
    if (error && (error as { context?: Response }).context?.status === 401) {
      await supabase.auth.refreshSession()
      ;({ data, error } = await invoke())
    }
    if (error) {
      const ctx = (error as { context?: Response }).context
      if (ctx?.status === 401) return 'Sua sessão expirou. Saia e entre de novo no app para abrir a chamada.'
      try {
        const b = await ctx?.json()
        let d = b?.error ?? 'Não consegui abrir a chamada agora.'
        if (b?.opens_at) d += ` Ela abre às ${new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date(b.opens_at))}.`
        return d
      } catch { return 'Não consegui abrir a chamada agora.' }
    }
    setCall({ appointmentId: id, url: data.url, role: data.role, clientId: data.client_id ?? null, clientName: data.client_name ?? null })
    setSize('grande')
    return null
  }, [call])
  const end = useCallback(() => { if (confirm('Sair da chamada?')) setCall(null) }, [])
  return <Ctx.Provider value={{ call, size, setSize, start, end }}>{children}<FloatingCall /></Ctx.Provider>
}

/** Janela do vídeo: grande ou pequena; a pequena pode ser ARRASTADA (pela barra) e
 * REDIMENSIONADA (canto inferior direito), para escrever no prontuário e ver os módulos ao lado. */
function FloatingCall() {
  const { call, size, setSize, end } = useCall()
  const navigate = useNavigate()
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  useEffect(() => {
    if (size !== 'pequena' || box) return
    const w = Math.min(320, window.innerWidth - 24), h = Math.round(w * 0.68)
    setBox({ x: window.innerWidth - w - 12, y: window.innerHeight - h - 96, w, h })
  }, [size, box])
  if (!call) return null
  const big = size === 'grande'
  const prontuario = call.role === 'pro' && call.clientId ? `/pro/clientes/${call.clientId}?prontuario=1&consulta=${call.appointmentId}` : null
  const clamp = (b: { x: number; y: number; w: number; h: number }) => {
    const w = Math.max(200, Math.min(b.w, window.innerWidth - 8)), h = Math.max(140, Math.min(b.h, window.innerHeight - 8))
    return { w, h, x: Math.max(4, Math.min(b.x, window.innerWidth - w - 4)), y: Math.max(4, Math.min(b.y, window.innerHeight - h - 4)) }
  }
  function startDrag(e: React.PointerEvent, mode: 'mover' | 'tamanho') {
    if (big || !box || (e.target as HTMLElement).closest('button')) return
    e.preventDefault()
    const sx = e.clientX, sy = e.clientY, start = box
    setDragging(true)
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - sx, dy = ev.clientY - sy
      setBox(clamp(mode === 'mover' ? { ...start, x: start.x + dx, y: start.y + dy } : { ...start, w: start.w + dx, h: start.h + dy }))
    }
    const up = () => { setDragging(false); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  const style = !big && box ? { left: box.x, top: box.y, width: box.w, height: box.h } : undefined
  return (
    <div style={style} className={`fixed z-[60] flex flex-col overflow-hidden rounded-2xl border border-stone-700 bg-stone-950 shadow-2xl ${dragging ? '' : 'transition-[width,height] duration-200'} ${big
      ? 'inset-x-2 bottom-20 top-16 lg:inset-x-auto lg:bottom-4 lg:right-4 lg:top-auto lg:h-[min(560px,75vh)] lg:w-[min(760px,calc(100vw-20rem))]'
      : ''}`}>
      <div onPointerDown={(e) => startDrag(e, 'mover')} className={`flex items-center gap-1 bg-stone-900 px-2 py-1.5 text-xs text-white ${big ? '' : 'cursor-move touch-none select-none'}`}>
        <Video className="size-3.5 text-emerald-400" />
        <span className="min-w-0 flex-1 truncate">{call.clientName ? `Consulta · ${call.clientName}` : 'Consulta por vídeo'}{!big && ' · arraste'}</span>
        {prontuario && <button className="rounded-md px-2 py-1 hover:bg-white/10" onClick={() => { setSize('pequena'); navigate(prontuario) }} title="Abrir prontuário"><NotebookPen className="size-4" /></button>}
        <button className="rounded-md px-2 py-1 hover:bg-white/10" onClick={() => setSize(big ? 'pequena' : 'grande')} title={big ? 'Diminuir e navegar' : 'Ampliar'}>{big ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}</button>
        <button className="rounded-md px-2 py-1 text-red-300 hover:bg-red-500/20" onClick={end} title="Sair da chamada"><PhoneOff className="size-4" /></button>
      </div>
      <iframe title="Consulta por vídeo" src={call.url} allow="camera; microphone; fullscreen; display-capture; autoplay; speaker-selection" className={`w-full flex-1 bg-stone-950 ${dragging ? 'pointer-events-none' : ''}`} />
      {!big && (
        <div onPointerDown={(e) => startDrag(e, 'tamanho')} aria-label="Arraste para mudar o tamanho"
          className="absolute bottom-0 right-0 size-6 cursor-se-resize touch-none bg-[linear-gradient(135deg,transparent_50%,rgba(255,255,255,.6)_50%)]" />
      )}
    </div>
  )
}

/** Abre a chamada (a janela fica flutuando enquanto a pessoa navega). */
export function VideoCallPage() {
  const { id } = useParams()
  const { start, call, setSize } = useCall()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  useEffect(() => { void start(id!).then((e) => { setBusy(false); if (e) setError(e) }) }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  const prontuario = call?.role === 'pro' && call.clientId ? `/pro/clientes/${call.clientId}?prontuario=1&consulta=${call.appointmentId}` : null
  return (
    <div>
      <h1 className="mb-4 flex items-center gap-2 font-display text-2xl font-semibold"><Video className="size-6 text-brand-600" /> Consulta por vídeo</h1>
      {busy ? <div className="flex items-center gap-2 text-stone-500"><Spinner /> Abrindo a sala…</div>
        : error ? <Alert kind="info">{error}</Alert>
          : (
            <div className="card space-y-3">
              <p>A chamada está aberta. Você pode <b>navegar pelo app normalmente</b>: use <Minimize2 className="inline size-4" /> para deixar o vídeo pequeno no canto e <Maximize2 className="inline size-4" /> para ampliar.</p>
              <div className="flex flex-wrap gap-2">
                {prontuario && <Link to={prontuario} onClick={() => setSize('pequena')} className="btn-primary"><NotebookPen className="size-4" /> Abrir prontuário de {call?.clientName}</Link>}
                <button className="btn-outline" onClick={() => setSize('pequena')}><Minimize2 className="size-4" /> Diminuir o vídeo</button>
              </div>
            </div>
          )}
      <p className="mt-3 text-xs text-stone-500">Sala privada desta consulta: só quem participa dela pode entrar. Nada é gravado.</p>
    </div>
  )
}

interface MyAppt { id: string; professional_name: string; starts_at: string; duration_min: number; mode: 'presencial' | 'online'; status: string }

/** Consultas marcadas pelo profissional, vistas pelo paciente. */
export function MyAppointmentsCard() {
  const [rows, setRows] = useState<MyAppt[] | null>(null)
  useEffect(() => { void supabase.rpc('my_consultations').then(({ data }) => setRows((data ?? []) as MyAppt[])) }, [])
  const now = Date.now()
  const next = (rows ?? []).filter((a) => a.status === 'agendada' && new Date(a.starts_at).getTime() + a.duration_min * 60_000 > now - 3600_000)
  if (!next.length) return null
  const fmt = (iso: string) => {
    const d = new Date(iso)
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d)
    const time = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(d)
    return day === todayISO() ? `Hoje, ${time}` : `${new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit' }).format(d)}, ${time}`
  }
  return (
    <section className="card mb-6">
      <h3 className="mb-2 flex items-center gap-2 font-medium"><CalendarDays className="size-4 text-brand-600" /> Suas consultas<Link to="/app/consultas" className="ml-auto text-sm font-normal text-brand-700 underline dark:text-brand-300">ver tudo</Link></h3>
      <ul className="space-y-2">
        {next.map((a) => {
          const open = new Date(a.starts_at).getTime() - 15 * 60_000 <= now
          return (
            <li key={a.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="w-32 tabular-nums text-stone-500">{fmt(a.starts_at)}</span>
              <span className="min-w-0 flex-1 truncate">{a.professional_name}</span>
              {a.mode === 'online'
                ? open ? <Link to={`/app/consulta/${a.id}`} className="btn-primary !px-3 !py-1.5"><Video className="size-4" /> Entrar</Link>
                  : <span className="badge bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300"><Video className="size-3" /> Online</span>
                : <span className="badge bg-stone-100 text-stone-600 dark:bg-stone-800">Presencial</span>}
            </li>
          )
        })}
      </ul>
      <p className="mt-2 text-[11px] text-stone-500">O botão "Entrar" aparece 15 minutos antes da consulta online. Cancelamento pelo app até 24h antes (em "ver tudo"); depois disso a consulta é cobrada. Tolerância de 10 minutos de atraso.</p>
    </section>
  )
}
