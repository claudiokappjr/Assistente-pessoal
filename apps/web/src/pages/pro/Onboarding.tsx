import { ArrowLeft, ArrowRight, CalendarPlus, Check, CheckCircle2, Circle, Copy, KeyRound, Mail, MessageCircle, PartyPopper, RefreshCw, Rocket, ShieldCheck, Smartphone, UserPlus } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { AccessLinkButton } from '../../components/plans'
import { SearchSelect } from '../../components/SearchSelect'
import { Alert, PageHeader, Spinner } from '../../components/ui'
import { formatDateTime, formatPhone, toE164 } from '../../lib/format'
import { callFunction, errorMessage, supabase } from '../../lib/supabase'
import type { Module } from '../../lib/types'

/** Número do assistente no WhatsApp (o cliente manda o código de ativação para ele). */
const BOT = ((import.meta.env.VITE_WHATSAPP_NUMBER as string | undefined) ?? '').replace(/\D/g, '')
const SITE = typeof window !== 'undefined' ? window.location.origin : ''

interface Status {
  link_status: string; name: string | null; email: string | null; signed_in: boolean
  whatsapp: { status: 'nenhum' | 'pendente' | 'verificado'; phone?: string; phone_end?: string }
  granted: string[]; pending: string[]; next_appointment: string | null
}
// O link de criar senha e o código do WhatsApp só existem no momento em que são gerados:
// guardamos neste aparelho para a etapa "Enviar" continuar funcionando se a página for recarregada.
interface Kit { link?: string; code?: string; phone?: string; firstAppt?: string }
const kitKey = (id: string) => `implantacao:${id}`
const loadKit = (id: string): Kit => { try { return JSON.parse(localStorage.getItem(kitKey(id)) ?? '{}') as Kit } catch { return {} } }
const saveKit = (id: string, k: Kit) => { try { localStorage.setItem(kitKey(id), JSON.stringify(k)) } catch { /* sem armazenamento */ } }

const STEPS = ['Antes de começar', 'Dados do cliente', 'O que acompanhar', 'Primeira consulta', 'Enviar ao cliente', 'Acompanhar']

export function ProOnboardingPage() {
  const { clientId } = useParams()
  const navigate = useNavigate()
  const { session, proPlan, refresh } = useAuth()
  const uid = session!.user.id
  const [step, setStep] = useState(clientId ? 5 : 0)
  const [modules, setModules] = useState<Module[]>([])
  const [proName, setProName] = useState('')
  const [form, setForm] = useState({ name: '', email: '', phone: '' })
  const [wanted, setWanted] = useState<string[] | null>(null)
  const chosen = wanted ?? proPlan?.pro_modules ?? []
  const [client, setClient] = useState<string | null>(clientId ?? null)
  const [kit, setKit] = useState<Kit>(clientId ? loadKit(clientId) : {})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  useEffect(() => {
    void supabase.from('modules').select('*').eq('is_active', true).order('sort_order').then(({ data }) => setModules((data ?? []) as Module[]))
    void supabase.from('professional_profiles').select('public_name').eq('user_id', uid).maybeSingle().then(({ data }) => setProName(data?.public_name ?? ''))
  }, [uid])
  useEffect(() => { if (clientId) { setClient(clientId); setKit(loadKit(clientId)); setStep(5) } }, [clientId])
  const updateKit = (patch: Kit) => setKit((k) => { const n = { ...k, ...patch }; if (client) saveKit(client, n); return n })
  const go = (n: number) => { setError(''); setInfo(''); setStep(n); window.scrollTo({ top: 0, behavior: 'smooth' }) }

  const noPlan = proPlan?.status !== 'active'
  const noSeats = !!proPlan && proPlan.seats_used >= proPlan.seats
  const modName = (k: string) => modules.find((m) => m.key === k)?.name ?? k

  // Etapa 2 -> cria a conta, o pedido de acesso e o código do WhatsApp.
  async function createAccess() {
    setBusy(true); setError(''); setInfo('')
    const { data, error } = await callFunction<{ user_id: string; action_link?: string; existed?: boolean; requested?: number }>('manage-users', {
      mode: 'professional', email: form.email.trim(), full_name: form.name.trim(), modules: chosen,
    })
    if (error || !data) { setBusy(false); return setError(error ?? 'Não consegui criar o acesso.') }
    const id = data.user_id
    let code: string | undefined
    const phone = form.phone.trim() ? toE164(form.phone) : ''
    if (phone) {
      const { data: c, error: e2 } = await supabase.rpc('pro_onboard_whatsapp', { _client: id, _phone: phone })
      if (e2) setInfo(`Conta criada, mas o WhatsApp não foi cadastrado: ${errorMessage(e2)}. Você pode cadastrar na etapa "Acompanhar".`)
      else code = String(c)
    }
    const k: Kit = { link: data.action_link, code: code === 'verificado' ? undefined : code, phone }
    saveKit(id, k); setKit(k); setClient(id)
    if (data.existed) setInfo('Essa pessoa já tinha conta no app: ela não precisa criar senha. O pedido de acesso aparece para ela em "Meus profissionais".')
    setBusy(false); void refresh()
    go(3)
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Implantar cliente" subtitle="Passo a passo para deixar um cliente novo usando o app, do cadastro até o primeiro registro." />
      {client && step === 5 ? null : <Progress step={step} />}
      {noPlan && step < 4 ? <Alert kind="info">Seu plano profissional ainda não está ativo. Assim que for liberado, você poderá implantar clientes.</Alert> : (
        <div className="card space-y-4">
          {step === 0 && (
            <>
              <StepTitle icon={Rocket} title="Como funciona">Em uns 5 minutos você deixa tudo pronto. O sistema guia cada passo e no fim monta uma mensagem para você mandar ao cliente pelo WhatsApp.</StepTitle>
              <ol className="space-y-2 text-sm">
                {['Você preenche nome, e-mail e WhatsApp do cliente.', 'Escolhe o que quer acompanhar (ele autoriza depois).', 'Se quiser, já marca a primeira consulta.', 'O sistema monta a mensagem com o link de acesso e a ativação do WhatsApp.', 'Você acompanha aqui até tudo ficar verde.'].map((t, i) => (
                  <li key={i} className="flex gap-3"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-100 text-xs font-semibold text-brand-800 dark:bg-brand-900 dark:text-brand-200">{i + 1}</span>{t}</li>
                ))}
              </ol>
              <div className="rounded-xl bg-stone-50 p-3 text-sm dark:bg-stone-800/50">
                <div className="mb-1 font-medium">Tenha em mãos:</div>
                <ul className="list-inside list-disc text-stone-600 dark:text-stone-400"><li>nome completo do cliente</li><li>e-mail dele (é o login)</li><li>número de WhatsApp dele</li></ul>
              </div>
              {proPlan && <p className="text-xs text-stone-500">Vagas: {proPlan.seats_used} de {proPlan.seats} em uso.</p>}
              {noSeats ? <Alert>Todas as vagas do seu plano estão em uso. Encerre um vínculo ou aumente o plano para implantar mais clientes.</Alert>
                : <Nav next={() => go(1)} nextLabel="Começar" />}
            </>
          )}

          {step === 1 && (
            <>
              <StepTitle icon={UserPlus} title="Quem é o cliente?">Esses dados criam a conta dele. O e-mail é o login; o WhatsApp é por onde ele vai mandar registros para o assistente.</StepTitle>
              <Field label="Nome completo"><input className="input" autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Maria da Silva" /></Field>
              <Field label="E-mail" hint="Confira com o cliente: é com ele que ele vai entrar no app."><input type="email" className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="maria@email.com" /></Field>
              <Field label="WhatsApp do cliente" hint="Com DDD. Pode deixar em branco e cadastrar depois.">
                <input className="input" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="(42) 99999-0000" />
              </Field>
              {error && <Alert>{error}</Alert>}
              <Nav back={() => go(0)} next={() => {
                if (form.name.trim().length < 3) return setError('Escreva o nome completo.')
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return setError('Confira o e-mail.')
                if (form.phone.trim() && !/^\+[1-9]\d{9,14}$/.test(toE164(form.phone))) return setError('Confira o WhatsApp (com DDD).')
                go(2)
              }} />
            </>
          )}

          {step === 2 && (
            <>
              <StepTitle icon={ShieldCheck} title="O que você vai acompanhar?">O cliente usa todos os módulos. Aqui você escolhe quais <b>você</b> quer ver; ele recebe um pedido e autoriza no app (LGPD).</StepTitle>
              <div className="grid gap-2 sm:grid-cols-2">
                {(proPlan?.pro_modules ?? []).map((k) => {
                  const on = chosen.includes(k)
                  const m = modules.find((x) => x.key === k)
                  return (
                    <button type="button" key={k} onClick={() => setWanted(on ? chosen.filter((x) => x !== k) : [...chosen, k])}
                      className={`rounded-xl border p-3 text-left text-sm transition ${on ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/30' : 'border-stone-200 dark:border-stone-700'}`}>
                      <div className="flex items-center gap-2 font-medium">{on ? <CheckCircle2 className="size-4 text-brand-700" /> : <Circle className="size-4 text-stone-400" />}{m?.name ?? k}</div>
                      {m?.description && <div className="mt-0.5 text-xs text-stone-500">{m.description}</div>}
                    </button>
                  )
                })}
              </div>
              {!proPlan?.pro_modules.length && <p className="text-sm text-stone-500">Seu plano não tem módulos para acompanhar; o cliente usa o app por conta própria.</p>}
              <div className="rounded-xl bg-stone-50 p-3 text-sm dark:bg-stone-800/50">
                <b>Resumo:</b> {form.name} · {form.email}{form.phone ? ` · ${formatPhone(toE164(form.phone))}` : ''}
              </div>
              {error && <Alert>{error}</Alert>}
              <Nav back={() => go(1)} next={() => void createAccess()} nextLabel={busy ? 'Criando acesso…' : 'Criar acesso do cliente'} busy={busy} />
            </>
          )}

          {step === 3 && client && (
            <FirstAppointment client={client} name={form.name} info={info} onDone={(when) => { updateKit({ firstAppt: when }); go(4) }} onSkip={() => go(4)} />
          )}

          {step === 4 && client && (
            <SendKit kit={kit} name={form.name || 'cliente'} email={form.email} proName={proName} modules={chosen.map(modName)} onNext={() => navigate(`/pro/implantar/${client}`)} />
          )}

          {step === 5 && client && <Tracker client={client} kit={kit} updateKit={updateKit} proName={proName} modName={modName} />}
        </div>
      )}
    </div>
  )
}

function Progress({ step }: { step: number }) {
  return (
    <div className="mb-4">
      <div className="flex gap-1">{STEPS.map((_, i) => <div key={i} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-brand-600' : 'bg-stone-200 dark:bg-stone-800'}`} />)}</div>
      <div className="mt-1.5 text-xs text-stone-500">Passo {step + 1} de {STEPS.length}: <b>{STEPS[step]}</b></div>
    </div>
  )
}
function StepTitle({ icon: Icon, title, children }: { icon: typeof Rocket; title: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <div className="grid size-10 shrink-0 place-items-center rounded-2xl bg-brand-100 text-brand-800 dark:bg-brand-900 dark:text-brand-200"><Icon className="size-5" /></div>
      <div><h2 className="font-display text-xl font-semibold">{title}</h2><p className="text-sm text-stone-600 dark:text-stone-400">{children}</p></div>
    </div>
  )
}
function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="block"><span className="label">{label}</span>{children}{hint && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}</label>
}
function Nav({ back, next, nextLabel = 'Continuar', busy = false }: { back?: () => void; next: () => void; nextLabel?: string; busy?: boolean }) {
  return (
    <div className="flex items-center gap-2 pt-2">
      {back && <button type="button" className="btn-ghost" onClick={back}><ArrowLeft className="size-4" /> Voltar</button>}
      <button type="button" className="btn-primary ml-auto" disabled={busy} onClick={next}>{busy ? <Spinner /> : null}{nextLabel}{!busy && <ArrowRight className="size-4" />}</button>
    </div>
  )
}

function FirstAppointment({ client, name, info, onDone, onSkip }: { client: string; name: string; info: string; onDone: (when: string) => void; onSkip: () => void }) {
  const [f, setF] = useState({ date: '', time: '09:00', duration: '50', mode: 'online', price: '', billing: 'avulso' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    if (!f.date) return setError('Escolha a data.')
    setBusy(true); setError('')
    const starts = new Date(`${f.date}T${f.time}:00-03:00`).toISOString()
    const price = f.price ? Math.round(Number(f.price.replace(/\./g, '').replace(',', '.')) * 100) : null
    const { error } = await supabase.from('pro_appointments').insert({
      client_id: client, client_name: name || 'Cliente', starts_at: starts, duration_min: Number(f.duration) || 50, mode: f.mode,
      price_cents: Number.isFinite(price) ? price : null, billing_mode: f.billing,
    })
    setBusy(false)
    if (error) return setError(errorMessage(error))
    onDone(starts)
  }
  return (
    <>
      <StepTitle icon={CalendarPlus} title="Primeira consulta (opcional)">Se já combinou, marque aqui: ela entra na sua agenda e na mensagem para o cliente. Online = vídeo dentro do app.</StepTitle>
      {info && <Alert kind="info">{info}</Alert>}
      <Alert kind="success">Acesso criado! Agora falta pouco.</Alert>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Data"><input type="date" className="input" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Horário"><input type="time" className="input" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></Field>
        <Field label="Duração (min)"><input type="number" className="input" value={f.duration} onChange={(e) => setF({ ...f, duration: e.target.value })} /></Field>
        <Field label="Como"><SearchSelect clearable={false} value={f.mode} onChange={(v) => setF({ ...f, mode: v || 'online' })} options={[{ value: 'online', label: 'Online (vídeo no app)' }, { value: 'presencial', label: 'Presencial' }]} /></Field>
        <Field label="Valor (R$, opcional)"><input inputMode="decimal" className="input" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} placeholder="250,00" /></Field>
        <Field label="Cobrança"><SearchSelect clearable={false} value={f.billing} onChange={(v) => setF({ ...f, billing: v || 'avulso' })} options={[{ value: 'avulso', label: 'Paga por consulta (Pix/boleto)' }, { value: 'credito', label: 'Usa crédito comprado antes' }]} /></Field>
      </div>
      {error && <Alert>{error}</Alert>}
      <div className="flex items-center gap-2 pt-2">
        <button type="button" className="btn-ghost" onClick={onSkip}>Pular esta etapa</button>
        <button type="button" className="btn-primary ml-auto" disabled={busy} onClick={() => void save()}>{busy && <Spinner />} Marcar e continuar <ArrowRight className="size-4" /></button>
      </div>
    </>
  )
}

/** Monta a mensagem para o cliente com tudo que ele precisa fazer. */
function buildMessage({ kit, name, proName, modules }: { kit: Kit; name: string; proName: string; modules: string[] }) {
  const first = name.split(' ')[0]
  const lines = [`Olá, ${first}! ${proName ? `Aqui é ${proName}. ` : ''}Preparei seu acesso ao *Assistente Pessoal*, o app que vamos usar no seu acompanhamento. São 3 passos rápidos:`]
  let n = 1
  if (kit.link) lines.push(`\n*${n++}. Crie sua senha* (toque no link):\n${kit.link}`)
  else lines.push(`\n*${n++}. Entre no app* com seu e-mail:\n${SITE}/entrar`)
  if (kit.code && BOT) lines.push(`\n*${n++}. Ative seu WhatsApp* — toque no link abaixo e envie a mensagem que aparecer (não mude nada):\nhttps://wa.me/${BOT}?text=${encodeURIComponent(`Código ${kit.code}`)}`)
  if (modules.length) lines.push(`\n*${n++}. Autorize o acompanhamento*: no app, abra *Meus profissionais* e aceite o pedido (${modules.join(', ')}).`)
  if (kit.firstAppt) lines.push(`\n📅 Nossa primeira consulta: *${formatDateTime(kit.firstAppt)}*. Você vê os detalhes em *Minhas consultas*.`)
  if (BOT) lines.push(`\nDepois é só mandar no WhatsApp ${formatPhone(`+${BOT}`)} o que quiser registrar (refeições, treinos, sono, gastos…) que o assistente organiza.`)
  lines.push('\nQualquer dúvida, me chame!')
  return lines.join('\n')
}

function SendKit({ kit, name, email, proName, modules, onNext }: { kit: Kit; name: string; email: string; proName: string; modules: string[]; onNext: () => void }) {
  const [copied, setCopied] = useState(false)
  const text = buildMessage({ kit, name, proName, modules })
  const phone = (kit.phone ?? '').replace(/\D/g, '')
  return (
    <>
      <StepTitle icon={MessageCircle} title="Envie para o cliente">A mensagem abaixo já tem tudo: link para criar a senha, ativação do WhatsApp e o que autorizar. Envie do seu celular.</StepTitle>
      <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-xl border border-stone-200 bg-stone-50 p-3 font-sans text-sm dark:border-stone-700 dark:bg-stone-800/50">{text}</pre>
      <div className="grid gap-2 sm:grid-cols-3">
        <a className="btn-primary justify-center" href={`https://wa.me/${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"><MessageCircle className="size-4" /> {phone ? 'Enviar no WhatsApp dele' : 'Enviar pelo WhatsApp'}</a>
        <button type="button" className="btn-outline justify-center" onClick={() => { void navigator.clipboard.writeText(text); setCopied(true) }}>{copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? 'Copiada' : 'Copiar mensagem'}</button>
        {email && <a className="btn-outline justify-center" href={`mailto:${email}?subject=${encodeURIComponent('Seu acesso ao Assistente Pessoal')}&body=${encodeURIComponent(text.replace(/\*/g, ''))}`}><Mail className="size-4" /> Enviar por e-mail</a>}
      </div>
      <p className="text-xs text-stone-500">O link de senha vale uma vez. O código do WhatsApp vale 7 dias. Se expirarem, você gera novos na próxima etapa.</p>
      <Nav next={onNext} nextLabel="Já enviei — acompanhar" />
    </>
  )
}

function Tracker({ client, kit, updateKit, proName, modName }: { client: string; kit: Kit; updateKit: (k: Kit) => void; proName: string; modName: (k: string) => string }) {
  const [s, setS] = useState<Status | null>(null)
  const [error, setError] = useState('')
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [showMsg, setShowMsg] = useState(false)
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('pro_client_onboarding', { _client: client })
    if (error) return setError(errorMessage(error))
    setS(data as Status)
  }, [client])
  useEffect(() => { void load(); const t = setInterval(() => void load(), 10000); return () => clearInterval(t) }, [load])

  async function newCode(p?: string) {
    const ph = p ? toE164(p) : (s?.whatsapp.phone ?? kit.phone)
    if (!ph) return
    setBusy(true); setError('')
    const { data, error } = await supabase.rpc('pro_onboard_whatsapp', { _client: client, _phone: ph })
    setBusy(false)
    if (error) return setError(errorMessage(error))
    updateKit({ code: String(data) === 'verificado' ? undefined : String(data), phone: ph }); setPhone(''); setShowMsg(true); void load()
  }

  if (!s) return error ? <Alert>{error}</Alert> : <Spinner className="size-6" />
  const items: { done: boolean; title: string; detail: ReactNode; action?: ReactNode }[] = [
    { done: true, title: 'Conta criada', detail: `${s.name ?? 'Cliente'} · ${s.email ?? ''}` },
    {
      done: s.signed_in, title: 'Cliente criou a senha e entrou no app',
      detail: s.signed_in ? 'Pronto.' : 'Ainda não entrou. Se o link expirou ou se perdeu, gere outro e reenvie.',
      action: !s.signed_in && <AccessLinkButton userId={client} name={s.name ?? 'cliente'} />,
    },
    {
      done: s.whatsapp.status === 'verificado', title: 'WhatsApp ativado',
      detail: s.whatsapp.status === 'verificado' ? `Número final ${s.whatsapp.phone_end}. Ele já pode mandar registros.`
        : s.whatsapp.status === 'pendente' ? `Esperando o cliente enviar o código do número final ${s.whatsapp.phone_end}.`
          : 'Nenhum número cadastrado ainda.',
      action: s.whatsapp.status === 'pendente' ? <button className="btn-outline !px-2.5 !py-1.5 text-xs" disabled={busy} onClick={() => void newCode()}><RefreshCw className="size-3.5" /> Gerar novo código</button>
        : s.whatsapp.status === 'nenhum' ? (
          <div className="flex gap-1"><input className="input !py-1.5 text-sm" inputMode="tel" placeholder="(42) 99999-0000" value={phone} onChange={(e) => setPhone(e.target.value)} /><button className="btn-primary !px-2.5 !py-1.5 text-xs" disabled={busy || !phone} onClick={() => void newCode(phone)}><Smartphone className="size-3.5" /> Cadastrar</button></div>
        ) : undefined,
    },
    {
      done: s.pending.length === 0, title: 'Cliente autorizou o acompanhamento',
      detail: <>{s.granted.length ? <>Liberado: <b>{s.granted.map(modName).join(', ')}</b>. </> : null}{s.pending.length ? <>Aguardando: {s.pending.map(modName).join(', ')} (ele aceita em "Meus profissionais").</> : s.granted.length ? null : 'Nenhum pedido em aberto.'}</>,
    },
    {
      done: !!s.next_appointment, title: 'Próxima consulta marcada',
      detail: s.next_appointment ? formatDateTime(s.next_appointment) : 'Nenhuma consulta futura.',
      action: !s.next_appointment && <RouterLink to="/pro/agenda" className="btn-outline !px-2.5 !py-1.5 text-xs"><CalendarPlus className="size-3.5" /> Marcar na agenda</RouterLink>,
    },
  ]
  const done = items.filter((i) => i.done).length
  const all = done === items.length

  return (
    <>
      <StepTitle icon={all ? PartyPopper : KeyRound} title={all ? 'Cliente implantado!' : `Acompanhando ${s.name?.split(' ')[0] ?? 'o cliente'}`}>
        {all ? 'Tudo pronto: ele entra no app, manda registros pelo WhatsApp e você acompanha o que ele liberou.' : `${done} de ${items.length} etapas concluídas. Esta tela atualiza sozinha.`}
      </StepTitle>
      <div className="h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800"><div className="h-full bg-brand-600 transition-all" style={{ width: `${(done / items.length) * 100}%` }} /></div>
      <ul className="space-y-2">
        {items.map((i) => (
          <li key={i.title} className={`flex flex-wrap items-start gap-3 rounded-xl border p-3 ${i.done ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/20' : 'border-stone-200 dark:border-stone-700'}`}>
            {i.done ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" /> : <Circle className="mt-0.5 size-5 shrink-0 text-stone-400" />}
            <div className="min-w-0 flex-1"><div className="font-medium">{i.title}</div><div className="text-sm text-stone-600 dark:text-stone-400">{i.detail}</div></div>
            {i.action && <div className="basis-full pl-8 sm:basis-auto sm:pl-0">{i.action}</div>}
          </li>
        ))}
      </ul>
      {error && <Alert>{error}</Alert>}
      {!all && (kit.link || kit.code) && (
        <div>
          <button className="text-sm text-brand-700 underline dark:text-brand-300" onClick={() => setShowMsg(!showMsg)}>{showMsg ? 'Esconder' : 'Ver de novo'} a mensagem para o cliente</button>
          {showMsg && <div className="mt-2"><SendKit kit={kit} name={s.name ?? ''} email={s.email ?? ''} proName={proName} modules={s.pending.map(modName)} onNext={() => setShowMsg(false)} /></div>}
        </div>
      )}
      <div className="flex flex-wrap gap-2 pt-2">
        <RouterLink to={`/pro/clientes/${client}`} className="btn-outline">Abrir ficha do cliente</RouterLink>
        <RouterLink to="/pro/implantar" className="btn-ghost" onClick={() => window.scrollTo({ top: 0 })}>Implantar outro cliente</RouterLink>
      </div>
    </>
  )
}
