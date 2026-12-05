import { FileDown, X } from 'lucide-react'
import { useState } from 'react'
import { Spinner } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { todayISO } from '../config'
import { sleepCalc, type SleepLog } from './SleepTab'

// Exportar um resumo de saúde em PDF: a pessoa escolhe o período e o que entra
// (remédios, exames, sono, alimentação, água...). Monta uma página pronta para imprimir ou salvar em PDF.
const SECTIONS = [
  { key: 'perfil', label: 'Dados pessoais e histórico (anamnese)' },
  { key: 'remedios', label: 'Remédios que toma' },
  { key: 'exames', label: 'Resultados de exames' },
  { key: 'sono', label: 'Resumo do sono' },
  { key: 'alimentacao', label: 'Alimentação (calorias e nutrientes)' },
  { key: 'agua', label: 'Água' },
  { key: 'peso', label: 'Peso' },
  { key: 'treinos', label: 'Treinos' },
  { key: 'sintomas', label: 'Sintomas e diário de saúde' },
  { key: 'consultas', label: 'Consultas' },
] as const
type Key = (typeof SECTIONS)[number]['key']

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const br = (d: string | null | undefined) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '')
const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
const hm = (m: number) => `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, '0')}`
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const table = (head: string[], rows: (string | number | null | undefined)[][]) =>
  rows.length ? `<table><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>` : '<p class="m">Nada registrado no período.</p>'

export function HealthExport({ owner, name }: { owner: string; name?: string | null }) {
  const [open, setOpen] = useState(false)
  const [days, setDays] = useState(90)
  const [sel, setSel] = useState<Set<Key>>(new Set(['perfil', 'remedios', 'exames', 'sono']))
  const [busy, setBusy] = useState(false)
  const toggle = (k: Key) => setSel((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })

  async function build() {
    // Abre a janela já no toque (o celular bloqueia janela aberta depois de esperar).
    const w = window.open('', '_blank')
    if (!w) return
    w.document.write('<p style="font-family:sans-serif">Montando o relatório…</p>')
    setBusy(true)
    const today = todayISO(), from = addDays(today, -days)
    const q = (t: string) => supabase.from(t).select('*').eq('owner_id', owner)
    const parts: string[] = []
    try {
      if (sel.has('perfil')) {
        const [{ data: h }, { data: g }] = await Promise.all([q('health_profile').maybeSingle(), q('wellness_goals').maybeSingle()])
        const age = h?.birth_date ? Math.floor((Date.now() - new Date(h.birth_date).getTime()) / (365.25 * 864e5)) : null
        const fam = (h?.family_history ?? []).map((x: { condition: string; who: string }) => (x.who ? `${x.condition} (${x.who})` : x.condition))
        parts.push(`<h2>Dados pessoais e histórico</h2><ul>
          ${[age != null && `Idade: ${age} anos`, h?.sex && `Sexo: ${h.sex}`, (h?.height_cm ?? g?.height_cm) && `Altura: ${h?.height_cm ?? g?.height_cm} cm`,
            h?.conditions?.length && `Condições informadas: ${h.conditions.join(', ')}`, h?.allergies?.length && `Alergias/intolerâncias: ${h.allergies.join(', ')}`,
            h?.dietary_restrictions?.length && `Restrições alimentares: ${h.dietary_restrictions.join(', ')}`, fam.length && `Histórico familiar: ${fam.join(', ')}`]
            .filter(Boolean).map((x) => `<li>${esc(x)}</li>`).join('') || '<li>Sem anamnese preenchida.</li>'}</ul>`)
      }
      if (sel.has('remedios')) {
        const [{ data: meds }, { data: doses }] = await Promise.all([
          q('medications').or(`ended_on.is.null,ended_on.gte.${from}`).order('started_on', { ascending: false }),
          q('medication_doses').gte('taken_on', from),
        ])
        const adh = (id: string) => { const ds = (doses ?? []).filter((d) => d.medication_id === id); return ds.length ? `${ds.filter((d) => d.taken).length} de ${ds.length} dias marcados como tomado` : '' }
        parts.push(`<h2>Remédios</h2>${table(['Remédio', 'Dose', 'Frequência', 'Para quê', 'Desde', 'Até', 'Adesão (check no app)'],
          (meds ?? []).map((m) => [m.name, m.dose, m.frequency, m.reason, br(m.started_on), m.ended_on ? br(m.ended_on) : 'em uso', adh(m.id)]))}`)
      }
      if (sel.has('exames')) {
        const { data } = await supabase.from('lab_results').select('marker, value, value_text, unit, ref_low, ref_high, ref_text, flag, measured_on, lab_exams!inner(collected_on, title)')
          .eq('owner_id', owner).eq('is_previous', false).gte('lab_exams.collected_on', from).order('created_at', { ascending: false }).limit(500)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const rows = ((data ?? []) as any[]).map((r) => {
          const v = r.value != null ? Number(r.value) : null
          const out = ['alto', 'baixo', 'alterado'].includes(String(r.flag ?? '')) || (r.flag !== 'normal' && v != null && ((r.ref_low != null && v < r.ref_low) || (r.ref_high != null && v > r.ref_high)))
          return [br(r.lab_exams?.collected_on ?? r.measured_on), r.marker, `${v ?? r.value_text ?? ''} ${r.unit ?? ''}`, r.ref_text ?? [r.ref_low, r.ref_high].filter((x: unknown) => x != null).join(' a '), out ? '⚠ fora da referência' : '']
        })
        parts.push(`<h2>Resultados de exames</h2>${table(['Data', 'Exame', 'Resultado', 'Referência', ''], rows)}`)
      }
      if (sel.has('sono')) {
        const { data } = await q('sleep_logs').gte('night_of', from).order('night_of')
        const c = ((data ?? []) as SleepLog[]).map((l) => ({ l, ...sleepCalc(l) }))
        const qs = c.filter((x) => x.l.quality).map((x) => x.l.quality!)
        parts.push(`<h2>Sono</h2>${c.length ? `<p>${c.length} noites registradas · sono médio <b>${hm(avg(c.map((x) => x.asleep)))}</b> · eficiência ${Math.round(avg(c.map((x) => x.eff)))}% · ${Math.round(avg(c.filter((x) => x.l.latency_min != null).map((x) => x.l.latency_min!)))} min para dormir · ${avg(c.filter((x) => x.l.awakenings != null).map((x) => x.l.awakenings!)).toFixed(1)} despertares${qs.length ? ` · qualidade ${avg(qs).toFixed(1)}/5` : ''}${c.filter((x) => x.l.snoring).length ? ` · ronco/pausas em ${c.filter((x) => x.l.snoring).length} noites` : ''}</p>` : ''}${table(['Noite', 'Deitou', 'Acordou', 'Dormiu', 'Eficiência', 'Qualidade'], c.slice(-31).map((x) => [br(x.l.night_of), x.l.bed_time.slice(0, 5), x.l.wake_time.slice(0, 5), hm(x.asleep), `${x.eff}%`, x.l.quality ?? '']))}`)
      }
      if (sel.has('alimentacao') || sel.has('agua')) {
        const { data } = await q('food_logs').gte('logged_on', from)
        const byDay = new Map<string, { kcal: number; p: number; c: number; f: number; water: number; meals: number }>()
        for (const r of data ?? []) {
          const d = byDay.get(r.logged_on) ?? { kcal: 0, p: 0, c: 0, f: 0, water: 0, meals: 0 }
          if (r.kind === 'agua') d.water += Number(r.water_ml ?? 0)
          else { d.kcal += Number(r.kcal ?? 0); d.p += Number(r.protein_g ?? 0); d.c += Number(r.carbs_g ?? 0); d.f += Number(r.fat_g ?? 0); d.meals++ }
          byDay.set(r.logged_on, d)
        }
        const ds = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]))
        if (sel.has('alimentacao')) {
          const fd = ds.filter(([, d]) => d.meals)
          parts.push(`<h2>Alimentação</h2>${fd.length ? `<p>${fd.length} dias com refeições registradas · média por dia: <b>${Math.round(avg(fd.map(([, d]) => d.kcal)))} kcal</b>, proteína ${Math.round(avg(fd.map(([, d]) => d.p)))} g, carboidratos ${Math.round(avg(fd.map(([, d]) => d.c)))} g, gorduras ${Math.round(avg(fd.map(([, d]) => d.f)))} g (valores estimados)</p>` : ''}${table(['Dia', 'Refeições', 'kcal', 'Proteína (g)', 'Carboidratos (g)', 'Gorduras (g)'], fd.slice(-31).map(([k, d]) => [br(k), d.meals, Math.round(d.kcal), Math.round(d.p), Math.round(d.c), Math.round(d.f)]))}`)
        }
        if (sel.has('agua')) {
          const wd = ds.filter(([, d]) => d.water)
          parts.push(`<h2>Água</h2>${wd.length ? `<p>${wd.length} dias registrados · média de <b>${(avg(wd.map(([, d]) => d.water)) / 1000).toFixed(1)} L</b> por dia</p>` : ''}${table(['Dia', 'Água (ml)'], wd.slice(-31).map(([k, d]) => [br(k), d.water]))}`)
        }
      }
      if (sel.has('peso')) {
        const { data } = await q('body_weights').gte('measured_on', from).order('measured_on')
        parts.push(`<h2>Peso</h2>${table(['Data', 'Peso (kg)'], (data ?? []).map((r) => [br(r.measured_on), r.weight_kg]))}`)
      }
      if (sel.has('treinos')) {
        const { data } = await q('exercise_logs').gte('performed_on', from).order('performed_on')
        const rows = data ?? []
        parts.push(`<h2>Treinos</h2>${rows.length ? `<p>${new Set(rows.map((r) => r.performed_on)).size} dias de treino · ${Math.round(rows.reduce((a, r) => a + Number(r.duration_min ?? 0), 0))} min no total</p>` : ''}${table(['Dia', 'Atividade', 'Duração (min)', 'kcal'], rows.slice(-40).map((r) => [br(r.performed_on), r.activity, r.duration_min, r.kcal ? Math.round(r.kcal) : '']))}`)
      }
      if (sel.has('sintomas')) {
        const { data } = await q('health_entries').gte('occurred_on', from).order('occurred_on')
        parts.push(`<h2>Sintomas e diário de saúde</h2>${table(['Dia', 'Tipo', 'Descrição', 'Intensidade', 'Remédio'], (data ?? []).map((r) => [br(r.occurred_on), r.kind, r.description, r.intensity ?? '', [r.medication, r.dose].filter(Boolean).join(' ')]))}`)
      }
      if (sel.has('consultas')) {
        const { data } = await q('consultations').gte('consulted_on', from).order('consulted_on')
        parts.push(`<h2>Consultas</h2>${table(['Data', 'Especialidade', 'Profissional', 'Resumo'], (data ?? []).map((r) => [br(r.consulted_on), r.specialty, r.professional_name, r.summary]))}`)
      }
    } catch {
      parts.push('<p>Não foi possível carregar uma parte dos dados. Tente de novo.</p>')
    }
    setBusy(false)
    w.document.open()
    w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Resumo de saúde</title><style>
      body{font-family:system-ui,sans-serif;margin:24px;color:#222;font-size:13px}h1{margin:0 0 4px}h2{margin:22px 0 6px;font-size:16px;border-bottom:2px solid #8a14d9;padding-bottom:3px}
      table{border-collapse:collapse;width:100%;font-size:12px}td,th{border:1px solid #ccc;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f3eefc}.m{color:#777}small{color:#666}
      @media print{button{display:none}}</style></head><body>
      <button onclick="print()" style="float:right;padding:8px 14px;border-radius:10px;border:0;background:#8a14d9;color:#fff;font-weight:700">Salvar PDF / Imprimir</button>
      <h1>Resumo de saúde${name ? ` — ${esc(name)}` : ''}</h1><small>Período: ${br(from)} a ${br(today)} · gerado pela Mandys em ${br(today)}</small>
      ${parts.join('')}
      <p style="margin-top:24px"><small>Informações registradas pela própria pessoa no app. Não é laudo nem diagnóstico; valores de alimentação são estimados.</small></p>
      <script>setTimeout(()=>print(),400)</script></body></html>`)
    w.document.close()
    setOpen(false)
  }

  return (
    <>
      <button className="btn-outline w-full" onClick={() => setOpen(true)}><FileDown className="size-4" /> Exportar relatório em PDF</button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center" onClick={() => setOpen(false)}>
          <div className="card w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-lg font-semibold">O que vai no relatório?</h3>
              <button className="btn-ghost !p-1.5" onClick={() => setOpen(false)} aria-label="Fechar"><X className="size-5" /></button>
            </div>
            <div className="mb-3 flex gap-1.5">{[[30, '30 dias'], [90, '3 meses'], [180, '6 meses'], [365, '1 ano']].map(([d, l]) => (
              <button key={d} onClick={() => setDays(d as number)} className={`rounded-xl px-2.5 py-1 text-xs font-bold ${days === d ? 'bg-brand-500 text-white' : 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300'}`}>{l}</button>
            ))}</div>
            <ul className="space-y-1.5">{SECTIONS.map((s) => (
              <li key={s.key}><label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-600" checked={sel.has(s.key)} onChange={() => toggle(s.key)} /> {s.label}</label></li>
            ))}</ul>
            <div className="mt-2 flex gap-3 text-xs"><button className="text-brand-700 underline" onClick={() => setSel(new Set(SECTIONS.map((s) => s.key)))}>Marcar tudo</button><button className="text-stone-500 underline" onClick={() => setSel(new Set())}>Limpar</button></div>
            <button className="btn-primary mt-4 w-full !py-3" disabled={busy || sel.size === 0} onClick={() => void build()}>{busy && <Spinner />} Gerar PDF</button>
            <p className="mt-2 text-center text-[11px] text-stone-500">Abre uma página pronta: toque em "Salvar PDF / Imprimir" para guardar ou enviar ao seu médico.</p>
          </div>
        </div>
      )}
    </>
  )
}
