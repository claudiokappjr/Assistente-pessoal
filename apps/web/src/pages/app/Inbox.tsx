import { AlertTriangle, Camera, Check, CircleHelp, ExternalLink, Inbox, Mic, Pencil, RotateCw, Send, Sparkles, Square, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { MODULES, type Row } from '../../modules/config'
import { RecordForm } from '../../modules/ModulePage'
import { MODULE_ICONS } from '../../components/AppLayout'
import { Alert, EmptyState, PageHeader, Spinner } from '../../components/ui'
import { formatDateTime } from '../../lib/format'
import { notifyDraftsChanged } from '../../lib/pending'
import { enqueue } from '../../lib/offline'
import { errorMessage, supabase } from '../../lib/supabase'

export interface Draft {
  id: string
  message_id: string
  module_key: string | null
  kind: string
  title: string
  data: Record<string, unknown>
  confidence: number | null
  ambiguity: string | null
  status: 'pending' | 'confirmed' | 'rejected'
  decided_at: string | null
  created_at: string
}
interface Message {
  id: string
  content_text: string | null
  status: 'received' | 'processing' | 'processed' | 'failed' | 'ignored'
  intent: string | null
  reply_text: string | null
  error: string | null
  created_at: string
  channel?: string | null
  content_type?: string | null
  assistant_drafts: Draft[]
}

const KIND_LABEL: Record<string, string> = {
  despesa: 'Despesa', receita: 'Receita', conta_a_pagar: 'Conta a pagar', conta_a_receber: 'Conta a receber',
  compromisso: 'Compromisso', lembrete: 'Lembrete', sintoma: 'Sintoma', medicamento: 'Medicamento', consulta: 'Consulta', exame: 'Exame',
  sonho: 'Sonho', insight: 'Insight', refeicao: 'Refeição', agua: 'Água', treino: 'Treino', menstruacao: 'Menstruação',
  sintoma_ciclo: 'Sintoma do ciclo', duracao_ciclo: 'Duração do ciclo', peso: 'Peso', nota: 'Nota', ideia: 'Ideia', acontecimento: 'Acontecimento',
}
const FIELD_LABEL: Record<string, string> = {
  valor_centavos: 'Valor', data: 'Data', descricao: 'Descrição', categoria: 'Categoria', forma_pagamento: 'Pagamento',
  vencimento: 'Vencimento', parcelas: 'Parcelas', atividade: 'Atividade', duracao_min: 'Duração (min)', series: 'Séries',
  repeticoes: 'Repetições', carga_kg: 'Carga (kg)', distancia_km: 'Distância (km)', titulo: 'Título', horario: 'Horário',
  local: 'Local', com_quem: 'Com quem', intensidade: 'Intensidade', medicamento: 'Medicamento', dose: 'Dose', relato: 'Relato',
  emocoes: 'Emoções', refeicao: 'Refeição', alimentos: 'Alimentos', quantidade_ml: 'Quantidade (ml)', data_inicio: 'Início',
  fluxo: 'Fluxo', sintomas: 'Sintomas', texto: 'Texto', tags: 'Tags',
}

// Onde cada registro confirmado foi salvo (para editar ou apagar depois).
const DRAFT_TABLES: Record<string, { table: string; path: string }[]> = {
  financas: [{ table: 'finance_transactions', path: '/app/financas' }], agenda: [{ table: 'agenda_events', path: '/app/agenda' }],
  exercicios: [{ table: 'exercise_logs', path: '/app/exercicios' }], nutricao: [{ table: 'food_logs', path: '/app/nutricao' }],
  saude: [{ table: 'health_entries', path: '/app/saude?aba=diario' }, { table: 'medications', path: '/app/saude?aba=medicamentos' }, { table: 'consultations', path: '/app/saude?aba=consultas' }],
  psicanalise: [{ table: 'psy_entries', path: '/app/psicanalise' }], ciclo: [{ table: 'cycle_entries', path: '/app/ciclo' }],
  memorias: [{ table: 'memory_entries', path: '/app/memorias' }],
}
async function findSaved(d: Pick<Draft, 'id' | 'module_key'>) {
  for (const t of DRAFT_TABLES[d.module_key ?? ''] ?? []) {
    const { data } = await supabase.from(t.table).select('*').eq('source_draft_id', d.id).maybeSingle()
    if (data) return { ...t, row: data as Row }
  }
  return null
}
export async function deleteSaved(drafts: Pick<Draft, 'id' | 'module_key'>[]) {
  for (const d of drafts) for (const t of DRAFT_TABLES[d.module_key ?? ''] ?? []) await supabase.from(t.table).delete().eq('source_draft_id', d.id)
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
function fieldValue(key: string, v: unknown): string {
  if (v == null || v === '') return '—'
  if (key === 'valor_centavos' && typeof v === 'number') return brl.format(v / 100)
  if ((key === 'data' || key === 'vencimento' || key === 'data_inicio') && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split('-'); return `${d}/${m}/${y}`
  }
  if (Array.isArray(v)) return v.join(', ')
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

/** Reduz a foto (máx. 1280 px, JPEG) antes de enviar: mais rápido e mais barato. */
async function shrinkImage(file: File): Promise<{ media_type: string; data: string; preview: string }> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = url })
    const scale = Math.min(1, 1280 / Math.max(img.width, img.height))
    const c = document.createElement('canvas')
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    const dataUrl = c.toDataURL('image/jpeg', 0.8)
    return { media_type: 'image/jpeg', data: dataUrl.split(',')[1], preview: dataUrl }
  } finally { URL.revokeObjectURL(url) }
}

// Ditado por voz do próprio navegador (grátis; funciona no Chrome/Android e no Safari do iPhone).
type SpeechRec = { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void; onstart: (() => void) | null; onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null }
const SpeechCtor = (typeof window !== 'undefined' ? ((window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: new () => SpeechRec }).webkitSpeechRecognition) : undefined)

export function Composer({ onSent, autoFocus, compact = false }: { onSent?: () => void; autoFocus?: boolean; compact?: boolean }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'error' | 'success' | 'info'; text: string } | null>(null)
  const [photo, setPhoto] = useState<{ media_type: string; data: string; preview: string } | null>(null)
  const [listening, setListening] = useState<SpeechRec | null>(null)
  const [heard, setHeard] = useState(false)
  const [secs, setSecs] = useState(0)
  const baseText = useRef('')
  const uid = useAuth().session?.user.id
  useEffect(() => {
    if (!listening) return
    setSecs(0)
    const t = setInterval(() => setSecs((x) => x + 1), 1000)
    return () => clearInterval(t)
  }, [listening])

  async function send(e?: FormEvent) {
    e?.preventDefault()
    if ((!text.trim() && !photo) || busy) return
    setBusy(true); setMsg(null)
    const image = photo ? { media_type: photo.media_type, data: photo.data } : undefined
    // Sem internet: guarda na fila deste aparelho e envia quando a conexão voltar.
    const saveOffline = async () => {
      if (!uid) return false
      try { await enqueue({ uid, text, image }) } catch { return false }
      setBusy(false); setText(''); setPhoto(null)
      setMsg({ kind: 'info', text: 'Sem internet agora. Guardei seu registro neste aparelho e envio sozinho quando a conexão voltar.' })
      return true
    }
    if (!navigator.onLine && await saveOffline()) return
    const { data, error } = await supabase.functions.invoke('assistant-process', { body: { text, ...(image ? { image } : {}) } })
    setBusy(false)
    if (error && ((error as Error).name === 'FunctionsFetchError' || /Failed to (fetch|send)|NetworkError|Load failed/i.test(String((error as Error).message))) && await saveOffline()) return
    if (error) {
      let detail = errorMessage(error)
      try { detail = (await (error as { context?: Response }).context?.json())?.error ?? detail } catch { /* corpo não JSON */ }
      setMsg({ kind: 'error', text: detail })
      onSent?.()
      return
    }
    setText(''); setPhoto(null)
    setMsg({ kind: 'success', text: data?.reply ?? 'Mensagem processada.' })
    onSent?.()
  }

  async function pick(f: File | undefined) {
    if (!f) return
    if (!f.type.startsWith('image/')) return setMsg({ kind: 'error', text: 'Envie uma foto (JPG, PNG). PDFs de exames e extratos vão na Saúde e nas Finanças.' })
    try { setPhoto(await shrinkImage(f)) } catch { setMsg({ kind: 'error', text: 'Não consegui abrir essa foto. Tente tirar print e enviar o print.' }) }
  }

  const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true
  const KEYBOARD_TIP = isIOS ? 'Use o microfone do teclado: toque no campo de texto e no 🎤 ao lado da barra de espaço.' : 'Use o microfone do teclado: toque no campo de texto e no 🎤 do teclado.'

  /** Pede a permissão do microfone ao celular (abre a pergunta "Permitir microfone?"). */
  async function askMicPermission() {
    try {
      const st = await navigator.mediaDevices?.getUserMedia({ audio: true })
      st?.getTracks().forEach((t) => t.stop())
      return true
    } catch { return false }
  }

  function dictate() {
    if (listening) { listening.stop(); return }
    if (!SpeechCtor) return setMsg({ kind: 'info', text: `Este navegador não faz ditado. ${KEYBOARD_TIP}` })
    const r = new SpeechCtor()
    r.lang = 'pt-BR'; r.interimResults = true; r.continuous = !isIOS
    baseText.current = text ? `${text.trim()} ` : ''
    setHeard(false); setMsg(null)
    r.onstart = () => setListening(r)
    r.onresult = (ev) => {
      // Mostra o texto enquanto a pessoa fala (assim dá para ver que está gravando).
      let finals = '', interim = ''
      for (let i = 0; i < ev.results.length; i++) {
        const t = ev.results[i][0].transcript
        if (ev.results[i].isFinal) finals += t; else interim += t
      }
      setHeard(true)
      setText(`${baseText.current}${finals}${interim}`.replace(/\s+/g, ' '))
    }
    r.onend = () => setListening(null)
    r.onerror = (e) => {
      setListening(null)
      const code = e?.error ?? ''
      if (code === 'not-allowed') {
        void askMicPermission().then((ok) => setMsg({ kind: 'info', text: ok
          ? 'Microfone liberado. Toque no 🎤 de novo e fale.'
          : isIOS ? 'O microfone está bloqueado. No iPhone: Ajustes → Safari → Microfone → Permitir. Depois toque no 🎤 de novo.'
            : 'O microfone está bloqueado. Toque no cadeado ao lado do endereço (ou em Configurações do site) → Microfone → Permitir. Depois toque no 🎤 de novo.' }))
      } else if (code === 'service-not-allowed') {
        setMsg({ kind: 'info', text: isIOS && standalone
          ? `No app instalado do iPhone a Apple não libera o ditado do navegador. ${KEYBOARD_TIP}`
          : `O ditado do navegador está desligado neste celular. ${KEYBOARD_TIP}` })
      } else if (code === 'no-speech') {
        setMsg({ kind: 'info', text: 'Não ouvi nada. Toque no 🎤 e fale logo em seguida, perto do celular.' })
      } else if (code === 'audio-capture') {
        setMsg({ kind: 'info', text: 'Não achei o microfone. Veja se outro app (ligação, WhatsApp) está usando e tente de novo.' })
      } else if (code === 'network') {
        setMsg({ kind: 'info', text: `O ditado precisa de internet. ${KEYBOARD_TIP}` })
      } else if (code !== 'aborted') {
        setMsg({ kind: 'info', text: `Não consegui ouvir. ${KEYBOARD_TIP}` })
      }
    }
    try { r.start(); setListening(r) } catch { setMsg({ kind: 'info', text: `Não consegui ligar o microfone. ${KEYBOARD_TIP}` }) }
  }

  return (
    <form onSubmit={send} className={compact ? '' : 'card !p-3'}>
      <textarea
        className="w-full resize-none bg-transparent px-2 py-1.5 text-[15px] outline-none placeholder:text-stone-400"
        rows={3}
        maxLength={4000}
        autoFocus={autoFocus}
        placeholder={photo ? 'Quer dizer algo sobre a foto? (opcional)' : 'Ex.: "Paguei R$ 120 na academia e fiz 40 minutos de musculação"'}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send() }}
      />
      {photo && (
        <div className="relative mb-2 ml-2 inline-block">
          <img src={photo.preview} alt="Foto para registrar" className="h-20 rounded-xl border-2 border-stone-200 object-cover" />
          <button type="button" aria-label="Tirar foto" className="absolute -right-2 -top-2 rounded-full bg-white p-0.5 shadow" onClick={() => setPhoto(null)}><X className="size-4" /></button>
        </div>
      )}
      {listening && (
        <div className="mb-2 flex items-center gap-2 rounded-2xl bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:bg-rose-950/40 dark:text-rose-200" role="status">
          <span className="relative flex size-3"><span className="absolute inline-flex size-full animate-ping rounded-full bg-rose-400 opacity-75" /><span className="relative inline-flex size-3 rounded-full bg-rose-600" /></span>
          <b>Gravando</b> <span className="tabular-nums">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>
          <span className="flex-1 truncate text-xs">{heard ? 'estou ouvindo ✓' : 'pode falar…'}</span>
          <button type="button" className="rounded-xl bg-rose-600 px-3 py-1 text-xs font-bold text-white" onClick={() => listening.stop()}>Parar</button>
        </div>
      )}
      <div className="flex items-center gap-1.5 border-t border-stone-100 pt-2 dark:border-stone-800">
        <button type="button" onClick={dictate} aria-label={listening ? 'Parar de gravar' : 'Falar'} className={`btn-outline !p-2 ${listening ? '!border-rose-500 !bg-rose-500 !text-white' : ''}`}>{listening ? <Square className="size-4 fill-white" /> : <Mic className="size-4" />}</button>
        <label aria-label="Foto" className="btn-outline cursor-pointer !p-2"><Camera className="size-4" /><input type="file" accept="image/*" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} /></label>
        <span className="flex-1 truncate px-1 text-xs text-stone-400">{listening ? '' : 'Fale, escreva ou mande foto. Você confirma.'}</span>
        <button className="btn-primary !py-2" disabled={busy || (!text.trim() && !photo)}>
          {busy ? <><Spinner /> Organizando…</> : <><Send className="size-4" /> Enviar</>}
        </button>
      </div>
      {msg && <div className="mt-2"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
    </form>
  )
}

export function DraftCard({ d, onChange, moduleName }: { d: Draft; onChange: () => void; moduleName?: string }) {
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(d.title)
  const [fields, setFields] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(d.data).map(([k, v]) => [k, k === 'valor_centavos' && typeof v === 'number' ? (v / 100).toFixed(2).replace('.', ',') : Array.isArray(v) ? v.join(', ') : v == null ? '' : String(v)])))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState<Awaited<ReturnType<typeof findSaved>> | 'apagado' | null>(null)
  const Icon = (d.module_key && MODULE_ICONS[d.module_key]) || CircleHelp
  const lowConfidence = (d.confidence ?? 0) < 0.7

  function parsedData(): Record<string, unknown> {
    const out: Record<string, unknown> = {}
    for (const [k, raw] of Object.entries(fields)) {
      const orig = d.data[k]
      if (k === 'valor_centavos') out[k] = Math.round(Number(raw.replace(/\./g, '').replace(',', '.')) * 100) || 0
      else if (typeof orig === 'number') out[k] = Number(raw.replace(',', '.'))
      else if (Array.isArray(orig)) out[k] = raw.split(',').map((s) => s.trim()).filter(Boolean)
      else out[k] = raw
    }
    return out
  }

  async function decide(status: 'confirmed' | 'rejected') {
    setBusy(true); setError('')
    const patch: Record<string, unknown> = { status }
    if (editing && status === 'confirmed') { patch.title = title; patch.data = parsedData() }
    const { error } = await supabase.from('assistant_drafts').update(patch).eq('id', d.id)
    setBusy(false)
    if (error) return setError(errorMessage(error))
    notifyDraftsChanged()
    onChange()
  }

  async function editSaved() {
    setBusy(true); setError('')
    const f = await findSaved(d)
    setBusy(false)
    if (!f) return setSaved('apagado')
    setSaved(f)
  }
  async function removeSaved() {
    if (!confirm('Apagar este registro do módulo? Não dá para desfazer.')) return
    setBusy(true); setError('')
    await deleteSaved([d])
    setBusy(false)
    setSaved('apagado')
    notifyDraftsChanged()
  }
  const savedCfg = saved && saved !== 'apagado' ? Object.values(MODULES).find((m) => m.table === saved.table) : undefined

  const entries = Object.entries(d.data)
  return (
    <div className={`rounded-xl border p-3 ${d.status === 'confirmed' ? 'border-brand-200 bg-brand-50/50 dark:border-brand-900 dark:bg-brand-900/10' : d.status === 'rejected' ? 'border-stone-200 opacity-60 dark:border-stone-800' : 'border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900'}`}>
      <div className="flex items-start gap-2.5">
        <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-sand-200 text-brand-700 dark:bg-stone-800 dark:text-brand-300"><Icon className="size-4" /></div>
        <div className="min-w-0 flex-1">
          <div className="text-xs text-stone-500">{moduleName ?? 'Sem destino'} · {KIND_LABEL[d.kind] ?? d.kind}</div>
          {editing ? <input className="input mt-1 !py-1.5" value={title} onChange={(e) => setTitle(e.target.value)} /> : <div className="font-medium">{d.title}</div>}
        </div>
        {d.status === 'pending' && lowConfidence && <span className="badge bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">Revisar</span>}
        {d.status === 'confirmed' && <span className="badge bg-brand-100 text-brand-800 dark:bg-brand-900 dark:text-brand-200"><Check className="size-3" /> Confirmado</span>}
        {d.status === 'rejected' && <span className="badge bg-stone-100 text-stone-600 dark:bg-stone-800">Descartado</span>}
      </div>

      {entries.length > 0 && (
        <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-3">
          {entries.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-xs text-stone-500">{FIELD_LABEL[k] ?? k}</dt>
              {editing
                ? <dd><input className="input !px-2 !py-1 text-sm" value={fields[k] ?? ''} onChange={(e) => setFields((f) => ({ ...f, [k]: e.target.value }))} /></dd>
                : <dd className="truncate">{fieldValue(k, v)}</dd>}
            </div>
          ))}
        </dl>
      )}

      {d.ambiguity && d.status === 'pending' && (
        <div className="mt-2.5 flex items-start gap-1.5 text-xs text-amber-800 dark:text-amber-300"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {d.ambiguity}</div>
      )}
      {error && <div className="mt-2"><Alert>{error}</Alert></div>}

      {d.status === 'confirmed' && (
        saved === 'apagado'
          ? <div className="mt-2 text-xs text-stone-500">Registro apagado do módulo.</div>
          : (
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn-outline !px-3 !py-1.5" disabled={busy} onClick={() => void editSaved()}>{busy ? <Spinner /> : <Pencil className="size-4" />} Editar</button>
              <button className="btn-ghost !px-3 !py-1.5 text-red-600" disabled={busy} onClick={() => void removeSaved()}><Trash2 className="size-4" /> Apagar</button>
            </div>
          )
      )}
      {saved && saved !== 'apagado' && !savedCfg && (
        <div className="mt-2 text-sm">Este registro se edita na própria tela: <Link className="inline-flex items-center gap-1 font-medium text-brand-700 underline dark:text-brand-300" to={saved.path}>abrir <ExternalLink className="size-3.5" /></Link></div>
      )}
      {saved && saved !== 'apagado' && savedCfg && (
        <RecordForm config={savedCfg} initial={saved.row} onClose={() => setSaved(null)} onSaved={() => { setSaved(null); onChange() }} />
      )}

      {d.status === 'pending' && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn-primary !px-3 !py-1.5" disabled={busy || !d.module_key} onClick={() => void decide('confirmed')} title={!d.module_key ? 'Sem módulo de destino' : undefined}>
            <Check className="size-4" /> {editing ? 'Salvar e confirmar' : 'Confirmar'}
          </button>
          {editing
            ? <button className="btn-ghost !px-3 !py-1.5" onClick={() => setEditing(false)}><X className="size-4" /> Cancelar edição</button>
            : <button className="btn-outline !px-3 !py-1.5" onClick={() => setEditing(true)}><Pencil className="size-4" /> Corrigir</button>}
          <button className="btn-danger !px-3 !py-1.5" disabled={busy} onClick={() => void decide('rejected')}><Trash2 className="size-4" /> Descartar</button>
        </div>
      )}
    </div>
  )
}

type Tab = 'pendentes' | 'todas'

export function InboxPage() {
  const { modules } = useAuth()
  const [messages, setMessages] = useState<Message[] | null>(null)
  const [tab, setTab] = useState<Tab>('pendentes')
  const firstLoad = useRef(false)
  const [reprocessing, setReprocessing] = useState<string | null>(null)
  const [allModules, setAllModules] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    const { data } = await supabase.from('assistant_messages')
      .select('id, content_text, status, intent, reply_text, error, created_at, channel, content_type, assistant_drafts(*)')
      .order('created_at', { ascending: false }).limit(50)
    const list = (data ?? []) as Message[]
    setMessages(list)
    // Sem nada pendente, abre em "Todas" para mostrar o que já foi salvo (inclusive pelo WhatsApp).
    if (!firstLoad.current) {
      firstLoad.current = true
      const hasPending = list.some((m) => m.status === 'failed' || m.status === 'processing' || m.assistant_drafts.some((d) => d.status === 'pending'))
      if (!hasPending) setTab('todas')
    }
  }, [])
  useEffect(() => {
    void load()
    const h = () => void load()
    window.addEventListener('drafts-changed', h)
    return () => window.removeEventListener('drafts-changed', h)
  }, [load])
  useEffect(() => {
    supabase.from('modules').select('key, name').then(({ data }) => setAllModules(Object.fromEntries((data ?? []).map((m) => [m.key, m.name]))))
  }, [])

  const pendingCount = useMemo(() => (messages ?? []).reduce((n, m) => n + m.assistant_drafts.filter((d) => d.status === 'pending').length + (m.status === 'failed' ? 1 : 0), 0), [messages])
  const shown = (messages ?? []).filter((m) => tab === 'todas' || m.status === 'failed' || m.status === 'processing' || m.assistant_drafts.some((d) => d.status === 'pending'))

  const approvable = (messages ?? []).flatMap((m) => m.assistant_drafts).filter((d) => d.status === 'pending' && d.module_key)
  async function approveAll() {
    if (!approvable.length || !confirm(`Aprovar os ${approvable.length} registros pendentes como estão?`)) return
    await supabase.from('assistant_drafts').update({ status: 'confirmed' }).in('id', approvable.map((d) => d.id)).eq('status', 'pending')
    notifyDraftsChanged()
  }

  async function reprocess(id: string) {
    setReprocessing(id)
    await supabase.functions.invoke('assistant-process', { body: { reprocess_message_id: id } })
    setReprocessing(null)
    void load()
  }
  async function remove(m: Message) {
    const done = m.assistant_drafts.filter((d) => d.status === 'confirmed')
    if (!confirm('Apagar esta mensagem?')) return
    if (done.length && confirm(`Apagar também ${done.length === 1 ? 'o registro que ela gerou' : `os ${done.length} registros que ela gerou`} nos módulos? (Cancelar = manter os registros)`)) await deleteSaved(done)
    await supabase.from('assistant_messages').delete().eq('id', m.id)
    notifyDraftsChanged()
    void load()
  }
  const [editingMsg, setEditingMsg] = useState<{ id: string; text: string } | null>(null)
  const [msgError, setMsgError] = useState('')
  async function saveEdit() {
    if (!editingMsg) return
    setMsgError('')
    const { error } = await supabase.rpc('edit_assistant_message', { _id: editingMsg.id, _text: editingMsg.text })
    if (error) return setMsgError(errorMessage(error))
    const id = editingMsg.id
    setEditingMsg(null)
    await reprocess(id)
    notifyDraftsChanged()
  }

  return (
    <div>
      <PageHeader title="Caixa de entrada" subtitle="Escreva como falaria com alguém. A IA organiza, você confirma." />
      <Composer onSent={() => void load()} />
      <p className="mt-2 text-xs text-stone-500">
        Módulos ativos no seu plano: {modules.map((m) => m.name).join(', ') || '—'}. Cada registro confirmado vai direto para o módulo correspondente.
      </p>

      <div className="mt-8 mb-3 flex items-center gap-1">
        {(['pendentes', 'todas'] as Tab[]).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${tab === t ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900' : 'text-stone-600 hover:bg-stone-200/60 dark:text-stone-400 dark:hover:bg-stone-800'}`}>
            {t === 'pendentes' ? `Pendentes${pendingCount ? ` (${pendingCount})` : ''}` : 'Todas'}
          </button>
        ))}
        {tab === 'pendentes' && approvable.length > 1 && (
          <button className="btn-primary ml-auto !px-3 !py-1.5" onClick={() => void approveAll()}><Check className="size-4" /> Aprovar todos ({approvable.length})</button>
        )}
      </div>

      {messages === null && <Spinner className="size-6" />}
      {messages && shown.length === 0 && (
        <EmptyState icon={tab === 'pendentes' ? Sparkles : Inbox} title={tab === 'pendentes' ? 'Nada pendente' : 'Nenhuma mensagem ainda'}>
          {tab === 'pendentes' ? 'Tudo confirmado. Envie uma nova mensagem acima.' : 'Envie sua primeira mensagem acima.'}
        </EmptyState>
      )}

      <div className="space-y-4">
        {shown.map((m) => (
          <article key={m.id} className="card !p-4">
            {editingMsg?.id === m.id ? (
              <div className="space-y-2">
                <textarea className="input min-h-20" value={editingMsg.text} onChange={(e) => setEditingMsg({ id: m.id, text: e.target.value })} autoFocus />
                {msgError && <Alert>{msgError}</Alert>}
                <div className="flex gap-2">
                  <button className="btn-primary !px-3 !py-1.5" onClick={() => void saveEdit()}><Check className="size-4" /> Salvar e reler</button>
                  <button className="btn-ghost !px-3 !py-1.5" onClick={() => setEditingMsg(null)}><X className="size-4" /> Cancelar</button>
                </div>
                {m.assistant_drafts.some((d) => d.status === 'confirmed') && <p className="text-xs text-stone-500">Os registros já confirmados continuam salvos; edite ou apague cada um abaixo, se precisar.</p>}
              </div>
            ) : (
              <div className="flex items-start justify-between gap-3">
                <p className="whitespace-pre-wrap text-[15px]">{m.content_type === 'image' ? '📷 Foto' : ''}{m.content_type === 'image' && m.content_text && m.content_text !== '[foto]' ? ': ' : ''}{m.content_text && m.content_text !== '[foto]' ? `“${m.content_text}”` : ''}{m.channel === 'whatsapp' && <span className="ml-2 align-middle text-[11px] font-medium text-emerald-700">via WhatsApp</span>}</p>
                <div className="flex shrink-0">
                  {m.status !== 'processing' && <button className="btn-ghost !p-1.5 text-stone-400" onClick={() => setEditingMsg({ id: m.id, text: m.content_text ?? '' })} aria-label="Editar mensagem"><Pencil className="size-4" /></button>}
                  <button className="btn-ghost !p-1.5 text-stone-400" onClick={() => void remove(m)} aria-label="Apagar mensagem"><Trash2 className="size-4" /></button>
                </div>
              </div>
            )}
            <div className="mt-1 text-xs text-stone-500">{formatDateTime(m.created_at)}</div>

            {m.status === 'failed' && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Alert>Não foi possível processar{m.error?.includes('não configurada') ? ': o assistente ainda não foi configurado.' : '.'}</Alert>
                <button className="btn-outline !py-1.5" disabled={reprocessing === m.id} onClick={() => void reprocess(m.id)}>
                  {reprocessing === m.id ? <Spinner /> : <RotateCw className="size-4" />} Reprocessar
                </button>
              </div>
            )}
            {m.status === 'processing' && <div className="mt-3 flex items-center gap-2 text-sm text-stone-500"><Spinner /> Processando…</div>}
            {m.reply_text && m.status === 'processed' && (
              <div className="mt-3 flex items-start gap-2 rounded-xl bg-sand-200/60 px-3 py-2 text-sm dark:bg-stone-800"><Sparkles className="mt-0.5 size-4 shrink-0 text-brand-600" /> {m.reply_text}</div>
            )}
            {m.assistant_drafts.length > 0 && (
              <div className="mt-3 space-y-2">
                {m.assistant_drafts.sort((a, b) => a.created_at.localeCompare(b.created_at)).map((d) => (
                  <DraftCard key={d.id} d={d} onChange={() => void load()} moduleName={d.module_key ? allModules[d.module_key] : undefined} />
                ))}
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  )
}

export function AssistantPage() {
  const [sent, setSent] = useState(0)
  return (
    <div className="max-w-2xl">
      <PageHeader title="Assistente" subtitle="Registre gastos, treinos, compromissos, sintomas, sonhos ou ideias em uma frase." />
      <Composer autoFocus onSent={() => setSent((n) => n + 1)} />
      {sent > 0 && <a href="/app/caixa-de-entrada" className="btn-outline mt-4">Ver na caixa de entrada</a>}
      <div className="mt-8 text-sm text-stone-500">
        <p className="font-medium text-stone-700 dark:text-stone-300">Exemplos</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Almoço no restaurante R$ 58 no débito</li>
          <li>Consulta com dentista sexta às 14h</li>
          <li>Corri 5 km em 32 minutos hoje cedo</li>
          <li>Ideia: organizar as fotos da viagem por mês</li>
        </ul>
      </div>
    </div>
  )
}
