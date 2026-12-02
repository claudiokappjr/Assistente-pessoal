import { ChevronDown, FileText, Image as ImageIcon, Plus, Trash2, Upload, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { errorMessage, supabase } from '../lib/supabase'
import { Alert, Spinner } from './ui'

interface PlanDoc { id: string; title: string; professional_name: string | null; issued_on: string | null; notes: string | null; file_path: string; mime_type: string | null; created_at: string }
const BUCKET = 'plan-files'
const br = (d: string) => d.split('-').reverse().join('/')

/** Dieta ou treino entregue pelo profissional (PDF ou foto), guardado no app. */
export function PlanDocuments({ owner, module, readOnly = false }: { owner: string; module: 'nutricao' | 'exercicios'; readOnly?: boolean }) {
  const { session } = useAuth()
  const isOwner = session?.user.id === owner && !readOnly
  const word = module === 'nutricao' ? 'dieta' : 'treino'
  const [docs, setDocs] = useState<PlanDoc[] | null>(null)
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [f, setF] = useState({ title: '', professional_name: '', issued_on: '', notes: '' })
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const load = useCallback(async () => {
    const { data } = await supabase.from('plan_documents').select('*').eq('owner_id', owner).eq('module_key', module).order('created_at', { ascending: false })
    setDocs((data ?? []) as PlanDoc[])
  }, [owner, module])
  useEffect(() => { void load() }, [load])

  async function view(d: PlanDoc) {
    const win = window.open('', '_blank')
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(d.file_path, 120)
    if (error || !data) { win?.close(); return setErr('Não consegui abrir o arquivo.') }
    if (win) win.location.href = data.signedUrl; else location.href = data.signedUrl
  }
  async function save() {
    if (!file) return setErr('Escolha o PDF ou a foto.')
    if (file.size > 15 * 1024 * 1024) return setErr('Arquivo maior que 15 MB.')
    const ext = (file.name.split('.').pop() ?? '').toLowerCase()
    if (!['pdf', 'jpg', 'jpeg', 'png', 'webp', 'heic'].includes(ext)) return setErr('Envie PDF ou foto (JPG, PNG).')
    setBusy(true); setErr('')
    const path = `${owner}/${module}/${crypto.randomUUID()}.${ext}`
    const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined })
    if (up.error) { setBusy(false); return setErr(errorMessage(up.error)) }
    const { error } = await supabase.from('plan_documents').insert({
      module_key: module, file_path: path, mime_type: file.type || null,
      title: f.title.trim() || (module === 'nutricao' ? 'Plano alimentar' : 'Ficha de treino'),
      professional_name: f.professional_name.trim() || null, issued_on: f.issued_on || null, notes: f.notes.trim() || null,
    })
    setBusy(false)
    if (error) { await supabase.storage.from(BUCKET).remove([path]); return setErr(errorMessage(error)) }
    setAdding(false); setFile(null); setF({ title: '', professional_name: '', issued_on: '', notes: '' }); setOpen(true)
    void load()
  }
  async function remove(d: PlanDoc) {
    if (!confirm(`Apagar "${d.title}"?`)) return
    await supabase.from('plan_documents').delete().eq('id', d.id)
    await supabase.storage.from(BUCKET).remove([d.file_path])
    void load()
  }
  if (docs === null) return null
  if (!docs.length && !isOwner) return null

  return (
    <section className="card !py-3">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setOpen(!open)} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={open}>
          <FileText className="size-5 shrink-0 text-brand-600" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{module === 'nutricao' ? 'Dieta do meu profissional' : 'Treino do meu profissional'}</span>
            {!open && <span className="block truncate text-xs text-stone-500">{docs.length ? `${docs.length} arquivo(s) · último: ${docs[0].title}` : `Guarde aqui o PDF ou a foto da ${word} que recebeu`}</span>}
          </span>
          <ChevronDown className={`size-4 shrink-0 text-stone-400 transition ${open ? 'rotate-180' : ''}`} />
        </button>
        {isOwner && <button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => { setAdding(true); setOpen(true) }}><Plus className="size-3.5" /> Enviar</button>}
      </div>

      {open && (
        <div className="mt-3 space-y-2">
          {adding && (
            <div className="space-y-2 rounded-2xl border-2 border-brand-200 p-3">
              <div className="flex items-center justify-between"><b className="text-sm">Novo arquivo</b><button className="text-stone-400" aria-label="Fechar" onClick={() => setAdding(false)}><X className="size-4" /></button></div>
              <label className={`btn-outline w-full justify-center ${file ? '!border-emerald-500' : ''}`}>
                <Upload className="size-4" /> {file ? file.name.slice(0, 40) : 'Escolher PDF ou foto'}
                <input type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = '' }} />
              </label>
              <input className="input" placeholder={module === 'nutricao' ? 'Nome (ex.: Plano alimentar dezembro)' : 'Nome (ex.: Treino A/B hipertrofia)'} maxLength={150} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <input className="input" placeholder="Profissional" maxLength={150} value={f.professional_name} onChange={(e) => setF({ ...f, professional_name: e.target.value })} />
                <input type="date" className="input" aria-label="Data de entrega" value={f.issued_on} onChange={(e) => setF({ ...f, issued_on: e.target.value })} />
              </div>
              <textarea className="input" rows={2} placeholder="Observações (opcional)" maxLength={2000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
              <button className="btn-primary w-full" disabled={busy} onClick={() => void save()}>{busy ? <Spinner /> : null} Guardar</button>
            </div>
          )}
          {docs.length === 0 && !adding && <p className="text-sm text-stone-500">Nada guardado ainda. Toque em "Enviar" e escolha o PDF ou tire uma foto da {word} que o profissional te entregou.</p>}
          {docs.map((d) => (
            <div key={d.id} className="flex items-center gap-3 rounded-2xl border-2 border-stone-200 px-3 py-2 dark:border-stone-700">
              {d.mime_type?.startsWith('image/') ? <ImageIcon className="size-5 shrink-0 text-sky-600" /> : <FileText className="size-5 shrink-0 text-rose-600" />}
              <button className="min-w-0 flex-1 text-left" onClick={() => void view(d)}>
                <div className="truncate font-medium">{d.title}</div>
                <div className="truncate text-xs text-stone-500">{[d.professional_name, d.issued_on && br(d.issued_on), d.notes].filter(Boolean).join(' · ') || 'Toque para abrir'}</div>
              </button>
              {isOwner && <button className="text-stone-400 hover:text-rose-600" aria-label="Apagar" onClick={() => void remove(d)}><Trash2 className="size-4" /></button>}
            </div>
          ))}
          {err && <Alert>{err}</Alert>}
        </div>
      )}
    </section>
  )
}
