import { Scale, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { errorMessage, supabase } from '../../lib/supabase'
import { todayISO } from '../config'
import { fetchGoals } from './charts'

interface W { id: string; measured_on: string; weight_kg: number; notes: string | null }
const br = (iso: string) => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(2, 4)
const kg = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })

/** Peso: um histórico só para Saúde, Nutrição e Exercícios. O mais recente vira o peso das metas. */
export function WeightCard({ owner, readOnly, compact = false }: { owner: string; readOnly: boolean; compact?: boolean }) {
  const [rows, setRows] = useState<W[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [val, setVal] = useState('')
  const [day, setDay] = useState(todayISO())
  const [err, setErr] = useState('')
  const load = useCallback(async () => {
    const { data } = await supabase.from('body_weights').select('id, measured_on, weight_kg, notes').eq('owner_id', owner)
      .order('measured_on', { ascending: false }).order('created_at', { ascending: false }).limit(60)
    setRows((data ?? []) as W[])
  }, [owner])
  useEffect(() => { void load() }, [load])

  async function save() {
    const n = Number(val.replace(',', '.'))
    if (!Number.isFinite(n) || n < 20 || n > 400) { setErr('Digite um peso entre 20 e 400 kg.'); return }
    const { error } = await supabase.from('body_weights').insert({ owner_id: owner, measured_on: day, weight_kg: Math.round(n * 10) / 10 })
    if (error) { setErr(errorMessage(error)); return }
    setVal(''); setAdding(false); setErr('')
    await load(); void fetchGoals(owner)
  }
  async function remove(w: W) {
    if (!confirm(`Apagar o peso de ${br(w.measured_on)}?`)) return
    await supabase.from('body_weights').delete().eq('id', w.id)
    await load(); void fetchGoals(owner)
  }

  if (rows === null) return null
  const last = rows[0]
  const old = rows.find((r) => r.measured_on <= new Date(Date.now() - 28 * 864e5).toISOString().slice(0, 10))
  const delta = last && old ? Math.round((last.weight_kg - old.weight_kg) * 10) / 10 : null
  const pts = [...rows].slice(0, 20).reverse()
  const min = Math.min(...pts.map((p) => p.weight_kg)), max = Math.max(...pts.map((p) => p.weight_kg))
  const path = pts.length > 1 ? pts.map((p, i) => `${(i / (pts.length - 1)) * 100},${max === min ? 15 : 28 - ((p.weight_kg - min) / (max - min)) * 26}`).join(' ') : ''

  return (
    <section className="card">
      <div className="flex items-center gap-2">
        <Scale className="size-5 text-brand-600" />
        <h3 className="flex-1 text-sm font-semibold">Peso</h3>
        {!readOnly && !adding && <button className="btn-outline !px-2.5 !py-1 text-xs" onClick={() => setAdding(true)}>+ Registrar peso</button>}
      </div>
      {last ? (
        <div className="mt-2 flex items-end gap-3">
          <div><span className="font-display text-3xl font-bold">{kg(last.weight_kg)}</span> <span className="text-sm text-stone-500">kg</span>
            <div className="text-xs text-stone-500">em {br(last.measured_on)}{delta !== null && delta !== 0 && <> · <b className={delta < 0 ? 'text-emerald-600' : 'text-amber-600'}>{delta > 0 ? '+' : ''}{kg(delta)} kg</b> em ~1 mês</>}</div></div>
          {path && <svg viewBox="0 0 100 30" className="h-10 flex-1" preserveAspectRatio="none"><polyline points={path} fill="none" strokeWidth="2" vectorEffect="non-scaling-stroke" className="stroke-brand-500" /></svg>}
        </div>
      ) : <p className="mt-2 text-sm text-stone-500">{readOnly ? 'Nenhum peso registrado.' : 'Registre seu peso: ele vale para Saúde, Nutrição e Exercícios (e entra nas contas de calorias).'}</p>}
      {adding && (
        <div className="mt-3 grid grid-cols-2 items-end gap-2">
          <label className="block"><span className="text-xs text-stone-500">Peso (kg)</span><input className="input mt-1 min-w-0" inputMode="decimal" autoFocus value={val} onChange={(e) => setVal(e.target.value.replace(/[^\d,.]/g, ''))} placeholder="ex.: 72,5" onKeyDown={(e) => { if (e.key === 'Enter') void save() }} /></label>
          <label className="block"><span className="text-xs text-stone-500">Data</span><input type="date" className="input mt-1 min-w-0" value={day} max={todayISO()} onChange={(e) => setDay(e.target.value)} /></label>
          <div className="col-span-2 flex justify-end gap-2"><button className="btn-ghost !px-3 text-sm" onClick={() => { setAdding(false); setErr('') }}>Cancelar</button><button className="btn-primary !px-4 text-sm" onClick={() => void save()}>Salvar peso</button></div>
        </div>
      )}
      {err && <p className="mt-1 text-xs text-rose-600">{err}</p>}
      {!compact && rows.length > 1 && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-xs text-stone-500">Histórico ({rows.length})</summary>
          <ul className="mt-1 divide-y divide-stone-100 dark:divide-stone-800">
            {rows.map((r) => (
              <li key={r.id} className="flex items-center gap-2 py-1">
                <span className="w-16 text-xs tabular-nums text-stone-500">{br(r.measured_on)}</span>
                <span className="flex-1 font-medium tabular-nums">{kg(r.weight_kg)} kg</span>
                {r.notes && <span className="text-[11px] text-stone-400">{r.notes}</span>}
                {!readOnly && <button className="btn-ghost !p-1" onClick={() => void remove(r)} aria-label="Apagar"><Trash2 className="size-3.5" /></button>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
