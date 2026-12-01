import { ChevronDown, HeartPulse, Pencil, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { errorMessage, supabase } from '../../lib/supabase'
import { todayISO } from '../config'
import { fetchGoals } from './charts'

export interface HealthProfile {
  owner_id: string; birth_date: string | null; sex: 'feminino' | 'masculino' | null; height_cm: number | null
  conditions: string[]; family_history: { condition: string; who: string }[]; allergies: string[]; dietary_restrictions: string[]
  habits: { fuma?: string; alcool?: string; sono_horas?: number }; notes: string | null
}

const FAMILY = ['Diabetes', 'Pressão alta', 'Infarto ou doença do coração', 'AVC (derrame)', 'Colesterol alto', 'Câncer', 'Obesidade',
  'Doença dos rins', 'Tireoide', 'Alzheimer ou demência', 'Depressão ou ansiedade', 'Osteoporose', 'Doença celíaca']
const RESTRICTIONS = ['Vegetariano', 'Vegano', 'Sem lactose', 'Sem glúten', 'Low carb', 'Sem açúcar', 'Sem carne vermelha']

export function useHealthProfile(owner: string) {
  const [p, setP] = useState<HealthProfile | null | undefined>(undefined)
  const [weight, setWeight] = useState<number | null>(null)
  const load = useCallback(async () => {
    const [a, w] = await Promise.all([
      supabase.from('health_profile').select('*').eq('owner_id', owner).maybeSingle(),
      supabase.from('body_weights').select('weight_kg').eq('owner_id', owner).order('measured_on', { ascending: false }).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    ])
    setP((a.data ?? null) as HealthProfile | null)
    setWeight(w.data ? Number(w.data.weight_kg) : null)
  }, [owner])
  useEffect(() => { void load() }, [load])
  return { profile: p, weight, reload: load }
}

const age = (d: string | null) => {
  if (!d) return null
  const b = new Date(`${d}T12:00:00`), n = new Date()
  return n.getFullYear() - b.getFullYear() - (n < new Date(n.getFullYear(), b.getMonth(), b.getDate()) ? 1 : 0)
}

function Chips({ value, onChange, options, placeholder }: { value: string[]; onChange: (v: string[]) => void; options?: string[]; placeholder: string }) {
  const [t, setT] = useState('')
  const add = () => { const v = t.trim(); if (v && !value.includes(v)) onChange([...value, v]); setT('') }
  return (
    <div>
      <div className="flex flex-wrap gap-1">
        {(options ?? []).map((o) => {
          const on = value.includes(o)
          return <button key={o} type="button" onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}
            className={`badge border !px-2.5 !py-1 ${on ? 'border-brand-500 bg-brand-100 text-brand-800' : 'border-stone-300 text-stone-600'}`}>{o}</button>
        })}
        {value.filter((v) => !(options ?? []).includes(v)).map((v) => (
          <span key={v} className="badge border border-brand-500 bg-brand-100 !px-2.5 !py-1 text-brand-800">{v}
            <button type="button" aria-label={`Tirar ${v}`} onClick={() => onChange(value.filter((x) => x !== v))}><X className="size-3" /></button></span>
        ))}
      </div>
      <div className="mt-1.5 flex gap-1.5">
        <input className="input !py-1.5 text-sm" value={t} placeholder={placeholder} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} />
        <button type="button" className="btn-outline !px-3 !py-1.5 text-sm" onClick={add}>Pôr</button>
      </div>
    </div>
  )
}

/** Formulário da anamnese (dados básicos + histórico). Vale para Saúde, Nutrição, Exercícios e profissionais autorizados. */
export function HealthProfileForm({ owner, profile, weight, onDone, basicsOnly = false }: {
  owner: string; profile: HealthProfile | null; weight: number | null; onDone: (saved: boolean) => void; basicsOnly?: boolean
}) {
  const [f, setF] = useState(() => ({
    birth_date: profile?.birth_date ?? '', sex: profile?.sex ?? '', height: profile?.height_cm ? String(profile.height_cm) : '',
    weight: weight ? String(weight).replace('.', ',') : '',
    conditions: profile?.conditions ?? [], family: profile?.family_history ?? [], allergies: profile?.allergies ?? [],
    restrictions: profile?.dietary_restrictions ?? [], fuma: profile?.habits?.fuma ?? '', alcool: profile?.habits?.alcool ?? '',
    sono: profile?.habits?.sono_horas ? String(profile.habits.sono_horas) : '', notes: profile?.notes ?? '',
  }))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const famOn = (c: string) => f.family.find((x) => x.condition === c)

  async function save() {
    setErr('')
    const h = f.height ? Number(f.height.replace(',', '.')) : null
    const w = f.weight ? Number(f.weight.replace(',', '.')) : null
    if (h != null && (!Number.isFinite(h) || h < 50 || h > 250)) return setErr('Altura em centímetros, entre 50 e 250 (ex.: 165).')
    if (w != null && (!Number.isFinite(w) || w < 20 || w > 400)) return setErr('Peso em kg, entre 20 e 400 (ex.: 72,5).')
    if (f.birth_date && (f.birth_date < '1900-01-01' || f.birth_date > todayISO())) return setErr('Data de nascimento inválida.')
    setBusy(true)
    const row = {
      owner_id: owner, birth_date: f.birth_date || null, sex: f.sex || null, height_cm: h,
      ...(basicsOnly ? {} : {
        conditions: f.conditions, family_history: f.family.filter((x) => x.condition), allergies: f.allergies, dietary_restrictions: f.restrictions,
        habits: { ...(f.fuma ? { fuma: f.fuma } : {}), ...(f.alcool ? { alcool: f.alcool } : {}), ...(f.sono ? { sono_horas: Number(f.sono) } : {}) },
        notes: f.notes || null,
      }),
    }
    const { error } = await supabase.from('health_profile').upsert(row)
    if (!error && w != null && w !== weight) {
      const r = await supabase.from('body_weights').insert({ owner_id: owner, weight_kg: Math.round(w * 10) / 10 })
      if (r.error) { setBusy(false); return setErr(errorMessage(r.error)) }
    }
    setBusy(false)
    if (error) return setErr(errorMessage(error))
    void fetchGoals(owner)
    onDone(true)
  }

  const lbl = 'text-xs font-semibold text-stone-600 dark:text-stone-300'
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <label className="col-span-2 block sm:col-span-1"><span className={lbl}>Data de nascimento</span><input type="date" className="input mt-0.5" value={f.birth_date} max={todayISO()} onChange={(e) => setF({ ...f, birth_date: e.target.value })} /></label>
        <label className="col-span-2 block sm:col-span-1"><span className={lbl}>Sexo (para as contas de calorias)</span>
          <select className="input mt-0.5" value={f.sex} onChange={(e) => setF({ ...f, sex: e.target.value as HealthProfile['sex'] & string })}>
            <option value="">—</option><option value="feminino">Feminino</option><option value="masculino">Masculino</option>
          </select></label>
        <label className="block"><span className={lbl}>Altura (cm)</span><input className="input mt-0.5" inputMode="numeric" value={f.height} placeholder="165" onChange={(e) => setF({ ...f, height: e.target.value.replace(/[^\d,.]/g, '') })} /></label>
        <label className="block"><span className={lbl}>Peso atual (kg)</span><input className="input mt-0.5" inputMode="decimal" value={f.weight} placeholder="72,5" onChange={(e) => setF({ ...f, weight: e.target.value.replace(/[^\d,.]/g, '') })} /></label>
      </div>
      {!basicsOnly && (
        <>
          <div>
            <div className={lbl}>Doenças na família (predisposições)</div>
            <p className="mb-1 text-[11px] text-stone-500">Marque e diga quem (pai, mãe, avós, irmãos). Isso orienta dieta e exercícios.</p>
            <div className="space-y-1">
              {[...FAMILY, ...f.family.map((x) => x.condition).filter((c) => !FAMILY.includes(c))].map((c) => {
                const on = famOn(c)
                return (
                  <div key={c} className="flex items-center gap-2">
                    <label className="flex min-w-0 flex-1 items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-600" checked={!!on}
                      onChange={() => setF({ ...f, family: on ? f.family.filter((x) => x.condition !== c) : [...f.family, { condition: c, who: '' }] })} /> <span className="truncate">{c}</span></label>
                    {on && <input className="input !w-32 !py-1 text-sm" placeholder="quem?" value={on.who} onChange={(e) => setF({ ...f, family: f.family.map((x) => (x.condition === c ? { ...x, who: e.target.value } : x)) })} />}
                  </div>
                )
              })}
              <Chips value={[]} placeholder="Outra doença na família…" onChange={(v) => v[0] && setF({ ...f, family: [...f.family, { condition: v[0], who: '' }] })} />
            </div>
          </div>
          <div><div className={lbl}>Suas condições de saúde</div><Chips value={f.conditions} onChange={(v) => setF({ ...f, conditions: v })} placeholder="Ex.: hipotireoidismo, asma…" /></div>
          <div><div className={lbl}>Alergias e intolerâncias</div><Chips value={f.allergies} onChange={(v) => setF({ ...f, allergies: v })} placeholder="Ex.: amendoim, dipirona…" /></div>
          <div><div className={lbl}>Restrições ou escolhas alimentares</div><Chips value={f.restrictions} options={RESTRICTIONS} onChange={(v) => setF({ ...f, restrictions: v })} placeholder="Outra…" /></div>
          <div className="grid grid-cols-3 gap-2">
            <label className="block"><span className={lbl}>Fuma?</span><select className="input mt-0.5 !px-2" value={f.fuma} onChange={(e) => setF({ ...f, fuma: e.target.value })}><option value="">—</option><option>Não</option><option>Parou</option><option>Sim</option></select></label>
            <label className="block"><span className={lbl}>Álcool</span><select className="input mt-0.5 !px-2" value={f.alcool} onChange={(e) => setF({ ...f, alcool: e.target.value })}><option value="">—</option><option>Não bebe</option><option>Às vezes</option><option>Toda semana</option><option>Todo dia</option></select></label>
            <label className="block"><span className={lbl}>Sono (h)</span><input className="input mt-0.5" inputMode="numeric" value={f.sono} placeholder="7" onChange={(e) => setF({ ...f, sono: e.target.value.replace(/\D/g, '').slice(0, 2) })} /></label>
          </div>
          <label className="block"><span className={lbl}>Observações</span><textarea className="input mt-0.5" rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
        </>
      )}
      {err && <p className="text-sm text-rose-600">{err}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={() => onDone(false)}>{basicsOnly ? 'Agora não' : 'Cancelar'}</button>
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>Salvar</button>
      </div>
    </div>
  )
}

/** Cartão "Minha anamnese": resumo + editar. Usado em Saúde, Nutrição e Exercícios. */
export function HealthProfileCard({ owner, readOnly, compact = false }: { owner: string; readOnly: boolean; compact?: boolean }) {
  const { profile: p, weight, reload } = useHealthProfile(owner)
  const [edit, setEdit] = useState(false)
  // Fechada por padrão para não ocupar a tela; toque no título abre.
  const [open, setOpen] = useState(false)
  if (p === undefined) return null
  const a = age(p?.birth_date ?? null)
  const basics = [a != null && `${a} anos`, p?.sex, p?.height_cm && `${String(p.height_cm).replace('.', ',')} cm`, weight && `${String(weight).replace('.', ',')} kg`].filter(Boolean).join(' · ')
  const fam = (p?.family_history ?? []).map((x) => (x.who ? `${x.condition} (${x.who})` : x.condition))
  const expanded = open || edit
  return (
    <section className="card !py-3">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={expanded} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <HeartPulse className="size-5 shrink-0 text-rose-500" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Minha anamnese</span>
            {!expanded && <span className="block truncate text-xs text-stone-500">{basics || (readOnly ? 'Não preenchida' : 'Toque para preencher')}</span>}
          </span>
          <ChevronDown className={`size-4 shrink-0 text-stone-400 transition ${expanded ? 'rotate-180' : ''}`} />
        </button>
        {expanded && !readOnly && !edit && (compact
          ? <Link to="/app/saude?aba=resumo" className="btn-ghost !px-2 !py-1 text-xs"><Pencil className="size-3.5" /> Editar</Link>
          : <button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => setEdit(true)}><Pencil className="size-3.5" /> {p ? 'Editar' : 'Preencher'}</button>)}
      </div>
      {expanded && (edit ? <div className="mt-3"><HealthProfileForm owner={owner} profile={p} weight={weight} onDone={(s) => { setEdit(false); if (s) void reload() }} /></div> : (
        <div className="mt-2 space-y-0.5 text-sm">
          <p className="text-xs text-stone-500">Vale para todos os módulos.</p>
          <div>{basics || <span className="text-stone-500">{readOnly ? 'Não preenchida.' : 'Preencha nascimento, altura e peso: valem para as contas de dieta e exercícios.'}</span>}</div>
          {fam.length > 0 && <div><span className="text-stone-500">Família:</span> {fam.join(', ')}</div>}
          {!compact && (p?.conditions?.length ?? 0) > 0 && <div><span className="text-stone-500">Condições:</span> {p!.conditions.join(', ')}</div>}
          {(p?.allergies?.length ?? 0) > 0 && <div><span className="text-stone-500">Alergias:</span> {p!.allergies.join(', ')}</div>}
          {(p?.dietary_restrictions?.length ?? 0) > 0 && <div><span className="text-stone-500">Alimentação:</span> {p!.dietary_restrictions.join(', ')}</div>}
        </div>
      ))}
    </section>
  )
}

/** Na primeira vez, pede nascimento, sexo, altura e peso (valem para tudo). Aparece só na tela inicial. */
export function BasicsPrompt() {
  const { session } = useAuth()
  const loc = useLocation()
  const owner = session?.user.id ?? ''
  const { profile, weight, reload } = useHealthProfile(owner)
  const [closed, setClosed] = useState(() => { try { return sessionStorage.getItem('basics-later') === '1' } catch { return false } })
  if (!owner || loc.pathname !== '/app' || closed || profile === undefined) return null
  const missing = !profile?.birth_date || !profile?.sex || !profile?.height_cm || !weight
  if (!missing) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center">
      <div className="card max-h-[90dvh] w-full max-w-md overflow-y-auto">
        <h2 className="text-lg font-bold">Seus dados básicos</h2>
        <p className="mb-3 text-sm text-stone-500">Preencha uma vez: valem para Saúde, Nutrição e Exercícios (calorias, metas e sugestões). O peso você atualiza quando quiser.</p>
        <HealthProfileForm owner={owner} profile={profile} weight={weight} basicsOnly
          onDone={(s) => { if (s) void reload(); else { setClosed(true); try { sessionStorage.setItem('basics-later', '1') } catch { /* ok */ } } }} />
      </div>
    </div>
  )
}
