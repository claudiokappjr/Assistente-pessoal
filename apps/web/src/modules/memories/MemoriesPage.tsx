import { BookOpen, Film, Headphones, MapPin, Music, NotebookPen, Pencil, Plus, Search, Star, Trash2, Tv, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { PendingDrafts } from '../../components/PendingDrafts'
import { Alert, EmptyState, PageHeader, Spinner } from '../../components/ui'
import { errorMessage, supabase } from '../../lib/supabase'
import { MODULES } from '../config'
import { ModulePage } from '../ModulePage'

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
const fmtDate = (d: string | null) => (d ? new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`)) : '')
const fmtRating = (r: number | null) => (r == null ? '' : String(r).replace('.', ','))

/** Nota de 0 a 10 com estrelas (toque na mesma estrela de novo para meia nota a menos). */
export function RatingInput({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-0.5">
      {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
        const full = value != null && value >= n
        const half = value != null && !full && value >= n - 0.5
        return (
          <button key={n} type="button" aria-label={`Nota ${n}`} onClick={() => onChange(value === n ? n - 0.5 : n)} className="p-0.5">
            <Star className={`size-6 ${full ? 'fill-amber-400 text-amber-400' : half ? 'fill-amber-200 text-amber-400' : 'text-stone-300'}`} />
          </button>
        )
      })}
      <span className="ml-1 w-10 text-sm font-semibold tabular-nums">{value == null ? '—' : fmtRating(value)}</span>
      {value != null && <button type="button" className="text-xs text-stone-500 underline" onClick={() => onChange(null)}>limpar</button>}
    </div>
  )
}
export function RatingBadge({ value }: { value: number | null }) {
  if (value == null) return null
  return <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800"><Star className="size-3 fill-amber-500 text-amber-500" />{fmtRating(value)}</span>
}

// ------------------------------------------------------------------ cultura
const MEDIA_KINDS = [
  { v: 'livro', l: 'Livro', icon: BookOpen }, { v: 'serie', l: 'Série', icon: Tv }, { v: 'filme', l: 'Filme', icon: Film },
  { v: 'musica', l: 'Música', icon: Music }, { v: 'podcast', l: 'Podcast', icon: Headphones }, { v: 'outro', l: 'Outro', icon: NotebookPen },
] as const
const MEDIA_STATUS: Record<string, string> = { quero: 'Quero ver/ler', andamento: 'Em andamento', concluido: 'Concluído', abandonado: 'Abandonei' }
interface Media { id: string; kind: string; title: string; creator: string | null; status: string; rating: number | null; review: string | null; consumed_on: string }

function MediaForm({ initial, onClose, onSaved }: { initial: Media | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ kind: initial?.kind ?? 'livro', title: initial?.title ?? '', creator: initial?.creator ?? '', status: initial?.status ?? 'concluido', rating: initial?.rating ?? null as number | null, review: initial?.review ?? '', consumed_on: initial?.consumed_on ?? today() })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!f.title.trim()) return setErr('Escreva o título.')
    setBusy(true)
    const row = { ...f, title: f.title.trim(), creator: f.creator.trim() || null, review: f.review.trim() || null }
    const { error } = initial ? await supabase.from('media_entries').update(row).eq('id', initial.id) : await supabase.from('media_entries').insert(row)
    setBusy(false)
    if (error) return setErr(errorMessage(error))
    onSaved()
  }
  async function del() { if (!initial || !confirm('Apagar este registro?')) return; await supabase.from('media_entries').delete().eq('id', initial.id); onSaved() }
  return (
    <Sheet title={initial ? 'Editar' : 'Leitura, série, filme ou música'} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {MEDIA_KINDS.map((k) => <button type="button" key={k.v} onClick={() => setF({ ...f, kind: k.v })} className={`badge border-2 !px-3 !py-1.5 text-sm ${f.kind === k.v ? 'border-brand-500 bg-brand-100 text-brand-800' : 'border-stone-300 text-stone-600'}`}><k.icon className="size-3.5" /> {k.l}</button>)}
        </div>
        <div><label className="label">Título *</label><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={200} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">{f.kind === 'livro' ? 'Autor' : f.kind === 'musica' ? 'Artista' : 'Criador / canal'}</label><input className="input" value={f.creator} onChange={(e) => setF({ ...f, creator: e.target.value })} maxLength={200} /></div>
          <div><label className="label">Data</label><input type="date" className="input" value={f.consumed_on} onChange={(e) => setF({ ...f, consumed_on: e.target.value })} /></div>
        </div>
        <div><label className="label">Situação</label><select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{Object.entries(MEDIA_STATUS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <div><label className="label">Nota (0 a 10)</label><RatingInput value={f.rating} onChange={(rating) => setF({ ...f, rating })} /></div>
        <div><label className="label">O que achei</label><textarea className="input" rows={4} maxLength={5000} value={f.review} onChange={(e) => setF({ ...f, review: e.target.value })} placeholder="Resumo, o que gostou, o que ficou na cabeça…" /></div>
        {err && <Alert>{err}</Alert>}
        <div className="flex gap-2">{initial && <button type="button" className="btn-ghost text-rose-600" onClick={() => void del()}><Trash2 className="size-4" /></button>}<button className="btn-primary flex-1" disabled={busy}>Salvar</button></div>
      </form>
    </Sheet>
  )
}

function CultureTab({ owner, readOnly }: { owner: string; readOnly: boolean }) {
  const [rows, setRows] = useState<Media[] | null>(null)
  const [edit, setEdit] = useState<Media | 'novo' | null>(null)
  const [kind, setKind] = useState('')
  const [q, setQ] = useState('')
  const load = useCallback(async () => {
    const { data } = await supabase.from('media_entries').select('*').eq('owner_id', owner).order('consumed_on', { ascending: false }).limit(500)
    setRows((data ?? []) as Media[])
  }, [owner])
  useEffect(() => { void load() }, [load])
  const shown = (rows ?? []).filter((r) => (!kind || r.kind === kind) && `${r.title} ${r.creator ?? ''}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {!readOnly && <button className="btn-primary" onClick={() => setEdit('novo')}><Plus className="size-4" /> Registrar</button>}
        <select className="input !w-auto !py-1.5" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Tudo</option>{MEDIA_KINDS.map((k) => <option key={k.v} value={k.v}>{k.l}</option>)}</select>
        <div className="relative min-w-[10rem] flex-1"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" /><input className="input !py-1.5 pl-9" placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      {!rows ? <Spinner className="size-6" /> : !shown.length ? (
        <EmptyState icon={BookOpen} title="Nada registrado ainda">Anote o que leu, assistiu ou ouviu, com uma nota de 0 a 10. Também dá pelo assistente: "terminei o livro O Alquimista, nota 8, gostei da mensagem".</EmptyState>
      ) : (
        <ul className="space-y-2">
          {shown.map((r) => {
            const K = MEDIA_KINDS.find((k) => k.v === r.kind) ?? MEDIA_KINDS[5]
            return (
              <li key={r.id}>
                <button disabled={readOnly} onClick={() => setEdit(r)} className="card flex w-full items-start gap-3 !p-3 text-left">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-100 text-brand-700"><K.icon className="size-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2"><b>{r.title}</b><RatingBadge value={r.rating} /></span>
                    <span className="block text-xs text-stone-500">{[K.l, r.creator, MEDIA_STATUS[r.status], fmtDate(r.consumed_on)].filter(Boolean).join(' · ')}</span>
                    {r.review && <span className="mt-1 line-clamp-2 block text-sm text-stone-600 dark:text-stone-300">{r.review}</span>}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {edit && <MediaForm initial={edit === 'novo' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void load() }} />}
    </div>
  )
}

// ------------------------------------------------------------------ lugares
const PLACE_KINDS: Record<string, string> = { restaurante: '🍽️ Restaurante', bar: '🍻 Bar', cafe: '☕ Café', viagem: '✈️ Viagem', passeio: '🌳 Passeio', loja: '🛍️ Loja', outro: '📍 Outro' }
interface Place { id: string; name: string; kind: string; city: string | null; status: string; rating: number | null; notes: string | null; link: string | null; visited_on: string | null }

function PlaceForm({ initial, onClose, onSaved }: { initial: Place | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: initial?.name ?? '', kind: initial?.kind ?? 'restaurante', city: initial?.city ?? '', status: initial?.status ?? 'quero_ir', rating: initial?.rating ?? null as number | null, notes: initial?.notes ?? '', link: initial?.link ?? '', visited_on: initial?.visited_on ?? '' })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!f.name.trim()) return setErr('Escreva o nome do lugar.')
    if (f.link && !/^https?:\/\//.test(f.link.trim())) return setErr('O link precisa começar com http:// ou https://')
    setBusy(true)
    const row = { ...f, name: f.name.trim(), city: f.city.trim() || null, notes: f.notes.trim() || null, link: f.link.trim() || null,
      visited_on: f.status === 'fui' ? (f.visited_on || today()) : null, rating: f.status === 'fui' ? f.rating : null }
    const { error } = initial ? await supabase.from('places').update(row).eq('id', initial.id) : await supabase.from('places').insert(row)
    setBusy(false)
    if (error) return setErr(errorMessage(error))
    onSaved()
  }
  async function del() { if (!initial || !confirm('Apagar este lugar?')) return; await supabase.from('places').delete().eq('id', initial.id); onSaved() }
  return (
    <Sheet title={initial ? 'Editar lugar' : 'Novo lugar'} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <div className="flex rounded-2xl bg-stone-100 p-1 dark:bg-stone-800">
          {[['quero_ir', 'Quero ir'], ['fui', 'Já fui']].map(([v, l]) => <button type="button" key={v} onClick={() => setF({ ...f, status: v })} className={`flex-1 rounded-xl py-1.5 text-sm font-medium ${f.status === v ? 'bg-white shadow-sm dark:bg-stone-950' : 'text-stone-500'}`}>{l}</button>)}
        </div>
        <div><label className="label">Nome *</label><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={200} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Tipo</label><select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(PLACE_KINDS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          <div><label className="label">Cidade / bairro</label><input className="input" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} maxLength={200} /></div>
        </div>
        {f.status === 'fui' && <>
          <div><label className="label">Quando fui</label><input type="date" className="input" value={f.visited_on || today()} onChange={(e) => setF({ ...f, visited_on: e.target.value })} /></div>
          <div><label className="label">Nota (0 a 10)</label><RatingInput value={f.rating} onChange={(rating) => setF({ ...f, rating })} /></div>
        </>}
        <div><label className="label">{f.status === 'fui' ? 'O que achei' : 'Por que quero ir'}</label><textarea className="input" rows={3} maxLength={3000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
        <div><label className="label">Link (Instagram, site, mapa)</label><input className="input" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} placeholder="https://" /></div>
        {err && <Alert>{err}</Alert>}
        <div className="flex gap-2">{initial && <button type="button" className="btn-ghost text-rose-600" onClick={() => void del()}><Trash2 className="size-4" /></button>}<button className="btn-primary flex-1" disabled={busy}>Salvar</button></div>
      </form>
    </Sheet>
  )
}

function PlacesTab({ owner, readOnly }: { owner: string; readOnly: boolean }) {
  const [rows, setRows] = useState<Place[] | null>(null)
  const [edit, setEdit] = useState<Place | 'novo' | null>(null)
  const [status, setStatus] = useState<'quero_ir' | 'fui'>('quero_ir')
  const [q, setQ] = useState('')
  const load = useCallback(async () => {
    const { data } = await supabase.from('places').select('*').eq('owner_id', owner).order('created_at', { ascending: false }).limit(500)
    setRows((data ?? []) as Place[])
  }, [owner])
  useEffect(() => { void load() }, [load])
  const shown = (rows ?? []).filter((r) => r.status === status && `${r.name} ${r.city ?? ''}`.toLowerCase().includes(q.toLowerCase()))
  const count = useMemo(() => ({ quero_ir: (rows ?? []).filter((r) => r.status === 'quero_ir').length, fui: (rows ?? []).filter((r) => r.status === 'fui').length }), [rows])
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {!readOnly && <button className="btn-primary" onClick={() => setEdit('novo')}><Plus className="size-4" /> Lugar</button>}
        <div className="flex rounded-2xl bg-stone-100 p-1 dark:bg-stone-800">
          {(['quero_ir', 'fui'] as const).map((v) => <button key={v} onClick={() => setStatus(v)} className={`rounded-xl px-3 py-1.5 text-sm font-medium ${status === v ? 'bg-white shadow-sm dark:bg-stone-950' : 'text-stone-500'}`}>{v === 'fui' ? `Já fui (${count.fui})` : `Quero ir (${count.quero_ir})`}</button>)}
        </div>
        <div className="relative min-w-[10rem] flex-1"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" /><input className="input !py-1.5 pl-9" placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      {!rows ? <Spinner className="size-6" /> : !shown.length ? (
        <EmptyState icon={MapPin} title={status === 'fui' ? 'Nenhum lugar visitado' : 'Nenhum lugar na lista'}>Guarde restaurantes, bares e passeios. Pelo assistente: "quero conhecer o restaurante X em Curitiba".</EmptyState>
      ) : (
        <ul className="space-y-2">
          {shown.map((r) => (
            <li key={r.id}>
              <div className="card flex items-start gap-3 !p-3">
                <button disabled={readOnly} onClick={() => setEdit(r)} className="min-w-0 flex-1 text-left">
                  <span className="flex flex-wrap items-center gap-2"><b>{r.name}</b><RatingBadge value={r.rating} /></span>
                  <span className="block text-xs text-stone-500">{[PLACE_KINDS[r.kind], r.city, r.visited_on && `fui em ${fmtDate(r.visited_on)}`].filter(Boolean).join(' · ')}</span>
                  {r.notes && <span className="mt-1 line-clamp-2 block text-sm text-stone-600 dark:text-stone-300">{r.notes}</span>}
                </button>
                <a className="btn-ghost !p-2" aria-label="Abrir no mapa" target="_blank" rel="noreferrer"
                  href={r.link ?? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([r.name, r.city].filter(Boolean).join(' '))}`}><MapPin className="size-4" /></a>
                {!readOnly && r.status === 'quero_ir' && <button className="btn-outline !px-2 !py-1 text-xs" onClick={() => setEdit({ ...r, status: 'fui' })}>Fui!</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {edit && <PlaceForm initial={edit === 'novo' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void load() }} />}
    </div>
  )
}

// ------------------------------------------------------------------ comum
function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-3xl dark:bg-stone-900">
        <div className="mb-4 flex items-center justify-between"><h2 className="font-display text-xl font-semibold">{title}</h2><button className="btn-ghost !p-2" onClick={onClose} aria-label="Fechar"><X className="size-5" /></button></div>
        {children}
      </div>
    </div>
  )
}

const TABS = [
  { key: 'notas', label: 'Notas e ideias', icon: Pencil },
  { key: 'cultura', label: 'Leituras e telas', icon: BookOpen },
  { key: 'lugares', label: 'Lugares', icon: MapPin },
] as const

export function MemoriesPage({ ownerId }: { ownerId?: string }) {
  const { session } = useAuth()
  const owner = ownerId ?? session!.user.id
  const readOnly = owner !== session?.user.id
  const [params, setParams] = useSearchParams()
  const tab = (TABS.some((t) => t.key === params.get('aba')) ? params.get('aba') : 'notas') as (typeof TABS)[number]['key']
  return (
    <div>
      <PageHeader title="Insights e memórias" subtitle="Notas, leituras, séries, filmes, músicas e lugares." />
      {!readOnly && <PendingDrafts moduleKey="memorias" moduleName="Memórias" />}
      <div className="mb-4 flex gap-1 overflow-x-auto">
        {TABS.map((t) => (
          <button key={t.key} onClick={() => setParams(t.key === 'notas' ? {} : { aba: t.key }, { replace: true })}
            className={`flex shrink-0 items-center gap-1.5 rounded-2xl px-3 py-2 text-sm font-medium ${tab === t.key ? 'bg-brand-600 text-white' : 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300'}`}><t.icon className="size-4" /> {t.label}</button>
        ))}
      </div>
      {tab === 'notas' && <ModulePage config={MODULES.memorias} ownerId={ownerId} embedded />}
      {tab === 'cultura' && <CultureTab owner={owner} readOnly={readOnly} />}
      {tab === 'lugares' && <PlacesTab owner={owner} readOnly={readOnly} />}
    </div>
  )
}
