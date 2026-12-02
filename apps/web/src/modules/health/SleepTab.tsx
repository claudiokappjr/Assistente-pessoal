import { ChevronDown, Moon, Pencil, Printer, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Spinner } from '../../components/ui'
import { errorMessage, supabase } from '../../lib/supabase'
import { BarChart } from '../wellness/charts'
import { todayISO } from '../config'

// Diário do sono no modelo usado em consultório: horários + tempo para pegar no sono + despertares
// + o que pode atrapalhar. O app calcula horas dormidas e eficiência e monta o relatório (sem IA).
export interface SleepLog {
  id: string; night_of: string; bed_time: string; try_sleep_time: string | null; latency_min: number | null
  awakenings: number | null; waso_min: number | null; wake_time: string; out_of_bed_time: string | null
  quality: number | null; rested: number | null; nap_min: number | null
  caffeine_late: boolean | null; alcohol: boolean | null; screens: boolean | null; heavy_meal: boolean | null
  exercise: boolean | null; stress: boolean | null; snoring: boolean | null; nightmares: boolean | null
  sleep_aid: string | null; notes: string | null
}
type Flag = 'caffeine_late' | 'alcohol' | 'screens' | 'heavy_meal' | 'exercise' | 'stress' | 'snoring' | 'nightmares'
const FLAGS: { key: Flag; label: string; emoji: string }[] = [
  { key: 'caffeine_late', label: 'Café ou energético depois das 16h', emoji: '☕' },
  { key: 'alcohol', label: 'Bebida alcoólica', emoji: '🍷' },
  { key: 'screens', label: 'Celular ou TV na cama', emoji: '📱' },
  { key: 'heavy_meal', label: 'Jantar pesado ou tarde', emoji: '🍝' },
  { key: 'exercise', label: 'Fez exercício no dia', emoji: '🏃' },
  { key: 'stress', label: 'Dia estressante / preocupação', emoji: '😟' },
  { key: 'snoring', label: 'Ronco ou pausas na respiração', emoji: '😮‍💨' },
  { key: 'nightmares', label: 'Pesadelos', emoji: '🌩️' },
]
const FACES = ['😫', '😕', '😐', '🙂', '😴']
const LATENCY = [[5, 'Na hora'], [15, '~15 min'], [30, '~30 min'], [60, '~1 h'], [90, 'Mais de 1 h']] as const

const toMin = (t: string | null | undefined) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null)
const hm = (m: number) => `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, '0')}`
const br = (d: string) => d.split('-').reverse().slice(0, 2).join('/')
const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }

/** Horários da noite numa linha contínua (minutos desde o meio-dia do dia em que deitou). */
export function sleepCalc(l: SleepLog) {
  const fix = (m: number | null, after: number) => { if (m == null) return null; let v = m < 12 * 60 ? m + 1440 : m; while (v < after) v += 1440; return v }
  const bed = fix(toMin(l.bed_time), 0)!
  const tryS = fix(toMin(l.try_sleep_time), bed) ?? bed
  const wake = fix(toMin(l.wake_time), tryS)!
  const out = fix(toMin(l.out_of_bed_time), wake) ?? wake
  const inBed = out - bed
  const asleep = Math.max(0, wake - tryS - (l.latency_min ?? 0) - (l.waso_min ?? 0))
  return { bed, inBed, asleep, eff: inBed > 0 ? Math.min(100, Math.round((asleep / inBed) * 100)) : 0 }
}

export function SleepTab({ owner, readOnly }: { owner: string; readOnly: boolean }) {
  const [logs, setLogs] = useState<SleepLog[] | null>(null)
  const [editing, setEditing] = useState<SleepLog | 'new' | null>(null)
  const load = useCallback(async () => {
    const { data } = await supabase.from('sleep_logs').select('*').eq('owner_id', owner).order('night_of', { ascending: false }).limit(400)
    setLogs((data ?? []) as SleepLog[])
  }, [owner])
  useEffect(() => { void load() }, [load])

  if (logs === null) return <Spinner className="size-6" />
  const lastNight = addDays(todayISO(), -1)
  const hasLast = logs.some((l) => l.night_of === lastNight)
  return (
    <div className="space-y-5">
      {!readOnly && (editing || !hasLast) && (
        <SleepForm key={editing && editing !== 'new' ? editing.id : 'novo'} owner={owner} log={editing && editing !== 'new' ? editing : null}
          last={logs[0] ?? null} defaultNight={hasLast ? todayISO() : lastNight}
          onDone={() => { setEditing(null); void load() }} onCancel={editing ? () => setEditing(null) : undefined} />
      )}
      {!readOnly && hasLast && !editing && (
        <button className="btn-outline w-full" onClick={() => setEditing('new')}><Moon className="size-4" /> Registrar outra noite</button>
      )}
      {logs.length === 0
        ? <p className="text-sm text-stone-500">Registre por alguns dias (de preferência logo ao acordar) para ver seu relatório do sono.</p>
        : <SleepReport logs={logs} />}
      {logs.length > 0 && (
        <div>
          <h3 className="mb-2 font-semibold">Noites registradas</h3>
          <ul className="space-y-2">
            {logs.slice(0, 30).map((l) => {
              const c = sleepCalc(l)
              return (
                <li key={l.id} className="card flex items-center gap-3 !p-3">
                  <span className="text-2xl">{l.quality ? FACES[l.quality - 1] : '🌙'}</span>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">Noite de {br(l.night_of)} · <b>{hm(c.asleep)}</b> dormidas</div>
                    <div className="text-xs text-stone-500">
                      {[`${l.bed_time.slice(0, 5)} → ${l.wake_time.slice(0, 5)}`, `eficiência ${c.eff}%`, l.awakenings != null && `${l.awakenings} despertar${l.awakenings === 1 ? '' : 'es'}`,
                        ...FLAGS.filter((f) => l[f.key]).map((f) => f.emoji)].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  {!readOnly && (
                    <>
                      <button className="text-stone-400 hover:text-brand-600" aria-label="Editar" onClick={() => { setEditing(l); window.scrollTo({ top: 0, behavior: 'smooth' }) }}><Pencil className="size-4" /></button>
                      <button className="text-stone-400 hover:text-rose-600" aria-label="Apagar" onClick={async () => { if (confirm('Apagar esta noite?')) { await supabase.from('sleep_logs').delete().eq('id', l.id); void load() } }}><Trash2 className="size-4" /></button>
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
      <p className="text-xs text-stone-500">Diário pessoal, sem valor de diagnóstico. Se você ronca alto, para de respirar dormindo, sente muito sono de dia ou tem insônia há mais de 3 meses, converse com um médico.</p>
    </div>
  )
}

function SleepForm({ owner, log, last, defaultNight, onDone, onCancel }: {
  owner: string; log: SleepLog | null; last: SleepLog | null; defaultNight: string; onDone: () => void; onCancel?: () => void
}) {
  // Já vem preenchido com os horários da última noite: na maioria dos dias são 3 toques.
  const [f, setF] = useState<Partial<SleepLog>>(() => log ?? {
    night_of: defaultNight, bed_time: last?.bed_time.slice(0, 5) ?? '23:00', wake_time: last?.wake_time.slice(0, 5) ?? '07:00',
    latency_min: 15, awakenings: 0, quality: null, rested: null,
  })
  const [more, setMore] = useState(!!log)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<SleepLog>) => setF((x) => ({ ...x, ...p }))
  const preview = f.bed_time && f.wake_time ? sleepCalc({ ...(f as SleepLog) }) : null

  async function save() {
    if (!f.night_of || !f.bed_time || !f.wake_time) return setErr('Preencha a noite, a hora que deitou e a que acordou.')
    if (!f.quality) return setErr('Toque numa carinha para dizer como foi o sono.')
    setBusy(true); setErr('')
    const row = {
      night_of: f.night_of, bed_time: f.bed_time, try_sleep_time: f.try_sleep_time || null, latency_min: f.latency_min ?? null,
      awakenings: f.awakenings ?? null, waso_min: f.waso_min ?? null, wake_time: f.wake_time, out_of_bed_time: f.out_of_bed_time || null,
      quality: f.quality, rested: f.rested ?? null, nap_min: f.nap_min ?? null, sleep_aid: f.sleep_aid?.trim() || null, notes: f.notes?.trim() || null,
      ...Object.fromEntries(FLAGS.map((x) => [x.key, f[x.key] ?? false])),
    }
    const { error } = log
      ? await supabase.from('sleep_logs').update(row).eq('id', log.id)
      : await supabase.from('sleep_logs').upsert({ ...row, owner_id: owner }, { onConflict: 'owner_id,night_of' })
    setBusy(false)
    if (error) return setErr(errorMessage(error))
    onDone()
  }

  const chip = (on: boolean) => `rounded-full border-2 px-3 py-1.5 text-sm font-semibold ${on ? 'border-brand-500 bg-brand-100 text-brand-800 dark:bg-brand-900/40 dark:text-brand-200' : 'border-stone-200 text-stone-600 dark:border-stone-700 dark:text-stone-300'}`
  return (
    <div className="card space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-lg font-semibold"><Moon className="size-5 text-brand-600" /> {log ? 'Editar noite' : 'Como foi a noite?'}</h3>
        <input type="date" className="input !w-auto" value={f.night_of} max={todayISO()} onChange={(e) => set({ night_of: e.target.value })} aria-label="Noite de" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm">Fui deitar<input type="time" className="input mt-1" value={f.bed_time?.slice(0, 5) ?? ''} onChange={(e) => set({ bed_time: e.target.value })} /></label>
        <label className="text-sm">Acordei de vez<input type="time" className="input mt-1" value={f.wake_time?.slice(0, 5) ?? ''} onChange={(e) => set({ wake_time: e.target.value })} /></label>
      </div>
      <div>
        <span className="label">Quanto tempo demorei para dormir</span>
        <div className="flex flex-wrap gap-1.5">{LATENCY.map(([v, l]) => <button key={v} type="button" className={chip(f.latency_min === v)} onClick={() => set({ latency_min: v })}>{l}</button>)}</div>
      </div>
      <div>
        <span className="label">Quantas vezes acordei durante a noite</span>
        <div className="flex flex-wrap gap-1.5">{[0, 1, 2, 3, 4].map((v) => <button key={v} type="button" className={chip(f.awakenings === v)} onClick={() => set({ awakenings: v, waso_min: v === 0 ? 0 : f.waso_min })}>{v === 4 ? '4 ou mais' : v}</button>)}</div>
      </div>
      <div>
        <span className="label">Como foi o sono</span>
        <div className="flex justify-between gap-1">{FACES.map((e, i) => (
          <button key={i} type="button" onClick={() => set({ quality: i + 1 })} aria-label={`Nota ${i + 1}`}
            className={`flex-1 rounded-2xl border-2 py-2 text-2xl transition ${f.quality === i + 1 ? 'scale-105 border-brand-500 bg-brand-50 dark:bg-brand-900/40' : 'border-transparent opacity-70'}`}>{e}</button>
        ))}</div>
        <div className="mt-1 flex justify-between text-[11px] text-stone-500"><span>Péssimo</span><span>Ótimo</span></div>
      </div>
      <div>
        <span className="label">Acordei…</span>
        <div className="flex flex-wrap gap-1.5">{['Muito cansado', 'Cansado', 'Mais ou menos', 'Descansado', 'Muito descansado'].map((l, i) => <button key={l} type="button" className={chip(f.rested === i + 1)} onClick={() => set({ rested: i + 1 })}>{l}</button>)}</div>
      </div>
      <div>
        <span className="label">O que aconteceu (toque no que valer)</span>
        <div className="flex flex-wrap gap-1.5">{FLAGS.map((x) => <button key={x.key} type="button" className={chip(!!f[x.key])} onClick={() => set({ [x.key]: !f[x.key] })}>{x.emoji} {x.label}</button>)}</div>
      </div>

      <button type="button" className="flex items-center gap-1 text-sm font-semibold text-brand-700 dark:text-brand-300" onClick={() => setMore(!more)}>
        <ChevronDown className={`size-4 transition ${more ? 'rotate-180' : ''}`} /> Mais detalhes (deixa o relatório mais preciso)
      </button>
      {more && (
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm">Apaguei a luz / tentei dormir<input type="time" className="input mt-1" value={f.try_sleep_time?.slice(0, 5) ?? ''} onChange={(e) => set({ try_sleep_time: e.target.value })} /></label>
          <label className="text-sm">Saí da cama<input type="time" className="input mt-1" value={f.out_of_bed_time?.slice(0, 5) ?? ''} onChange={(e) => set({ out_of_bed_time: e.target.value })} /></label>
          <label className="text-sm">Tempo acordado no meio da noite (min)<input className="input mt-1" inputMode="numeric" value={f.waso_min ?? ''} onChange={(e) => set({ waso_min: e.target.value === '' ? null : Math.min(720, Number(e.target.value.replace(/\D/g, ''))) })} /></label>
          <label className="text-sm">Cochilo no dia (min)<input className="input mt-1" inputMode="numeric" value={f.nap_min ?? ''} onChange={(e) => set({ nap_min: e.target.value === '' ? null : Math.min(600, Number(e.target.value.replace(/\D/g, ''))) })} /></label>
          <label className="col-span-2 text-sm">Remédio ou chá para dormir<input className="input mt-1" maxLength={200} placeholder="Opcional" value={f.sleep_aid ?? ''} onChange={(e) => set({ sleep_aid: e.target.value })} /></label>
          <label className="col-span-2 text-sm">Anotações (sonhos, barulho, dor, calor…)<textarea className="input mt-1" rows={2} maxLength={2000} value={f.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} /></label>
        </div>
      )}
      {preview && <p className="text-sm text-stone-600 dark:text-stone-300">Pelas suas respostas: <b>{hm(preview.asleep)}</b> dormidas · eficiência <b>{preview.eff}%</b></p>}
      {err && <Alert>{err}</Alert>}
      <div className="flex gap-2">
        {onCancel && <button className="btn-ghost" onClick={onCancel}>Cancelar</button>}
        <button className="btn-primary flex-1 !py-3" disabled={busy} onClick={() => void save()}>{busy && <Spinner />} Salvar noite</button>
      </div>
    </div>
  )
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const sd = (xs: number[]) => { const m = avg(xs); return Math.sqrt(avg(xs.map((x) => (x - m) ** 2))) }

function buildStats(logs: SleepLog[]) {
  const c = logs.map((l) => ({ l, ...sleepCalc(l) }))
  const q = c.filter((x) => x.l.quality).map((x) => x.l.quality!)
  const lat = c.filter((x) => x.l.latency_min != null).map((x) => x.l.latency_min!)
  const aw = c.filter((x) => x.l.awakenings != null).map((x) => x.l.awakenings!)
  return {
    n: c.length, asleep: avg(c.map((x) => x.asleep)), eff: avg(c.map((x) => x.eff)), quality: avg(q), latency: avg(lat), awakenings: avg(aw),
    bedSd: sd(c.map((x) => x.bed)), bedAvg: avg(c.map((x) => x.bed)),
    short: c.filter((x) => x.asleep < 6 * 60).length,
    snoring: c.filter((x) => x.l.snoring).length, aids: c.filter((x) => x.l.sleep_aid).length,
    calc: c,
  }
}
const clock = (m: number) => { const v = ((Math.round(m) % 1440) + 1440) % 1440; return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}` }

function SleepReport({ logs }: { logs: SleepLog[] }) {
  const [days, setDays] = useState(30)
  const from = addDays(todayISO(), -days)
  const sel = useMemo(() => logs.filter((l) => l.night_of > from).sort((a, b) => a.night_of.localeCompare(b.night_of)), [logs, from])
  const s = useMemo(() => buildStats(sel), [sel])
  // O que parece mudar o sono: média de horas e qualidade com e sem cada fator (só se tiver noites suficientes dos dois lados).
  const factors = useMemo(() => FLAGS.filter((f) => f.key !== 'snoring' && f.key !== 'nightmares').map((f) => {
    const yes = s.calc.filter((x) => x.l[f.key]), no = s.calc.filter((x) => !x.l[f.key])
    if (yes.length < 3 || no.length < 3) return null
    return { ...f, diffMin: avg(yes.map((x) => x.asleep)) - avg(no.map((x) => x.asleep)), diffQ: avg(yes.filter((x) => x.l.quality).map((x) => x.l.quality!)) - avg(no.filter((x) => x.l.quality).map((x) => x.l.quality!)), n: yes.length }
  }).filter((x): x is NonNullable<typeof x> => !!x && (Math.abs(x.diffMin) >= 20 || Math.abs(x.diffQ) >= 0.5)), [s])

  const notes: string[] = []
  if (s.n >= 5) {
    if (s.asleep < 7 * 60) notes.push(`Você está dormindo em média ${hm(s.asleep)}. Para adultos, o recomendado é de 7 a 9 horas.`)
    if (s.eff < 85) notes.push(`Eficiência de ${Math.round(s.eff)}%: você passa bastante tempo acordado na cama. Ir para a cama só com sono e sair dela se não dormir em ~20 min costuma ajudar.`)
    if (s.latency > 30) notes.push(`Você demora em média ${Math.round(s.latency)} min para pegar no sono.`)
    if (s.bedSd > 60) notes.push(`Seu horário de deitar varia bastante (cerca de ${Math.round(s.bedSd)} min para mais ou para menos). Horários regulares ajudam o corpo a pegar no sono.`)
    if (s.snoring >= 3) notes.push(`Ronco ou pausas na respiração em ${s.snoring} noites: vale comentar com seu médico.`)
  }

  function printReport() {
    const rows = s.calc.map((x) => `<tr><td>${br(x.l.night_of)}</td><td>${x.l.bed_time.slice(0, 5)}</td><td>${x.l.wake_time.slice(0, 5)}</td><td>${x.l.latency_min ?? ''}</td><td>${x.l.awakenings ?? ''}</td><td>${hm(x.asleep)}</td><td>${x.eff}%</td><td>${x.l.quality ?? ''}</td><td>${FLAGS.filter((f) => x.l[f.key]).map((f) => f.label).join(', ')}${x.l.sleep_aid ? `; ${x.l.sleep_aid.replace(/</g, '&lt;')}` : ''}</td></tr>`).join('')
    const w = window.open('', '_blank')
    if (!w) return
    w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Diário do sono</title><style>body{font-family:system-ui,sans-serif;margin:24px;color:#222}h1{margin:0}table{border-collapse:collapse;width:100%;font-size:12px;margin-top:12px}td,th{border:1px solid #ccc;padding:4px 6px;text-align:left}.g{display:flex;gap:18px;flex-wrap:wrap;margin:12px 0}.g div{border:1px solid #ddd;border-radius:8px;padding:8px 12px}small{color:#666}</style></head><body>
      <h1>Diário do sono</h1><small>Período: ${s.calc[0] ? br(s.calc[0].l.night_of) : ''} a ${s.calc.length ? br(s.calc[s.calc.length - 1].l.night_of) : ''} · ${s.n} noites · gerado pela Mandys</small>
      <div class="g"><div>Sono médio<br><b>${hm(s.asleep)}</b></div><div>Eficiência<br><b>${Math.round(s.eff)}%</b></div><div>Para dormir<br><b>${Math.round(s.latency)} min</b></div><div>Despertares<br><b>${s.awakenings.toFixed(1)}</b></div><div>Deita em média<br><b>${clock(s.bedAvg)}</b> (±${Math.round(s.bedSd)} min)</div><div>Qualidade (1–5)<br><b>${s.quality.toFixed(1)}</b></div></div>
      ${notes.length ? `<ul>${notes.map((n) => `<li>${n}</li>`).join('')}</ul>` : ''}
      <table><tr><th>Noite</th><th>Deitou</th><th>Acordou</th><th>Min p/ dormir</th><th>Despertares</th><th>Dormiu</th><th>Eficiência</th><th>Qualidade</th><th>Observações</th></tr>${rows}</table>
      <p><small>Registro pessoal, sem valor de diagnóstico.</small></p><script>setTimeout(()=>print(),300)</script></body></html>`)
    w.document.close()
  }

  return (
    <div className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">Relatório do sono</h3>
        <div className="flex gap-1">{[7, 30, 90].map((d) => <button key={d} onClick={() => setDays(d)} className={`rounded-xl px-2.5 py-1 text-xs font-bold ${days === d ? 'bg-brand-500 text-white' : 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300'}`}>{d} dias</button>)}</div>
      </div>
      {s.n === 0 ? <p className="text-sm text-stone-500">Nenhuma noite neste período.</p> : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {[
              ['Sono médio', hm(s.asleep), s.asleep >= 7 * 60 ? 'text-emerald-600' : 'text-amber-600'],
              ['Eficiência', `${Math.round(s.eff)}%`, s.eff >= 85 ? 'text-emerald-600' : 'text-amber-600'],
              ['Para dormir', `${Math.round(s.latency)} min`, s.latency <= 30 ? 'text-emerald-600' : 'text-amber-600'],
              ['Despertares', s.awakenings.toFixed(1), s.awakenings <= 1 ? 'text-emerald-600' : 'text-amber-600'],
              ['Deita em média', `${clock(s.bedAvg)} ±${Math.round(s.bedSd)}min`, s.bedSd <= 60 ? 'text-emerald-600' : 'text-amber-600'],
              ['Qualidade', s.quality ? `${FACES[Math.round(s.quality) - 1]} ${s.quality.toFixed(1)}` : '—', 'text-stone-800 dark:text-stone-100'],
            ].map(([l, v, cls]) => (
              <div key={l} className="rounded-2xl bg-stone-50 p-3 dark:bg-stone-800/60">
                <div className="text-xs text-stone-500">{l}</div>
                <div className={`font-display text-xl font-semibold tabular-nums ${cls}`}>{v}</div>
              </div>
            ))}
          </div>
          <BarChart data={s.calc.map((x) => ({ key: x.l.night_of, label: br(x.l.night_of), a: Math.round((x.asleep / 60) * 10) / 10 }))} goal={7} aLabel="Horas dormidas" unit="h" aClass="fill-brand-500" />
          <p className="-mt-2 text-xs text-stone-500">Horas dormidas por noite. A linha marca 7 horas.</p>
          {factors.length > 0 && (
            <div>
              <h4 className="mb-1 font-semibold">O que parece mexer com seu sono</h4>
              <ul className="space-y-1 text-sm">{factors.map((f) => (
                <li key={f.key}>{f.emoji} Com <b>{f.label.toLowerCase()}</b> ({f.n} noites): {f.diffMin <= 0 ? `${hm(-f.diffMin)} a menos de sono` : `${hm(f.diffMin)} a mais de sono`}{Number.isFinite(f.diffQ) && Math.abs(f.diffQ) >= 0.5 ? `, qualidade ${f.diffQ < 0 ? 'pior' : 'melhor'}` : ''}.</li>
              ))}</ul>
            </div>
          )}
          {notes.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm text-stone-700 dark:text-stone-300">{notes.map((n) => <li key={n}>{n}</li>)}</ul>}
          {s.n < 5 && <p className="text-xs text-stone-500">Com pelo menos 5 noites o relatório mostra observações; com 3 noites com e sem um hábito, mostra o que mexe com seu sono.</p>}
          <button className="btn-outline w-full" onClick={printReport}><Printer className="size-4" /> Relatório para o médico (imprimir ou salvar PDF)</button>
        </>
      )}
    </div>
  )
}
