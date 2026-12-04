import { ArrowRight, Bell, Check, Inbox, MessageCircle, ShieldCheck, Sparkles, Users } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { MODULE_ICONS } from '../../components/AppLayout'
import { PageHeader } from '../../components/ui'
import { MyAppointmentsCard } from '../VideoCall'
import { greeting } from '../../lib/format'
import { supabase } from '../../lib/supabase'
import { todayISO } from '../../modules/config'

const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
const hm = (m: number) => `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, '0')}`

/** Uma linha de situação por módulo, para o card do Início (só contagens; nada pesado). */
async function moduleStatus(uid: string, keys: Set<string>): Promise<Record<string, string>> {
  const today = todayISO(), month = `${today.slice(0, 7)}-01`, week = addDays(today, -6)
  const out: Record<string, string> = {}
  const jobs: Promise<void>[] = []
  const cnt = (t: string) => supabase.from(t).select('id', { count: 'exact', head: true }).eq('owner_id', uid)
  if (keys.has('agenda')) jobs.push((async () => {
    const start = new Date(`${today}T00:00:00-03:00`).toISOString(), end = new Date(`${addDays(today, 1)}T00:00:00-03:00`).toISOString()
    const { count } = await cnt('agenda_events').eq('done', false).gte('starts_at', start).lt('starts_at', end)
    out.agenda = count ? `${count} para hoje` : 'Nada para hoje'
  })())
  if (keys.has('financas')) jobs.push((async () => {
    const { data } = await supabase.from('finance_transactions').select('kind, amount_cents').eq('owner_id', uid).eq('status', 'realizado').is('transfer_tx_id', null).gte('occurred_on', month).lte('occurred_on', today).limit(5000)
    if (!data?.length) { out.financas = 'Nada lançado no mês'; return }
    const bal = data.reduce((a, t) => a + (t.kind === 'receita' ? 1 : -1) * Number(t.amount_cents), 0)
    out.financas = `Mês: ${bal >= 0 ? '+' : '−'}${brl(Math.abs(bal))}`
  })())
  if (keys.has('nutricao')) jobs.push((async () => {
    const [f, l] = await Promise.all([cnt('food_logs').eq('logged_on', today).neq('kind', 'agua'), cnt('shopping_items').eq('done', false)])
    out.nutricao = [`${f.count ?? 0} refeiç${f.count === 1 ? 'ão' : 'ões'} hoje`, l.count ? `${l.count} na lista` : null].filter(Boolean).join(' · ')
  })())
  if (keys.has('exercicios')) jobs.push((async () => {
    const { count } = await cnt('exercise_logs').gte('performed_on', week)
    out.exercicios = count ? `${count} treino${count === 1 ? '' : 's'} em 7 dias` : 'Nenhum treino em 7 dias'
  })())
  if (keys.has('saude')) jobs.push((async () => {
    const { data } = await supabase.from('sleep_logs').select('night_of, bed_time, try_sleep_time, latency_min, waso_min, wake_time').eq('owner_id', uid).order('night_of', { ascending: false }).limit(1).maybeSingle()
    if (!data) { out.saude = 'Registre seu sono'; return }
    const m = (t: string | null) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null)
    const start = m(data.try_sleep_time) ?? m(data.bed_time)!
    const dur = ((m(data.wake_time)! - start + 1440) % 1440) - (data.latency_min ?? 0) - (data.waso_min ?? 0)
    out.saude = `${data.night_of === addDays(today, -1) ? 'Última noite' : `Noite de ${data.night_of.slice(8, 10)}/${data.night_of.slice(5, 7)}`}: ${hm(Math.max(0, dur))} de sono`
  })())
  if (keys.has('ciclo')) jobs.push((async () => {
    const { data } = await supabase.from('cycle_entries').select('started_on').eq('owner_id', uid).eq('kind', 'menstruacao').order('started_on', { ascending: false }).limit(1).maybeSingle()
    if (!data) { out.ciclo = 'Registre o início do ciclo'; return }
    const d = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${data.started_on}T12:00:00Z`)) / 86400000) + 1
    out.ciclo = `Dia ${d} do ciclo`
  })())
  if (keys.has('estudos')) jobs.push((async () => {
    const { data } = await supabase.from('study_sessions').select('minutes').eq('owner_id', uid).eq('planned_on', today).eq('done', false)
    out.estudos = data?.length ? `${hm(data.reduce((a, x) => a + x.minutes, 0))} para estudar hoje` : 'Nada para hoje'
  })())
  if (keys.has('memorias')) jobs.push((async () => {
    const [a, b] = await Promise.all([cnt('memory_entries').gte('occurred_on', month), cnt('media_entries').gte('created_at', month)])
    const n = (a.count ?? 0) + (b.count ?? 0)
    out.memorias = n ? `${n} registro${n === 1 ? '' : 's'} no mês` : 'Nada no mês ainda'
  })())
  if (keys.has('psicanalise')) jobs.push((async () => {
    const { count } = await cnt('psy_entries').gte('occurred_on', month)
    out.psicanalise = count ? `${count} registro${count === 1 ? '' : 's'} no mês` : 'Nada no mês ainda'
  })())
  if (keys.has('mistico')) out.mistico = 'Sua frase do dia'
  await Promise.all(jobs.map((j) => j.catch(() => undefined)))
  return out
}

interface Reminder { id: string; kind: string; title: string; starts_at: string; done: boolean }
/** Lembretes e compromissos em aberto (atrasados, hoje e próximos 7 dias), com check direto. */
function RemindersCard({ uid }: { uid: string }) {
  const [items, setItems] = useState<Reminder[] | null>(null)
  const load = useCallback(async () => {
    const until = new Date(`${addDays(todayISO(), 8)}T00:00:00-03:00`).toISOString()
    const from = new Date(Date.now() - 14 * 86400000).toISOString()
    const { data } = await supabase.from('agenda_events').select('id, kind, title, starts_at, done').eq('owner_id', uid)
      .eq('done', false).gte('starts_at', from).lt('starts_at', until).order('starts_at').limit(30)
    setItems((data ?? []) as Reminder[])
  }, [uid])
  useEffect(() => { void load() }, [load])
  if (!items) return null
  const today = todayISO()
  const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso))
  const label = (iso: string) => {
    const d = day(iso), t = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
    if (d < today) return { text: `Atrasado · ${d.slice(8, 10)}/${d.slice(5, 7)}`, late: true }
    if (d === today) return { text: `Hoje · ${t}`, late: false }
    if (d === addDays(today, 1)) return { text: `Amanhã · ${t}`, late: false }
    return { text: new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit' }).format(new Date(iso)), late: false }
  }
  async function check(r: Reminder) {
    setItems((xs) => (xs ?? []).filter((x) => x.id !== r.id))
    const { error } = await supabase.from('agenda_events').update({ done: true }).eq('id', r.id)
    if (error) void load()
  }
  const shown = items.slice(0, 6)
  return (
    <div className="card mb-3 !p-4">
      <div className="mb-2 flex items-center justify-between">
        <Link to="/app/agenda" className="flex items-center gap-2 font-semibold"><Bell className="size-4 text-brand-600" /> Lembretes e compromissos</Link>
        <Link to="/app/agenda" className="text-xs font-semibold text-brand-700 dark:text-brand-300">Ver agenda →</Link>
      </div>
      {shown.length === 0 ? <p className="text-sm text-stone-500">Nada pendente nos próximos dias. 🎉</p> : (
        <ul className="divide-y divide-stone-100 dark:divide-stone-800">
          {shown.map((r) => {
            const l = label(r.starts_at)
            return (
              <li key={r.id} className="flex items-center gap-3 py-2">
                <button onClick={() => void check(r)} aria-label={`Marcar "${r.title}" como feito`} className="flex size-7 shrink-0 items-center justify-center rounded-full border-2 border-brand-400 text-transparent transition hover:bg-emerald-500 hover:text-white active:bg-emerald-500 active:text-white"><Check className="size-4" /></button>
                <Link to="/app/agenda" className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{r.title}</div>
                  <div className={`text-xs ${l.late ? 'font-semibold text-rose-600' : 'text-stone-500'}`}>{l.text}{r.kind === 'compromisso' ? ' · compromisso' : ''}</div>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      {items.length > shown.length && <Link to="/app/agenda" className="mt-1 block text-xs text-stone-500">+ {items.length - shown.length} na agenda</Link>}
    </div>
  )
}


export function DashboardPage() {
  const { profile, modules, session } = useAuth()
  const [pendingInvites, setPendingInvites] = useState(0)
  const [hasWhatsapp, setHasWhatsapp] = useState<boolean | null>(null)
  const [pendingDrafts, setPendingDrafts] = useState(0)
  const [status, setStatus] = useState<Record<string, string>>({})
  const modKeys = modules.map((m) => m.key).join(',')
  useEffect(() => { void moduleStatus(session!.user.id, new Set(modKeys.split(','))).then(setStatus) }, [session, modKeys])

  useEffect(() => {
    const uid = session!.user.id
    supabase.from('professional_client_links').select('id', { count: 'exact', head: true })
      .eq('client_id', uid).eq('status', 'invited')
      .then(({ count }) => setPendingInvites(count ?? 0))
    supabase.from('whatsapp_identities').select('id', { count: 'exact', head: true })
      .eq('user_id', uid)
      .then(({ count }) => setHasWhatsapp((count ?? 0) > 0))
    supabase.from('assistant_drafts').select('id', { count: 'exact', head: true })
      .eq('status', 'pending')
      .then(({ count }) => setPendingDrafts(count ?? 0))
  }, [session])

  return (
    <div>
      <PageHeader title={`${greeting()}, ${profile?.display_name ?? ''}`} subtitle="Tudo o que você registra, organizado por área." />
      <MyAppointmentsCard />
      {modules.some((m) => m.key === 'agenda') && <RemindersCard uid={session!.user.id} />}

      <Link to="/app/assistente" className="card mb-3 flex items-center gap-3 !border-brand-700 !bg-brand-700 text-white dark:!bg-brand-800">
        <Sparkles className="size-5" />
        <span className="flex-1 text-sm">Registre algo em uma frase — gasto, treino, compromisso, ideia…</span>
        <ArrowRight className="size-4" />
      </Link>
      <div className="space-y-3">
        {pendingInvites > 0 && (
          <Link to="/app/profissionais" className="card flex items-center gap-3 !border-brand-300 !bg-brand-50 dark:!border-brand-800 dark:!bg-brand-900/30">
            <Users className="size-5 text-brand-700 dark:text-brand-300" />
            <span className="flex-1 text-sm"><strong>{pendingInvites}</strong> convite{pendingInvites > 1 && 's'} de profissional aguardando sua resposta.</span>
            <ArrowRight className="size-4" />
          </Link>
        )}
        {hasWhatsapp === false && (
          <Link to="/app/configuracoes" className="card flex items-center gap-3">
            <MessageCircle className="size-5 text-brand-600" />
            <span className="flex-1 text-sm">Cadastre seu número de WhatsApp para registrar tudo por mensagem quando o canal for ativado.</span>
            <ArrowRight className="size-4" />
          </Link>
        )}
      </div>

      <h2 className="mb-3 mt-8 text-sm font-medium uppercase tracking-wide text-stone-500">Seus módulos</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Link to="/app/caixa-de-entrada" className="card group !p-4 transition hover:border-brand-300">
          <Inbox className="size-5 text-brand-600 dark:text-brand-400" />
          <div className="mt-3 font-medium">Caixa de entrada</div>
          <div className="mt-0.5 text-xs text-stone-500">{pendingDrafts ? `${pendingDrafts} para confirmar` : 'Tudo em dia'}</div>
        </Link>
        {modules.map((m) => {
          const Icon = MODULE_ICONS[m.key] ?? Inbox
          return (
            <Link key={m.key} to={`/app/${m.key}`} className="card group !p-4 transition hover:border-brand-300">
              <div className="flex items-start justify-between">
                <Icon className="size-5 text-brand-600 dark:text-brand-400" />
                {m.is_sensitive && <ShieldCheck className="size-4 text-stone-400" aria-label="Dado sensível" />}
              </div>
              <div className="mt-3 font-medium">{m.name}</div>
              {status[m.key]
                ? <div className="mt-0.5 text-xs font-semibold text-brand-700 dark:text-brand-300">{status[m.key]}</div>
                : <div className="mt-0.5 line-clamp-2 text-xs text-stone-500">{m.description}</div>}
            </Link>
          )
        })}
      </div>
    </div>
  )
}

