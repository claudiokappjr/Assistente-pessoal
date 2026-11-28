import { ArrowLeft, CalendarDays, Video } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Alert, Spinner } from '../components/ui'
import { supabase } from '../lib/supabase'
import { todayISO } from '../modules/config'

/** Chamada de vídeo da consulta, dentro do app (sala privada do Daily). */
export function VideoCallPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    void (async () => {
      // Sessão aberta há muito tempo (ex.: tablet) pode estar com o acesso vencido: renova e tenta de novo.
      const call = async () => {
        const { data: s } = await supabase.auth.getSession()
        return supabase.functions.invoke('video-room', { body: { appointment_id: id }, headers: s.session ? { Authorization: `Bearer ${s.session.access_token}` } : undefined })
      }
      let { data, error } = await call()
      if (error && (error as { context?: Response }).context?.status === 401) {
        await supabase.auth.refreshSession()
        ;({ data, error } = await call())
      }
      if (error) {
        let d = 'Não consegui abrir a chamada agora.'
        if ((error as { context?: Response }).context?.status === 401) return setError('Sua sessão expirou. Saia e entre de novo no app para abrir a chamada.')
        try {
          const b = await (error as { context?: Response }).context?.json()
          d = b?.error ?? d
          if (b?.opens_at) d += ` Ela abre às ${new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date(b.opens_at))}.`
        } catch { /* sem corpo */ }
        return setError(d)
      }
      setUrl(data.url)
    })()
  }, [id])
  return (
    <div className="flex h-[calc(100dvh-8rem)] flex-col">
      <div className="mb-3 flex items-center gap-2">
        <button className="btn-ghost !p-2" onClick={() => navigate(-1)} aria-label="Voltar"><ArrowLeft className="size-5" /></button>
        <h1 className="flex items-center gap-2 font-display text-xl font-semibold"><Video className="size-5 text-brand-600" /> Consulta por vídeo</h1>
      </div>
      {error ? <Alert kind="info">{error}</Alert> : !url ? <div className="flex flex-1 items-center justify-center gap-2 text-stone-500"><Spinner /> Abrindo a sala…</div> : (
        <iframe title="Consulta por vídeo" src={url} allow="camera; microphone; fullscreen; display-capture; autoplay; speaker-selection"
          className="w-full flex-1 rounded-2xl border border-stone-200 bg-stone-950 dark:border-stone-800" />
      )}
      <p className="mt-2 text-xs text-stone-500">Sala privada desta consulta: só você e {url ? 'a outra pessoa da consulta' : 'quem participa'} podem entrar. Nada é gravado.</p>
    </div>
  )
}

interface MyAppt { id: string; professional_name: string; starts_at: string; duration_min: number; mode: 'presencial' | 'online'; status: string }

/** Consultas marcadas pelo profissional, vistas pelo paciente. */
export function MyAppointmentsCard() {
  const [rows, setRows] = useState<MyAppt[] | null>(null)
  useEffect(() => { void supabase.rpc('my_appointments').then(({ data }) => setRows((data ?? []) as MyAppt[])) }, [])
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
      <h3 className="mb-2 flex items-center gap-2 font-medium"><CalendarDays className="size-4 text-brand-600" /> Suas consultas</h3>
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
      <p className="mt-2 text-[11px] text-stone-500">O botão "Entrar" aparece 15 minutos antes da consulta online.</p>
    </section>
  )
}
