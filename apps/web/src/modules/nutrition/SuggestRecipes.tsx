import { CalendarPlus, Check, Dices, Sparkles, X } from 'lucide-react'
import { useState } from 'react'
import { Spinner } from '../../components/ui'
import { callFunction, errorMessage, supabase } from '../../lib/supabase'
import { todayISO } from '../config'
import { MEAL_LABEL, UNIT_LABEL, fmtNum, type MealType } from './NutritionPage'

interface Suggestion {
  title: string; meal_types: MealType[]; servings: number; prep_minutes: number | null
  kcal_per_serving: number; protein_g_per_serving: number; why: string
  ingredients: { name: string; quantity: number | null; unit: string }[]; instructions: string
}
const PERIODS: { key: MealType | 'todas'; label: string }[] = [
  { key: 'todas', label: 'Dia todo' }, { key: 'cafe', label: 'Manhã' }, { key: 'almoco', label: 'Almoço' },
  { key: 'lanche', label: 'Tarde' }, { key: 'jantar', label: 'Noite' },
]
const TIPOS: { key: string; label: string }[] = [
  { key: 'bolo', label: '🎂 Bolo' }, { key: 'cafe', label: '☕ Café' }, { key: 'almoco', label: '🍛 Almoço' },
  { key: 'lanche', label: '🥪 Lanche' }, { key: 'janta', label: '🍲 Janta' }, { key: 'doce', label: '🍓 Docinho' }, { key: 'qualquer', label: '🎲 Tanto faz' },
]
const DAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const mondayOf = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`); return addDays(iso, -((d.getUTCDay() + 6) % 7)) }

async function saveRecipe(s: Suggestion): Promise<string> {
  const { data, error } = await supabase.from('recipes').insert({
    title: s.title, meal_types: s.meal_types, servings: s.servings, prep_minutes: s.prep_minutes,
    instructions: s.instructions || null, source_note: `Sugestão do assistente · ~${fmtNum(s.kcal_per_serving)} kcal por porção`,
  }).select('id').single()
  if (error) throw error
  const { error: e2 } = await supabase.from('recipe_ingredients').insert(s.ingredients.map((i, k) => ({ ...i, position: k, recipe_id: data.id })))
  if (e2) throw e2
  return data.id as string
}

/** Sugestões de receitas saudáveis (com base na anamnese e nas metas): escolher, salvar e distribuir na semana. */
export function SuggestRecipes({ onClose, onSaved, surprise = false }: { onClose: () => void; onSaved: () => void; surprise?: boolean }) {
  const [tipo, setTipo] = useState('qualquer')
  const [sentindo, setSentindo] = useState('')
  const [period, setPeriod] = useState<MealType | 'todas'>('todas')
  const [list, setList] = useState<Suggestion[] | null>(null)
  const [picked, setPicked] = useState<number[]>([])
  const [open, setOpen] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState('')
  const [week, setWeek] = useState(() => mondayOf(todayISO()))
  const [days, setDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6])

  async function suggest() {
    setBusy(true); setErr(''); setDone(''); setPicked([])
    if (surprise) setList(null)
    const { data, error } = await callFunction('diet-suggest', surprise ? { mode: 'sorteio', tipo, sentindo } : { mode: 'receitas', meal: period })
    setBusy(false)
    if (error) return setErr(error)
    setList(((data as { recipes?: Suggestion[] })?.recipes ?? []))
  }

  async function save(plan: boolean) {
    if (!list || !picked.length) return
    setBusy(true); setErr('')
    try {
      const chosen = picked.map((i) => list[i])
      const ids: { id: string; meals: MealType[] }[] = []
      for (const s of chosen) ids.push({ id: await saveRecipe(s), meals: s.meal_types })
      let placed = 0
      if (plan) {
        // Distribui na semana: para cada dia e refeição, alterna as receitas escolhidas; não mexe no que já está no cardápio.
        const { data: existing } = await supabase.from('meal_plan_items').select('plan_date, meal_type').gte('plan_date', week).lte('plan_date', addDays(week, 6))
        const taken = new Set((existing ?? []).map((x) => `${x.plan_date}|${x.meal_type}`))
        const rows: { plan_date: string; meal_type: MealType; recipe_id: string; servings: number }[] = []
        const counter: Record<string, number> = {}
        for (const d of days) {
          const date = addDays(week, d)
          for (const meal of ['cafe', 'almoco', 'lanche', 'jantar'] as MealType[]) {
            const opts = ids.filter((x) => x.meals.includes(meal))
            if (!opts.length || taken.has(`${date}|${meal}`)) continue
            const n = counter[meal] ?? 0
            rows.push({ plan_date: date, meal_type: meal, recipe_id: opts[n % opts.length].id, servings: 1 })
            counter[meal] = n + 1
          }
        }
        if (rows.length) { const { error } = await supabase.from('meal_plan_items').insert(rows); if (error) throw error }
        placed = rows.length
      }
      setDone(plan ? `${chosen.length} receita(s) salva(s) e ${placed} refeição(ões) colocadas na semana. Veja na aba Semana.` : `${chosen.length} receita(s) salva(s) nas suas receitas.`)
      setPicked([]); onSaved()
    } catch (e) { setErr(errorMessage(e as Error)) } finally { setBusy(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-2 sm:items-center" onClick={onClose}>
      <div className="card max-h-[92dvh] w-full max-w-2xl overflow-y-auto !p-4" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-center gap-2">{surprise ? <Dices className="size-5 text-brand-600" /> : <Sparkles className="size-5 text-brand-600" />}<h2 className="flex-1 text-lg font-bold">{surprise ? 'Tá sem ideia? Te ajudo!' : 'Receitas saudáveis para você'}</h2>
          <button className="btn-ghost !p-1.5" onClick={onClose} aria-label="Fechar"><X className="size-5" /></button></div>
        {surprise ? (
          <div className="mb-3 space-y-3">
            <div>
              <p className="mb-1.5 text-sm font-medium">O que você quer fazer?</p>
              <div className="flex flex-wrap gap-1.5">
                {TIPOS.map((t) => <button key={t.key} onClick={() => setTipo(t.key)} className={`badge border-2 !px-3 !py-1.5 text-sm ${tipo === t.key ? 'border-brand-500 bg-brand-100 text-brand-800' : 'border-stone-300 text-stone-600'}`}>{t.label}</button>)}
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium" htmlFor="sentindo">Ou me conta como você está, ou do que tem vontade <span className="font-normal text-stone-500">(opcional)</span></label>
              <textarea id="sentindo" className="input min-h-[64px]" maxLength={300} value={sentindo} onChange={(e) => setSentindo(e.target.value)}
                placeholder="Ex.: tô cansada e quero algo quentinho; tô com vontade de chocolate; tenho frango e abobrinha na geladeira" />
            </div>
            <button className="btn-primary w-full !py-3 text-base" disabled={busy} onClick={() => void suggest()}>
              <Dices className={`size-5 ${busy ? 'animate-spin' : ''}`} /> {busy ? 'Sorteando…' : list ? 'Sortear de novo' : 'Sortear 3 receitas'}
            </button>
            <p className="text-xs text-stone-500">As receitas respeitam suas alergias, restrições e metas. Toque numa receita para ver ingredientes e preparo; marque as que quiser guardar.</p>
          </div>
        ) : (
        <>
        <p className="mb-3 text-sm text-stone-500">Sugestões feitas com base nas suas metas e na sua anamnese (alergias, restrições e doenças na família). Escolha as que gostar.</p>
        <div className="mb-3 flex flex-wrap gap-1">
          {PERIODS.map((p) => <button key={p.key} onClick={() => setPeriod(p.key)} className={`badge border !px-3 !py-1.5 ${period === p.key ? 'border-brand-500 bg-brand-100 text-brand-800' : 'border-stone-300 text-stone-600'}`}>{p.label}</button>)}
          <button className="btn-primary ml-auto !py-1.5 text-sm" disabled={busy} onClick={() => void suggest()}>{busy && !list ? <Spinner /> : <Sparkles className="size-4" />} {list ? 'Sugerir outras' : 'Sugerir'}</button>
        </div>
        </>
        )}
        {err && <p className="mb-2 text-sm text-rose-600">{err}</p>}
        {done && <p className="mb-2 text-sm text-emerald-700">{done}</p>}
        {busy && !list && <p className="text-sm text-stone-500">{surprise ? 'Mexendo as panelas… (uns 10 segundos)' : 'Pensando em receitas para você… (leva uns 20 segundos)'}</p>}
        {list && list.length === 0 && <p className="text-sm text-stone-500">Não veio nenhuma sugestão. Tente de novo.</p>}
        <div className="space-y-2">
          {list?.map((s, i) => {
            const on = picked.includes(i)
            return (
              <div key={i} className={`rounded-2xl border-2 p-3 ${on ? 'border-brand-500 bg-brand-50/60 dark:bg-brand-900/20' : 'border-stone-200 dark:border-stone-700'}`}>
                <div className="flex items-start gap-2">
                  <button aria-label={on ? 'Desmarcar' : 'Escolher'} onClick={() => setPicked(on ? picked.filter((x) => x !== i) : [...picked, i])}
                    className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg border-2 ${on ? 'border-brand-500 bg-brand-500 text-white' : 'border-stone-300'}`}>{on && <Check className="size-4" />}</button>
                  <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(open === i ? null : i)}>
                    <div className="font-semibold">{s.title}</div>
                    <div className="text-xs text-stone-500">{s.meal_types.map((m) => MEAL_LABEL[m]).join(' · ')} · ~{fmtNum(s.kcal_per_serving)} kcal e {fmtNum(s.protein_g_per_serving)} g de proteína por porção{s.prep_minutes ? ` · ${s.prep_minutes} min` : ''}</div>
                    {s.why && <div className="mt-0.5 text-xs text-brand-800 dark:text-brand-200">{s.why}</div>}
                  </button>
                </div>
                {open === i && (
                  <div className="mt-2 pl-8 text-sm">
                    <ul className="list-disc pl-4">{s.ingredients.map((g, k) => <li key={k}>{g.quantity != null ? `${fmtNum(g.quantity)} ${UNIT_LABEL[g.unit] ?? g.unit} ` : g.unit === 'a_gosto' ? 'a gosto: ' : ''}{g.name}</li>)}</ul>
                    <p className="mt-2 whitespace-pre-wrap text-stone-600 dark:text-stone-300">{s.instructions}</p>
                  </div>
                )}
              </div>
            )
          })}
        </div>
        {list && list.length > 0 && (
          <div className="sticky bottom-0 mt-3 space-y-2 rounded-2xl border-2 border-stone-200 bg-white p-3 dark:border-stone-700 dark:bg-[#211a3d]">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold">Organizar a semana de</span>
              <input type="date" className="input !w-auto !py-1" value={week} onChange={(e) => e.target.value && setWeek(mondayOf(e.target.value))} />
              <div className="flex flex-wrap gap-1">{DAYS.map((d, k) => {
                const on = days.includes(k)
                return <button key={d} onClick={() => setDays(on ? days.filter((x) => x !== k) : [...days, k].sort())} className={`badge border ${on ? 'border-brand-500 bg-brand-100 text-brand-800' : 'border-stone-300 text-stone-500'}`}>{d}</button>
              })}</div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button className="btn-outline !py-2 text-sm" disabled={busy || !picked.length} onClick={() => void save(false)}>Só salvar ({picked.length})</button>
              <button className="btn-primary !py-2 text-sm" disabled={busy || !picked.length || !days.length} onClick={() => void save(true)}><CalendarPlus className="size-4" /> Salvar e montar a semana</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
