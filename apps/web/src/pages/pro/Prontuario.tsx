import { ChevronDown, ChevronUp, Download, History, LineChart, NotebookPen, Pencil, Plus, Save, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Spinner } from '../../components/ui'
import { errorMessage, supabase } from '../../lib/supabase'
import { todayISO } from '../../modules/config'
import { SCALES, type ScaleKey } from '../../modules/scales/catalog'
import { BarChart, useShown } from '../../modules/wellness/charts'

// ------------------------------------------------------------------ tipos
export interface Item { tipo: string; data: string; texto: string; ref?: string }
interface Note {
  id: string; client_id: string; appointment_id: string | null; note_date: string; kind: Kind; content: string; tags: string[]
  mood: number | null; anxiety: number | null; energy: number | null; items: Item[]; updated_at: string
}
type Kind = 'sessao' | 'anamnese' | 'evolucao' | 'observacao'
const KINDS: Record<Kind, string> = { sessao: 'Sessão', anamnese: 'Anamnese', evolucao: 'Evolução', observacao: 'Observação' }
// Modelos prontos: preenchem o campo de anotações com a estrutura.
const TEMPLATES: { key: string; label: string; kind: Kind; hint: string; text: string }[] = [
  { key: 'soap', label: 'SOAP', kind: 'evolucao', hint: 'Subjetivo, Objetivo, Avaliação, Plano',
    text: 'S – Subjetivo (o que o paciente relata):\n\n\nO – Objetivo (o que foi observado/medido):\n\n\nA – Avaliação (análise, hipóteses):\n\n\nP – Plano (conduta, orientações, retorno):\n' },
  { key: 'dap', label: 'DAP', kind: 'sessao', hint: 'Dados, Avaliação, Plano',
    text: 'D – Dados (o que foi trazido e observado):\n\n\nA – Avaliação (compreensão clínica):\n\n\nP – Plano (próximos passos):\n' },
  { key: 'anamnese', label: 'Anamnese', kind: 'anamnese', hint: 'Primeira consulta completa',
    text: 'Queixa principal:\n\nHistória da queixa atual:\n\nAntecedentes pessoais (doenças, cirurgias, internações):\n\nAntecedentes familiares:\n\nMedicações em uso:\n\nAlergias:\n\nHábitos (sono, alimentação, atividade física, álcool, tabaco):\n\nContexto de vida (trabalho, família, rotina):\n\nExame / observações:\n\nHipóteses:\n\nConduta e combinados:\n' },
  { key: 'evolucao', label: 'Evolução', kind: 'evolucao', hint: 'Retorno curto',
    text: 'Como chegou hoje:\n\nEvolução desde o último encontro:\n\nConduta:\n\nPróximo retorno:\n' },
  { key: 'psico', label: 'Sessão de psicoterapia', kind: 'sessao', hint: 'Temas, afetos, intervenções',
    text: 'Tema(s) trazido(s):\n\nConteúdos e associações relevantes:\n\nAfetos observados:\n\nIntervenções realizadas:\n\nCombinados para a próxima sessão:\n' },
  { key: 'nutri', label: 'Consulta nutricional', kind: 'evolucao', hint: 'Recordatório, adesão, ajustes',
    text: 'Recordatório alimentar (24h):\n\nAdesão ao plano:\n\nMedidas (peso, cintura, outras):\n\nSintomas (digestão, fome, saciedade, energia):\n\nAjustes no plano:\n\nMetas até o retorno:\n' },
  { key: 'treino', label: 'Avaliação física', kind: 'anamnese', hint: 'Objetivo, limitações, prescrição',
    text: 'Objetivo:\n\nLimitações / dores / lesões:\n\nTestes e medidas:\n\nPrescrição (frequência, tipo, intensidade):\n\nReavaliar em:\n' },
]

const METRICS = [
  { key: 'mood', label: 'Humor', color: 'stroke-emerald-500', dot: 'fill-emerald-500', bg: 'bg-emerald-500', hint: '0 muito baixo · 10 muito bom' },
  { key: 'anxiety', label: 'Ansiedade', color: 'stroke-rose-500', dot: 'fill-rose-500', bg: 'bg-rose-500', hint: '0 nenhuma · 10 muito alta' },
  { key: 'energy', label: 'Energia / engajamento', color: 'stroke-sky-500', dot: 'fill-sky-500', bg: 'bg-sky-500', hint: '0 nenhuma · 10 muito alta' },
] as const
type MetricKey = typeof METRICS[number]['key']
const br = (iso: string) => iso.split('-').reverse().join('/')
const short = (s: string, n = 140) => (s.length > n ? `${s.slice(0, n).trim()}…` : s)

// ------------------------------------------------------------------ itens trazidos dos módulos do paciente
interface Source { key: string; label: string; module: string; load: (client: string) => Promise<Item[]> }
const SOURCES: Source[] = [
  { key: 'sonhos', label: 'Sonhos e insights', module: 'psicanalise', load: async (c) => {
    const { data } = await supabase.from('psy_entries').select('id, kind, content, themes, occurred_on').eq('owner_id', c).order('occurred_on', { ascending: false }).limit(20)
    return (data ?? []).map((r) => ({ tipo: r.kind === 'sonho' ? 'Sonho' : 'Insight', data: r.occurred_on, ref: r.id, texto: `${short(r.content, 300)}${r.themes?.length ? ` [motivos: ${r.themes.join(', ')}]` : ''}` }))
  } },
  { key: 'escalas', label: 'Escalas', module: '*', load: async (c) => {
    const { data } = await supabase.from('scale_responses').select('id, scale_key, score, severity, created_at').eq('owner_id', c).order('created_at', { ascending: false }).limit(20)
    return (data ?? []).map((r) => ({ tipo: 'Escala', data: r.created_at.slice(0, 10), ref: r.id, texto: `${SCALES[r.scale_key as ScaleKey]?.name ?? r.scale_key}: ${r.score} pontos (${String(r.severity).replace(/_/g, ' ')})` }))
  } },
  { key: 'exames', label: 'Resultados de exames', module: 'saude', load: async (c) => {
    const { data } = await supabase.from('lab_results').select('id, marker, value, value_text, unit, flag, lab_exams!inner(collected_on)').eq('owner_id', c).order('created_at', { ascending: false }).limit(40)
    return ((data ?? []) as unknown as { id: string; marker: string; value: number | null; value_text: string | null; unit: string | null; flag: string | null; lab_exams: { collected_on: string } }[])
      .map((r) => ({ tipo: 'Exame', data: r.lab_exams.collected_on, ref: r.id, texto: `${r.marker}: ${r.value ?? r.value_text ?? ''} ${r.unit ?? ''}${r.flag && r.flag !== 'normal' ? ` (${r.flag})` : ''}`.trim() }))
  } },
  { key: 'remedios', label: 'Remédios', module: 'saude', load: async (c) => {
    const { data } = await supabase.from('medications').select('id, name, dose, frequency, started_on, ended_on').eq('owner_id', c).order('started_on', { ascending: false }).limit(20)
    return (data ?? []).map((r) => ({ tipo: 'Remédio', data: r.started_on, ref: r.id, texto: [r.name, r.dose, r.frequency, r.ended_on ? `até ${br(r.ended_on)}` : 'em uso'].filter(Boolean).join(' · ') }))
  } },
  { key: 'diario', label: 'Diário de saúde', module: 'saude', load: async (c) => {
    const { data } = await supabase.from('health_entries').select('id, kind, description, intensity, occurred_on').eq('owner_id', c).order('occurred_on', { ascending: false }).limit(20)
    return (data ?? []).map((r) => ({ tipo: r.kind === 'sintoma' ? 'Sintoma' : 'Anotação', data: r.occurred_on, ref: r.id, texto: `${r.description}${r.intensity != null ? ` (intensidade ${r.intensity}/10)` : ''}` }))
  } },
  { key: 'refeicoes', label: 'Refeições', module: 'nutricao', load: async (c) => {
    const { data } = await supabase.from('food_logs').select('id, kind, meal, items, kcal, water_ml, logged_on').eq('owner_id', c).order('logged_on', { ascending: false }).limit(20)
    return (data ?? []).map((r) => ({ tipo: r.kind === 'agua' ? 'Água' : 'Refeição', data: r.logged_on, ref: r.id, texto: r.kind === 'agua' ? `${r.water_ml ?? ''} ml` : `${r.meal ?? 'Refeição'}: ${(r.items ?? []).join(', ')}${r.kcal != null ? ` (~${Math.round(r.kcal)} kcal)` : ''}` }))
  } },
  { key: 'treinos', label: 'Treinos', module: 'exercicios', load: async (c) => {
    const { data } = await supabase.from('exercise_logs').select('id, activity, duration_min, intensity, kcal, performed_on').eq('owner_id', c).order('performed_on', { ascending: false }).limit(20)
    return (data ?? []).map((r) => ({ tipo: 'Treino', data: r.performed_on, ref: r.id, texto: [r.activity, r.duration_min && `${r.duration_min} min`, r.intensity, r.kcal != null && `~${Math.round(r.kcal)} kcal`].filter(Boolean).join(' · ') }))
  } },
  { key: 'ciclo', label: 'Ciclo menstrual', module: 'ciclo', load: async (c) => {
    const { data } = await supabase.from('cycle_entries').select('id, kind, started_on, ended_on, flow, symptoms').eq('owner_id', c).order('started_on', { ascending: false }).limit(15)
    return (data ?? []).map((r) => ({ tipo: r.kind === 'menstruacao' ? 'Menstruação' : 'Sintoma do ciclo', data: r.started_on, ref: r.id, texto: [r.ended_on && `até ${br(r.ended_on)}`, r.flow && `fluxo ${r.flow}`, r.symptoms?.length && r.symptoms.join(', ')].filter(Boolean).join(' · ') || 'Registro' }))
  } },
  { key: 'memorias', label: 'Memórias e notas', module: 'memorias', load: async (c) => {
    const { data } = await supabase.from('memory_entries').select('id, kind, content, occurred_on').eq('owner_id', c).order('occurred_on', { ascending: false }).limit(20)
    return (data ?? []).map((r) => ({ tipo: 'Nota', data: r.occurred_on, ref: r.id, texto: short(r.content, 300) }))
  } },
]

function ItemPicker({ clientId, consented, chosen, onAdd, onClose }: { clientId: string; consented: string[]; chosen: Item[]; onAdd: (i: Item) => void; onClose: () => void }) {
  const sources = SOURCES.filter((s) => (s.module === '*' ? consented.some((m) => m === 'psicanalise' || m === 'saude') : consented.includes(s.module)))
  const [src, setSrc] = useState(sources[0]?.key ?? '')
  const [items, setItems] = useState<Item[] | null>(null)
  useEffect(() => {
    const s = SOURCES.find((x) => x.key === src)
    if (!s) return
    setItems(null)
    void s.load(clientId).then(setItems)
  }, [src, clientId])
  const has = (i: Item) => chosen.some((c) => c.ref && c.ref === i.ref)
  return (
    <div className="rounded-2xl border border-brand-200 bg-brand-50/40 p-3 dark:border-brand-900 dark:bg-brand-900/10">
      <div className="mb-2 flex items-center justify-between"><span className="text-sm font-medium">Trazer do paciente</span><button className="btn-ghost !p-1" onClick={onClose} aria-label="Fechar"><X className="size-4" /></button></div>
      {!sources.length ? <p className="text-sm text-stone-500">O paciente ainda não liberou nenhum módulo para você.</p> : (
        <>
          <div className="mb-2 flex flex-wrap gap-1">
            {sources.map((s) => <button key={s.key} onClick={() => setSrc(s.key)} className={`rounded-full px-2.5 py-1 text-xs font-medium ${src === s.key ? 'bg-stone-900 text-white dark:bg-white dark:text-stone-900' : 'bg-white text-stone-600 dark:bg-stone-800 dark:text-stone-300'}`}>{s.label}</button>)}
          </div>
          {items === null ? <Spinner /> : items.length === 0 ? <p className="text-sm text-stone-500">Nada registrado aqui.</p> : (
            <ul className="max-h-64 space-y-1 overflow-y-auto">
              {items.map((i) => (
                <li key={i.ref ?? i.texto}>
                  <button disabled={has(i)} onClick={() => onAdd(i)} className="flex w-full items-start gap-2 rounded-lg bg-white px-2.5 py-2 text-left text-sm hover:bg-brand-50 disabled:opacity-50 dark:bg-stone-900 dark:hover:bg-stone-800">
                    <Plus className="mt-0.5 size-3.5 shrink-0 text-brand-600" />
                    <span className="min-w-0 flex-1"><span className="text-xs text-stone-500">{br(i.data)} · {i.tipo}</span><br />{i.texto}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ editor de anotação
function Slider({ m, value, onChange }: { m: typeof METRICS[number]; value: number | null; onChange: (v: number | null) => void }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-sm">
        <span className="flex items-center gap-1.5"><span className={`size-2.5 rounded-full ${m.bg}`} />{m.label}</span>
        {value == null ? <button className="text-xs text-brand-700 underline dark:text-brand-300" onClick={() => onChange(5)}>avaliar</button>
          : <span className="flex items-center gap-2"><b className="tabular-nums">{value}</b><button className="text-xs text-stone-500 underline" onClick={() => onChange(null)}>limpar</button></span>}
      </div>
      {value != null && <input type="range" min={0} max={10} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-current" aria-label={m.label} />}
      {value != null && <div className="text-[10px] text-stone-500">{m.hint}</div>}
    </div>
  )
}

const draftKey = (client: string) => `prontuario-rascunho-${client}`
function Editor({ clientId, appointmentId, consented, initial, allTags, onSaved, onCancel }: {
  clientId: string; appointmentId: string | null; consented: string[]; initial: Note | null; allTags: string[]; onSaved: () => void; onCancel?: () => void
}) {
  const blank = { note_date: todayISO(), kind: 'sessao' as Kind, content: '', tags: [] as string[], mood: null as number | null, anxiety: null as number | null, energy: null as number | null, items: [] as Item[] }
  type Form = typeof blank
  const [f, setF] = useState<Form>(() => {
    if (initial) return { note_date: initial.note_date, kind: initial.kind, content: initial.content, tags: initial.tags, mood: initial.mood, anxiety: initial.anxiety, energy: initial.energy, items: initial.items }
    try { const d = localStorage.getItem(draftKey(clientId)); if (d) return { ...blank, ...(JSON.parse(d) as Partial<Form>) } } catch { /* sem armazenamento */ }
    return blank
  })
  const [tag, setTag] = useState('')
  const [picker, setPicker] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  // Rascunho guardado no aparelho enquanto escreve (não perde o texto se a tela fechar).
  useEffect(() => { if (!initial) try { localStorage.setItem(draftKey(clientId), JSON.stringify(f)) } catch { /* */ } }, [f, initial, clientId])

  const addTag = (t: string) => { const v = t.trim().toLowerCase(); if (v && !f.tags.includes(v)) setF((x) => ({ ...x, tags: [...x.tags, v] })); setTag('') }
  const suggestions = allTags.filter((t) => !f.tags.includes(t) && (!tag || t.includes(tag.toLowerCase()))).slice(0, 8)

  async function save() {
    if (!f.content.trim() && !f.items.length && f.mood == null && f.anxiety == null && f.energy == null) return setError('Escreva algo ou traga um item do paciente.')
    setBusy(true); setError('')
    const row = { ...f, client_id: clientId, appointment_id: initial?.appointment_id ?? appointmentId }
    const { error } = initial ? await supabase.from('clinical_notes').update(row).eq('id', initial.id) : await supabase.from('clinical_notes').insert(row)
    setBusy(false)
    if (error) return setError(errorMessage(error))
    if (!initial) { try { localStorage.removeItem(draftKey(clientId)) } catch { /* */ } setF(blank) }
    setSaved(`Salvo às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`)
    onSaved()
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <label className="block"><span className="label">Data</span><input type="date" className="input" value={f.note_date} onChange={(e) => setF((x) => ({ ...x, note_date: e.target.value }))} /></label>
        <label className="block"><span className="label">Tipo</span>
          <select className="input" value={f.kind} onChange={(e) => setF((x) => ({ ...x, kind: e.target.value as Kind }))}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      <div>
        <span className="label">Modelo pronto (opcional)</span>
        <div className="flex flex-wrap gap-1">
          {TEMPLATES.map((t) => (
            <button key={t.key} type="button" title={t.hint} className="badge border border-stone-300 text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
              onClick={() => setF((x) => {
                const has = x.content.trim().length > 0
                if (has && !confirm(`Acrescentar o modelo ${t.label} no fim do que já está escrito?`)) return x
                return { ...x, kind: has ? x.kind : t.kind, content: has ? `${x.content.trimEnd()}\n\n${t.text}` : t.text }
              })}>{t.label}</button>
          ))}
        </div>
      </div>
      <label className="block"><span className="label">Anotações</span>
        <textarea className="input min-h-40 text-[15px] leading-relaxed" value={f.content} onChange={(e) => setF((x) => ({ ...x, content: e.target.value }))} placeholder="O que foi trazido, o que foi trabalhado, observações clínicas, combinados para a próxima sessão…" /></label>

      <div>
        <span className="label">Temas trabalhados</span>
        <div className="flex flex-wrap gap-1">
          {f.tags.map((t) => <button key={t} onClick={() => setF((x) => ({ ...x, tags: x.tags.filter((y) => y !== t) }))} className="badge bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300">{t} <X className="size-3" /></button>)}
        </div>
        <input className="input mt-1.5 !py-1.5" value={tag} onChange={(e) => setTag(e.target.value)} placeholder="Escreva um tema e tecle Enter (ex.: ansiedade, trabalho, mãe)"
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(tag) } }} />
        {suggestions.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{suggestions.map((t) => <button key={t} onClick={() => addTag(t)} className="badge border border-stone-300 text-stone-600 dark:border-stone-700 dark:text-stone-300">+ {t}</button>)}</div>}
      </div>

      <div className="space-y-2 rounded-2xl bg-stone-50 p-3 dark:bg-stone-800/50">
        <div className="text-xs text-stone-500">Como o paciente estava nesta sessão (opcional, vira gráfico)</div>
        {METRICS.map((m) => <Slider key={m.key} m={m} value={f[m.key]} onChange={(v) => setF((x) => ({ ...x, [m.key]: v }))} />)}
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between"><span className="label !mb-0">Trazido do paciente</span>
          {!picker && <button className="btn-outline !px-2.5 !py-1 text-xs" onClick={() => setPicker(true)}><Download className="size-3.5" /> Trazer item</button>}</div>
        {f.items.length > 0 && (
          <ul className="space-y-1">
            {f.items.map((i, n) => (
              <li key={`${i.ref}-${n}`} className="flex items-start gap-2 rounded-lg border border-stone-200 px-2.5 py-1.5 text-sm dark:border-stone-700">
                <span className="min-w-0 flex-1"><span className="text-xs text-stone-500">{br(i.data)} · {i.tipo}</span><br />{i.texto}</span>
                <button className="btn-ghost !p-1" onClick={() => setF((x) => ({ ...x, items: x.items.filter((_, k) => k !== n) }))} aria-label="Remover"><X className="size-3.5" /></button>
              </li>
            ))}
          </ul>
        )}
        {picker && <div className="mt-2"><ItemPicker clientId={clientId} consented={consented} chosen={f.items} onAdd={(i) => setF((x) => ({ ...x, items: [...x.items, i] }))} onClose={() => setPicker(false)} /></div>}
      </div>

      {error && <Alert>{error}</Alert>}
      <div className="flex items-center gap-2">
        {onCancel && <button className="btn-ghost" onClick={onCancel}>Cancelar</button>}
        <span className="text-xs text-stone-500">{saved || (!initial ? 'Rascunho guardado neste aparelho' : '')}</span>
        <button className="btn-primary ml-auto" disabled={busy} onClick={() => void save()}>{busy ? <Spinner /> : <Save className="size-4" />} Salvar no prontuário</button>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ gráfico de evolução
function EvolutionChart({ notes }: { notes: Note[] }) {
  const shown = useShown(100)
  const [hover, setHover] = useState<number | null>(null)
  const pts = notes.filter((n) => n.mood != null || n.anxiety != null || n.energy != null).sort((a, b) => a.note_date.localeCompare(b.note_date))
  if (pts.length < 2) return <p className="text-sm text-stone-500">O gráfico aparece a partir de duas sessões com humor, ansiedade ou energia avaliados.</p>
  const W = 640, H = 200, L = 28, R = 12, T = 12, B = 24
  const x = (i: number) => L + (i / (pts.length - 1)) * (W - L - R)
  const y = (v: number) => T + (1 - v / 10) * (H - T - B)
  const h = hover != null ? pts[hover] : null
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full touch-none select-none" onPointerLeave={() => setHover(null)}
        onPointerMove={(e) => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W; setHover(Math.max(0, Math.min(pts.length - 1, Math.round(((px - L) / (W - L - R)) * (pts.length - 1))))) }}>
        {[0, 5, 10].map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="stroke-stone-200 dark:stroke-stone-800" /><text x={L - 6} y={y(v) + 4} textAnchor="end" className="fill-stone-500 text-[10px]">{v}</text></g>)}
        {METRICS.map((m, mi) => {
          const series = pts.map((p, i) => ({ i, v: p[m.key as MetricKey] })).filter((p) => p.v != null) as { i: number; v: number }[]
          const d = series.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ')
          return (
            <g key={m.key}>
              <path d={d} fill="none" strokeWidth={2.5} strokeLinejoin="round" className={`${m.color} transition-[stroke-dashoffset] duration-[1400ms] ease-out`} strokeDasharray={2000} strokeDashoffset={shown ? 0 : 2000} style={{ transitionDelay: `${mi * 200}ms` }} />
              {series.map((p) => <circle key={p.i} cx={x(p.i)} cy={y(p.v)} r={hover === p.i ? 5 : 3} className={`${m.dot} transition-opacity duration-500`} style={{ opacity: shown ? 1 : 0 }} />)}
            </g>
          )
        })}
        {pts.map((p, i) => (i === 0 || i === pts.length - 1 || pts.length <= 8) && <text key={p.id} x={x(i)} y={H - 6} textAnchor="middle" className="fill-stone-500 text-[10px]">{br(p.note_date).slice(0, 5)}</text>)}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="stroke-stone-400" strokeDasharray="3 3" />}
      </svg>
      {h && hover != null && (
        <div className="pointer-events-none absolute top-0 z-10 rounded-lg bg-stone-900 px-2.5 py-1.5 text-xs text-white shadow dark:bg-stone-100 dark:text-stone-900" style={{ left: `${Math.min(70, Math.max(0, (x(hover) / W) * 100 - 8))}%` }}>
          <div className="font-semibold">{br(h.note_date)}</div>
          {METRICS.map((m) => h[m.key as MetricKey] != null && <div key={m.key}>{m.label}: <b>{h[m.key as MetricKey]}</b></div>)}
        </div>
      )}
      <div className="mt-1 flex flex-wrap gap-3 text-xs text-stone-500">{METRICS.map((m) => <span key={m.key} className="flex items-center gap-1"><span className={`size-2.5 rounded-full ${m.bg}`} />{m.label}</span>)}</div>
    </div>
  )
}

function TagBars({ notes }: { notes: Note[] }) {
  const shown = useShown(100)
  const c = new Map<string, number>()
  notes.forEach((n) => n.tags.forEach((t) => c.set(t, (c.get(t) ?? 0) + 1)))
  const items = [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
  const max = Math.max(1, ...items.map(([, n]) => n))
  if (!items.length) return <p className="text-sm text-stone-500">Marque os temas trabalhados em cada sessão para ver o que mais aparece.</p>
  return (
    <ul className="space-y-1.5">
      {items.map(([t, n], i) => (
        <li key={t}>
          <div className="mb-0.5 flex justify-between text-sm"><span className="capitalize">{t}</span><span className="tabular-nums text-stone-500">{n} {n === 1 ? 'sessão' : 'sessões'}</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800"><div className="h-full rounded-full bg-violet-500 transition-[width] duration-700 ease-out" style={{ width: shown ? `${(n / max) * 100}%` : '0%', transitionDelay: `${i * 60}ms` }} /></div>
        </li>
      ))}
    </ul>
  )
}

// ------------------------------------------------------------------ painel
export function ProntuarioPanel({ clientId, clientName, appointmentId, consented, onClose }: { clientId: string; clientName: string; appointmentId: string | null; consented: string[]; onClose: () => void }) {
  const [tab, setTab] = useState<'anotar' | 'historico' | 'graficos'>('anotar')
  const [notes, setNotes] = useState<Note[] | null>(null)
  const [editing, setEditing] = useState<Note | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState(false)
  const load = useCallback(async () => {
    const { data } = await supabase.from('clinical_notes').select('*').eq('client_id', clientId).order('note_date', { ascending: false }).order('created_at', { ascending: false }).limit(500)
    setNotes((data ?? []) as Note[])
  }, [clientId])
  useEffect(() => { void load() }, [load])
  const allTags = useMemo(() => [...new Set((notes ?? []).flatMap((n) => n.tags))].sort(), [notes])
  const months = useMemo(() => Array.from({ length: 6 }, (_, i) => {
    const d = new Date(`${todayISO().slice(0, 7)}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 5 + i)
    const k = d.toISOString().slice(0, 7)
    return { key: k, label: new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' }).format(d).replace('.', ''), a: (notes ?? []).filter((n) => n.note_date.startsWith(k)).length }
  }), [notes])
  async function remove(n: Note) {
    if (!confirm('Apagar esta anotação do prontuário?')) return
    await supabase.from('clinical_notes').delete().eq('id', n.id)
    void load()
  }

  return (
    <aside className={`fixed inset-x-0 bottom-16 z-40 flex flex-col rounded-t-3xl border-t border-stone-200 bg-white shadow-2xl transition-[height] duration-300 lg:inset-x-auto lg:bottom-0 lg:right-0 lg:top-0 lg:h-auto lg:w-[440px] lg:rounded-none lg:border-l lg:border-t-0 dark:border-stone-800 dark:bg-stone-900 ${collapsed ? 'h-14' : 'h-[72dvh]'}`}>
      <div className="flex items-center gap-2 border-b border-stone-200 px-4 py-3 dark:border-stone-800">
        <NotebookPen className="size-5 text-brand-600" />
        <div className="min-w-0 flex-1"><div className="font-display text-lg font-semibold leading-tight">Prontuário</div><div className="truncate text-xs text-stone-500">{clientName} · só você vê</div></div>
        <button className="btn-ghost !p-1.5 lg:hidden" onClick={() => setCollapsed((c) => !c)} aria-label={collapsed ? 'Abrir' : 'Recolher'}>{collapsed ? <ChevronUp className="size-5" /> : <ChevronDown className="size-5" />}</button>
        <button className="btn-ghost !p-1.5" onClick={onClose} aria-label="Fechar prontuário"><X className="size-5" /></button>
      </div>
      {!collapsed && (
        <>
          <div className="grid grid-cols-3 gap-1 border-b border-stone-200 p-2 dark:border-stone-800">
            {([['anotar', 'Anotar', Pencil], ['historico', `Histórico${notes ? ` (${notes.length})` : ''}`, History], ['graficos', 'Evolução', LineChart]] as const).map(([k, l, I]) => (
              <button key={k} onClick={() => { setTab(k); setEditing(null) }} className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-sm font-medium ${tab === k ? 'bg-stone-900 text-white dark:bg-white dark:text-stone-900' : 'text-stone-600 dark:text-stone-400'}`}><I className="size-4" /> {l}</button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto p-4">
            {tab === 'anotar' && <Editor key="novo" clientId={clientId} appointmentId={appointmentId} consented={consented} initial={null} allTags={allTags} onSaved={() => void load()} />}
            {tab === 'historico' && (editing
              ? <Editor key={editing.id} clientId={clientId} appointmentId={appointmentId} consented={consented} initial={editing} allTags={allTags} onSaved={() => { setEditing(null); void load() }} onCancel={() => setEditing(null)} />
              : notes === null ? <Spinner /> : notes.length === 0 ? <p className="text-sm text-stone-500">Nenhuma anotação ainda.</p> : (
                <ol className="relative space-y-3 border-l-2 border-stone-200 pl-4 dark:border-stone-800">
                  {notes.map((n) => (
                    <li key={n.id} className="relative">
                      <span className="absolute -left-[23px] top-1.5 size-3 rounded-full border-2 border-white bg-brand-500 dark:border-stone-900" />
                      <button className="w-full text-left" onClick={() => setOpenId((o) => (o === n.id ? null : n.id))}>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-stone-500"><b className="text-stone-800 dark:text-stone-200">{br(n.note_date)}</b> · {KINDS[n.kind]}
                          {METRICS.map((m) => n[m.key as MetricKey] != null && <span key={m.key} className="flex items-center gap-0.5"><span className={`size-1.5 rounded-full ${m.bg}`} />{n[m.key as MetricKey]}</span>)}
                        </div>
                        <p className={`mt-0.5 whitespace-pre-line text-sm ${openId === n.id ? '' : 'line-clamp-3'}`}>{n.content || <i className="text-stone-500">sem texto</i>}</p>
                      </button>
                      {n.tags.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{n.tags.map((t) => <span key={t} className="badge bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300">{t}</span>)}</div>}
                      {openId === n.id && (
                        <div className="mt-2 space-y-2">
                          {n.items.length > 0 && <ul className="space-y-1">{n.items.map((i, k) => <li key={k} className="rounded-lg bg-stone-50 px-2.5 py-1.5 text-xs dark:bg-stone-800"><span className="text-stone-500">{br(i.data)} · {i.tipo}:</span> {i.texto}</li>)}</ul>}
                          <div className="flex gap-2">
                            <button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => setEditing(n)}><Pencil className="size-3.5" /> Editar</button>
                            <button className="btn-ghost !px-2 !py-1 text-xs text-red-600" onClick={() => void remove(n)}><Trash2 className="size-3.5" /> Apagar</button>
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              ))}
            {tab === 'graficos' && (notes === null ? <Spinner /> : (
              <div className="space-y-5">
                <section><h3 className="mb-2 text-sm font-semibold">Humor, ansiedade e energia por sessão</h3><EvolutionChart notes={notes} /></section>
                <section><h3 className="mb-2 text-sm font-semibold">Temas mais trabalhados</h3><TagBars notes={notes} /></section>
                <section><h3 className="mb-1 text-sm font-semibold">Anotações por mês</h3><BarChart data={months} aLabel="Anotações" unit="" aClass="fill-brand-500" height={130} /></section>
              </div>
            ))}
          </div>
        </>
      )}
    </aside>
  )
}
