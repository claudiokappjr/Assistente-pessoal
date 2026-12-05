import { Check, Lightbulb, Paperclip, Plus, Search, Send, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { Alert, EmptyState, PageHeader, Spinner } from '../../components/ui'
import { errorMessage, supabase } from '../../lib/supabase'

const BUCKET = 'suggestion-files'
const STATUS: Record<string, { label: string; cls: string }> = {
  nova: { label: 'Nova', cls: 'bg-sky-100 text-sky-800' },
  em_andamento: { label: 'Em andamento', cls: 'bg-amber-100 text-amber-800' },
  aguardando: { label: 'Aguardando aprovação', cls: 'bg-orange-100 text-orange-800' },
  feita: { label: '✓ Implantada', cls: 'bg-emerald-100 text-emerald-800' },
  recusada: { label: 'Não vamos fazer', cls: 'bg-stone-200 text-stone-700' },
}
interface Sug { id: string; title: string; body: string | null; page: string | null; attachments: string[]; status: string; admin_note: string | null; created_at: string; done_at?: string | null; author?: string | null }
const dt = (s: string) => new Date(s).toLocaleDateString('pt-BR')
const fileName = (p: string) => p.split('/').pop()?.replace(/^\d+-/, '') ?? p

function Attachments({ paths }: { paths: string[] }) {
  async function open(p: string) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrl(p, 300)
    if (data?.signedUrl) window.open(data.signedUrl, '_blank')
  }
  if (!paths.length) return null
  return <div className="mt-1 flex flex-wrap gap-1">{paths.map((p) => <button key={p} className="badge border border-stone-300 !px-2 !py-1 text-xs" onClick={() => void open(p)}><Paperclip className="size-3" /> {fileName(p)}</button>)}</div>
}

/** Usuário liberado manda sugestões (com anexos: prints, PDFs, áudios, vídeos). */
/** Formulário de nova sugestão (com anexos). Usado pelo usuário liberado e pelo admin. */
export function NewSuggestionForm({ uid, onSent }: { uid: string; onSent?: () => void }) {
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null)

  async function send() {
    if (title.trim().length < 3) return setMsg({ kind: 'error', text: 'Dê um título curto para a sugestão.' })
    if (files.some((f) => f.size > 20 * 1024 * 1024)) return setMsg({ kind: 'error', text: 'Cada anexo pode ter até 20 MB.' })
    setBusy(true); setMsg(null)
    try {
      const paths: string[] = []
      for (const f of files) {
        const path = `${uid}/${Date.now()}-${f.name.replace(/[^\w.\-]+/g, '_').slice(-80)}`
        const { error } = await supabase.storage.from(BUCKET).upload(path, f, { contentType: f.type || undefined })
        if (error) throw error
        paths.push(path)
      }
      const page = document.referrer && document.referrer.startsWith(location.origin) ? new URL(document.referrer).pathname : null
      const { error } = await supabase.from('suggestions').insert({ title: title.trim(), body: body.trim() || null, attachments: paths, page })
      if (error) throw error
      setTitle(''); setBody(''); setFiles([])
      setMsg({ kind: 'success', text: 'Sugestão registrada! Ela já aparece na lista.' })
      onSent?.()
    } catch (e) { setMsg({ kind: 'error', text: errorMessage(e) }) } finally { setBusy(false) }
  }

  return (
    <section className="card mb-6 space-y-3">
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <label className="block"><span className="label">Título</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={150} placeholder="Ex.: Na conciliação, poder dividir em 3 partes" /></label>
      <label className="block"><span className="label">Detalhes</span><textarea className="input" rows={5} value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} placeholder="Onde fica, o que acontece hoje e como gostaria que fosse." /></label>
      <div>
        <label className="btn-outline cursor-pointer !py-2 text-sm"><Paperclip className="size-4" /> Anexar arquivos
          <input type="file" multiple className="hidden" onChange={(e) => setFiles([...files, ...Array.from(e.target.files ?? [])])} /></label>
        {files.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{files.map((f, i) => <span key={i} className="badge border border-stone-300 !px-2 !py-1 text-xs">{f.name}<button aria-label="Tirar" onClick={() => setFiles(files.filter((_, k) => k !== i))}><X className="size-3" /></button></span>)}</div>}
        <p className="mt-1 text-[11px] text-stone-500">Evite mandar dados de saúde ou documentos pessoais nos anexos.</p>
      </div>
      <div className="flex justify-end"><button className="btn-primary" disabled={busy} onClick={() => void send()}>{busy ? <Spinner /> : <Send className="size-4" />} Enviar sugestão</button></div>
    </section>
  )
}

export function SuggestionsPage() {
  const { session } = useAuth()
  const uid = session!.user.id
  const [list, setList] = useState<Sug[] | null>(null)
  const load = useCallback(async () => {
    const { data } = await supabase.from('suggestions').select('*').eq('owner_id', uid).order('created_at', { ascending: false })
    setList((data ?? []) as Sug[])
  }, [uid])
  useEffect(() => { void load() }, [load])

  return (
    <div>
      <PageHeader title="Sugestões" subtitle="Conte o que melhorar ou o que falta. Pode mandar prints, PDFs, áudios ou vídeos." />
      <NewSuggestionForm uid={uid} onSent={() => void load()} />
      <h2 className="mb-2 text-lg font-bold">Minhas sugestões</h2>
      {list === null ? <Spinner className="size-6" /> : list.length === 0 ? <EmptyState icon={Lightbulb} title="Nenhuma ainda">Sua primeira sugestão aparece aqui.</EmptyState> : (
        <ul className="space-y-2">{list.map((s) => (
          <li key={s.id} className={`card !p-3 ${s.status === 'feita' ? 'border-emerald-300' : ''}`}>
            <div className="flex items-start gap-2">
              {s.status === 'feita' && <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white"><Check className="size-4" /></span>}
              <b className="flex-1">{s.title}</b><span className={`badge ${STATUS[s.status]?.cls}`}>{STATUS[s.status]?.label}</span></div>
            <div className="text-xs text-stone-500">Enviada em {dt(s.created_at)}{s.done_at ? ` · implantada em ${dt(s.done_at)}` : ''}</div>
            {s.body && <p className="mt-1 whitespace-pre-wrap text-sm">{s.body}</p>}
            <Attachments paths={s.attachments} />
            {s.admin_note && <p className="mt-2 rounded-xl bg-brand-50 p-2 text-sm dark:bg-brand-900/30"><b>Resposta:</b> {s.admin_note}</p>}
          </li>
        ))}</ul>
      )}
    </div>
  )
}

/** Admin: quem pode mandar sugestões e a lista de sugestões recebidas. */
export function AdminSuggestionsPage() {
  const { session } = useAuth()
  const [writing, setWriting] = useState(false)
  const [list, setList] = useState<Sug[] | null>(null)
  const [people, setPeople] = useState<{ user_id: string; full_name: string | null; has_access: boolean }[]>([])
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('abertas')
  const [err, setErr] = useState('')
  const load = useCallback(async () => {
    const [s, p] = await Promise.all([supabase.rpc('admin_suggestions'), supabase.rpc('admin_suggestion_access')])
    setList((s.data ?? []) as Sug[]); setPeople((p.data ?? []) as typeof people)
  }, [])
  useEffect(() => { void load() }, [load])

  async function toggle(id: string, on: boolean) {
    setErr('')
    const { error } = on ? await supabase.from('suggestion_access').insert({ user_id: id }) : await supabase.from('suggestion_access').delete().eq('user_id', id)
    if (error) setErr(errorMessage(error)); else void load()
  }
  async function update(s: Sug, patch: Partial<Sug>) {
    const { error } = await supabase.from('suggestions').update(patch).eq('id', s.id)
    if (error) setErr(errorMessage(error)); else void load()
  }
  const shown = (list ?? []).filter((s) => filter === 'todas' || (filter === 'abertas' ? ['nova', 'em_andamento', 'aguardando'].includes(s.status) : s.status === filter))
  const found = people.filter((p) => (p.full_name ?? '').toLowerCase().includes(q.toLowerCase())).slice(0, q ? 30 : 0)
  const allowed = people.filter((p) => p.has_access)

  return (
    <div>
      <PageHeader title="Sugestões" subtitle="Registre o que quer mudar, libere quem pode mandar sugestões e acompanhe o que chegou."
        actions={<button className={writing ? 'btn-outline' : 'btn-primary'} onClick={() => setWriting(!writing)}>{writing ? <X className="size-4" /> : <Plus className="size-4" />} {writing ? 'Fechar' : 'Nova sugestão'}</button>} />
      {writing && session && <NewSuggestionForm uid={session.user.id} onSent={() => void load()} />}
      {err && <div className="mb-3"><Alert>{err}</Alert></div>}
      <section className="card mb-5">
        <h2 className="text-base font-bold">Quem pode mandar sugestões</h2>
        <div className="mt-2 flex flex-wrap gap-1">{allowed.length ? allowed.map((p) => <span key={p.user_id} className="badge border border-brand-500 bg-brand-100 !px-2.5 !py-1 text-brand-800">{p.full_name ?? 'Sem nome'}<button aria-label="Tirar acesso" onClick={() => void toggle(p.user_id, false)}><X className="size-3" /></button></span>) : <span className="text-sm text-stone-500">Ninguém liberado ainda.</span>}</div>
        <div className="relative mt-3"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" /><input className="input !pl-9" placeholder="Buscar pessoa para liberar…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {found.length > 0 && <ul className="mt-1 max-h-60 divide-y divide-stone-100 overflow-y-auto text-sm dark:divide-stone-800">{found.map((p) => (
          <li key={p.user_id} className="flex items-center gap-2 py-1.5"><span className="flex-1">{p.full_name ?? 'Sem nome'}</span>
            <button className={p.has_access ? 'btn-ghost !py-1 text-xs' : 'btn-primary !py-1 text-xs'} onClick={() => void toggle(p.user_id, !p.has_access)}>{p.has_access ? 'Tirar' : 'Liberar'}</button></li>
        ))}</ul>}
      </section>
      <div className="mb-3 flex flex-wrap gap-1">{[['abertas', 'Abertas'], ['feita', 'Feitas'], ['recusada', 'Recusadas'], ['todas', 'Todas']].map(([k, l]) => <button key={k} onClick={() => setFilter(k)} className={`badge border !px-3 !py-1.5 ${filter === k ? 'border-brand-500 bg-brand-100 text-brand-800' : 'border-stone-300'}`}>{l}</button>)}</div>
      {list === null ? <Spinner className="size-6" /> : shown.length === 0 ? <EmptyState icon={Lightbulb} title="Nada aqui">Nenhuma sugestão neste filtro.</EmptyState> : (
        <ul className="space-y-2">{shown.map((s) => (
          <li key={s.id} className="card !p-3">
            <div className="flex flex-wrap items-start gap-2"><b className="flex-1">{s.title}</b>
              <select className="input !w-auto !py-1 text-xs" value={s.status} onChange={(e) => void update(s, { status: e.target.value })}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
            <div className="text-xs text-stone-500">{s.author ?? 'Sem nome'} · {dt(s.created_at)}{s.page ? ` · veio de ${s.page}` : ''}</div>
            {s.body && <p className="mt-1 whitespace-pre-wrap text-sm">{s.body}</p>}
            <Attachments paths={s.attachments} />
            <textarea className="input mt-2 text-sm" rows={2} defaultValue={s.admin_note ?? ''} placeholder="Resposta para a pessoa (aparece para ela)" onBlur={(e) => { if (e.target.value !== (s.admin_note ?? '')) void update(s, { admin_note: e.target.value || null }) }} />
          </li>
        ))}</ul>
      )}
    </div>
  )
}
