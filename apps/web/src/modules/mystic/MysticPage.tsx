import { Sparkles, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { PageHeader } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { todayISO } from '../config'
import { FALLBACK_PHRASES, MAJOR_ARCANA, SIGNS, pick, signOf } from './tarot'

const SIGN_KEY = 'mistico-signo'

export const FAITHS: { key: string; label: string }[] = [
  { key: 'catolica', label: 'Católica' }, { key: 'evangelica', label: 'Evangélica / crente' }, { key: 'protestante', label: 'Protestante' },
  { key: 'espirita', label: 'Espírita' }, { key: 'matriz_africana', label: 'Umbanda / Candomblé' }, { key: 'judaica', label: 'Judaica' },
  { key: 'budista', label: 'Budista' }, { key: 'islamica', label: 'Islâmica' }, { key: 'espiritualizada', label: 'Espiritualizada, sem religião' },
  { key: 'sem_religiao', label: 'Sem religião' }, { key: '', label: 'Prefiro não dizer' },
]
export interface MysticPrefs { faith: string; show_phrase: boolean; show_sign: boolean; show_tarot: boolean }

/** O que a pessoa quer ver no Místico (null = ainda não escolheu). */
export function useMysticPrefs() {
  const { session } = useAuth()
  const [prefs, setPrefs] = useState<MysticPrefs | null | undefined>(undefined)
  const load = useCallback(async () => {
    if (!session) return
    const { data } = await supabase.from('mystic_prefs').select('faith, show_phrase, show_sign, show_tarot').eq('owner_id', session.user.id).maybeSingle()
    setPrefs((data as MysticPrefs | null) ?? null)
  }, [session])
  useEffect(() => { void load() }, [load])
  return { prefs, reload: load }
}

/** Lista de check do Místico: frase, signo, cartas e (se quiser) a religião para a frase do dia. */
export function MysticSetup({ initial, onSaved, onCancel }: { initial: MysticPrefs | null; onSaved: () => void; onCancel?: () => void }) {
  const [f, setF] = useState<MysticPrefs>(initial ?? { faith: '', show_phrase: true, show_sign: true, show_tarot: true })
  const [consent, setConsent] = useState(Boolean(initial?.faith))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const needsConsent = f.faith !== '' && f.faith !== 'sem_religiao'
  async function save() {
    if (needsConsent && !consent) return setErr('Para usar a religião na frase do dia, marque a autorização abaixo.')
    setBusy(true); setErr('')
    const row = { ...f, faith: f.faith, faith_consent_at: f.faith ? new Date().toISOString() : null }
    const { error } = await supabase.from('mystic_prefs').upsert(row, { onConflict: 'owner_id' })
    setBusy(false)
    if (error) return setErr(error.message)
    try { localStorage.removeItem('frase-do-dia') } catch { /* mostra a frase nova */ }
    void supabase.rpc('request_content_refresh').then(() => undefined)
    onSaved()
  }
  const Check = ({ k, emoji, label, hint }: { k: 'show_phrase' | 'show_sign' | 'show_tarot'; emoji: string; label: string; hint: string }) => (
    <label className={`flex cursor-pointer items-center gap-3 rounded-2xl border-2 p-3 ${f[k] ? 'border-brand-400 bg-brand-50 dark:bg-brand-950/30' : 'border-stone-200 dark:border-stone-700'}`}>
      <input type="checkbox" className="size-5 accent-brand-600" checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} />
      <span className="text-2xl">{emoji}</span>
      <span className="flex-1"><b className="block">{label}</b><span className="text-xs text-stone-500">{hint}</span></span>
    </label>
  )
  return (
    <section className="card mb-4">
      <h2 className="font-display text-lg font-bold">✨ Monte o seu Místico</h2>
      <p className="mb-3 text-sm text-stone-500">Marque o que você quer ver. Dá para mudar quando quiser.</p>
      <div className="space-y-2">
        <Check k="show_phrase" emoji="🌅" label="Frase do dia" hint="Aparece quando você abre o app pela primeira vez no dia" />
        <Check k="show_sign" emoji="♈" label="Signo" hint="Horóscopo do dia do seu signo" />
        <Check k="show_tarot" emoji="🃏" label="Cartas" hint="Carta do dia e tiragem de 3 cartas" />
      </div>
      {f.show_phrase && (
        <div className="mt-4">
          <p className="mb-1.5 text-sm font-medium">Sua religião ou espiritualidade <span className="font-normal text-stone-500">(opcional — deixa a frase do dia no seu jeito)</span></p>
          <div className="flex flex-wrap gap-1.5">
            {FAITHS.map((x) => <button type="button" key={x.key || 'nd'} onClick={() => setF({ ...f, faith: x.key })} className={`badge border-2 !px-3 !py-1.5 text-sm ${f.faith === x.key ? 'border-brand-500 bg-brand-100 text-brand-800' : 'border-stone-300 text-stone-600'}`}>{f.faith === x.key ? '✓ ' : ''}{x.label}</button>)}
          </div>
          {needsConsent && (
            <label className="mt-3 flex items-start gap-2 text-xs text-stone-600 dark:text-stone-300">
              <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>Autorizo guardar minha religião só para personalizar a frase do dia. É um dado sensível: só eu vejo (nem profissionais nem a administração) e posso apagar a qualquer momento escolhendo "Prefiro não dizer".</span>
            </label>
          )}
        </div>
      )}
      {err && <p className="mt-2 text-sm text-rose-600">{err}</p>}
      <div className="mt-4 flex gap-2">
        {onCancel && <button className="btn-ghost" onClick={onCancel}>Cancelar</button>}
        <button className="btn-primary flex-1" disabled={busy} onClick={() => void save()}>Pronto</button>
      </div>
    </section>
  )
}

/** Frase do dia (no tom da fé escolhida, se houver) e horóscopo do signo (conteúdo do mês, gerado uma vez para todos). */
export function useDailyContent(signKey: string | null, faith = '') {
  const [phrase, setPhrase] = useState<string | null>(null)
  const [horoscope, setHoroscope] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    const day = todayISO()
    const fk = faith === 'sem_religiao' ? '' : faith
    void supabase.from('daily_content').select('kind, sign, faith, text').eq('day', day).then(({ data }) => {
      const mine = data?.find((x) => x.kind === 'frase' && x.faith === fk)?.text ?? null
      const f = mine ?? data?.find((x) => x.kind === 'frase' && x.faith === '')?.text ?? null
      if (f && !mine) void supabase.rpc('request_content_refresh').then(() => undefined) // frase da fé ainda não gerada: pede
      const h = signKey ? data?.find((x) => x.kind === 'signo' && x.sign === signKey)?.text ?? null : null
      if (!f) void supabase.rpc('request_content_refresh').then(() => undefined) // conteúdo do mês ainda não gerado: pede (no máximo a cada 2 h)
      setPhrase(f ?? FALLBACK_PHRASES[pick(day, FALLBACK_PHRASES.length)])
      setHoroscope(h); setLoaded(true)
    })
  }, [signKey, faith])
  return { phrase, horoscope, loaded }
}

/** Signo da pessoa: pela data de nascimento da anamnese; se não houver, o que ela escolher. */
export function useSign() {
  const { session } = useAuth()
  const [birth, setBirth] = useState<string | null | undefined>(undefined)
  const [manual, setManual] = useState<string | null>(() => { try { return localStorage.getItem(SIGN_KEY) } catch { return null } })
  useEffect(() => {
    if (!session) return
    void supabase.from('health_profile').select('birth_date').eq('owner_id', session.user.id).maybeSingle().then(({ data }) => setBirth(data?.birth_date ?? null))
  }, [session])
  const fromBirth = signOf(birth)
  const sign = fromBirth ?? SIGNS.find((s) => s.key === manual) ?? null
  const choose = (k: string) => { setManual(k); try { localStorage.setItem(SIGN_KEY, k) } catch { /* ok */ } }
  return { sign, fromBirth: !!fromBirth, loaded: birth !== undefined, choose }
}

export function MysticPage() {
  const { session } = useAuth()
  const { sign, fromBirth, loaded, choose } = useSign()
  const { prefs, reload } = useMysticPrefs()
  const [setup, setSetup] = useState(false)
  const p = prefs ?? { faith: '', show_phrase: true, show_sign: true, show_tarot: true }
  const { phrase, horoscope } = useDailyContent(p.show_sign ? sign?.key ?? null : null, p.faith)
  const day = todayISO()
  const uid = session?.user.id ?? ''
  const card = MAJOR_ARCANA[pick(`${uid}|${day}|carta`, MAJOR_ARCANA.length)]
  const [flipped, setFlipped] = useState(false)
  const [spread, setSpread] = useState(false)
  // Tiragem de 3 cartas do dia, sem repetir carta.
  const three = (() => {
    const out: number[] = []
    for (let i = 0; out.length < 3 && i < 50; i++) { const n = pick(`${uid}|${day}|tres|${i}`, MAJOR_ARCANA.length); if (!out.includes(n)) out.push(n) }
    return out.map((n) => MAJOR_ARCANA[n])
  })()

  return (
    <div>
      <PageHeader title="Místico" subtitle="Frase do dia, seu signo e a carta do dia. Para entretenimento e reflexão."
        actions={prefs && !setup ? <button className="btn-outline !py-1.5 text-sm" onClick={() => setSetup(true)}>Personalizar</button> : undefined} />
      {prefs !== undefined && (prefs === null || setup) && <MysticSetup initial={prefs} onCancel={prefs ? () => setSetup(false) : undefined} onSaved={() => { setSetup(false); void reload() }} />}
      {p.show_phrase && <section className="card mb-4 bg-gradient-to-br from-brand-50 to-sky/40 dark:from-brand-900/30 dark:to-transparent">
        <div className="text-xs font-bold uppercase tracking-wide text-brand-700 dark:text-brand-300">Frase do dia</div>
        <p className="mt-1 font-display text-xl font-semibold leading-snug">{phrase ?? '…'}</p>
      </section>}

      <div className="grid gap-4 md:grid-cols-2">
        {p.show_sign && <section className="card">
          <div className="flex items-center gap-2"><span className="text-3xl">{sign?.emoji ?? '✨'}</span>
            <div className="flex-1"><div className="text-xs font-bold uppercase tracking-wide text-stone-500">Seu signo</div><div className="font-display text-lg font-bold">{sign?.name ?? 'Escolha seu signo'}</div></div></div>
          {sign ? (
            <p className="mt-2 text-sm leading-relaxed">{horoscope ?? 'O horóscopo de hoje está sendo preparado. Volte daqui a pouco.'}</p>
          ) : loaded && (
            <div className="mt-2">
              <p className="mb-2 text-sm text-stone-500">Informe sua data de nascimento na <Link to="/app/saude?aba=resumo" className="underline">anamnese</Link> ou escolha aqui:</p>
              <div className="flex flex-wrap gap-1">{SIGNS.map((s) => <button key={s.key} className="badge border border-stone-300 !px-2.5 !py-1" onClick={() => choose(s.key)}>{s.emoji} {s.name}</button>)}</div>
            </div>
          )}
          {sign && !fromBirth && <button className="mt-2 text-xs text-stone-500 underline" onClick={() => choose('')}>trocar signo</button>}
        </section>}

        {p.show_tarot && <section className="card">
          <div className="text-xs font-bold uppercase tracking-wide text-stone-500">Carta do dia</div>
          <button onClick={() => setFlipped(true)} className="mt-2 flex w-full items-center gap-3 text-left">
            <span className={`flex h-28 w-20 shrink-0 items-center justify-center rounded-xl border-2 border-ink text-4xl shadow-[3px_3px_0_0_var(--color-ink)] transition ${flipped ? 'bg-sun' : 'bg-brand-500'}`}>{flipped ? card.emoji : '✦'}</span>
            {flipped ? (
              <span className="min-w-0">
                <span className="block font-display text-lg font-bold">{card.n}. {card.name}</span>
                <span className="block text-xs text-stone-500">{card.keywords}</span>
                <span className="mt-1 block text-sm">{card.text}</span>
              </span>
            ) : <span className="text-sm text-stone-500">Toque para virar a sua carta de hoje.</span>}
          </button>
          <button className="btn-outline mt-3 !py-1.5 text-sm" onClick={() => setSpread(true)}><Sparkles className="size-4" /> Tiragem de 3 cartas</button>
        </section>}
      </div>

      {spread && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-2 sm:items-center" onClick={() => setSpread(false)}>
          <div className="card w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center"><h2 className="flex-1 text-lg font-bold">Passado · Presente · Caminho</h2><button onClick={() => setSpread(false)} aria-label="Fechar"><X className="size-5" /></button></div>
            <div className="space-y-3">
              {three.map((c, i) => (
                <div key={c.n} className="flex gap-3">
                  <span className="flex h-20 w-14 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-sun text-3xl">{c.emoji}</span>
                  <div><div className="text-xs font-bold uppercase text-stone-500">{['O que passou', 'O agora', 'O caminho'][i]}</div><div className="font-bold">{c.name}</div><p className="text-sm">{c.text}</p></div>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] text-stone-500">A tiragem é a mesma o dia todo. Amanhã tem outra.</p>
          </div>
        </div>
      )}
      <p className="mt-8 text-xs text-stone-500">Conteúdo para entretenimento e reflexão. Não é previsão nem orientação para decisões de saúde, dinheiro ou vida pessoal.</p>
    </div>
  )
}

interface MorningMed { id: string; name: string; dose: string | null; take_morning: boolean }
interface DayItem { title: string; when: string }

/** Remédios da manhã e o resumo do dia (compromissos, lembretes, contas que vencem, estudo). */
function useMorning(uid: string | undefined, mods: Set<string>) {
  const day = todayISO()
  const [meds, setMeds] = useState<MorningMed[] | null>(null)
  const [doses, setDoses] = useState<Record<string, boolean>>({})
  const [agenda, setAgenda] = useState<DayItem[]>([])
  const [bills, setBills] = useState<{ description: string; amount_cents: number }[]>([])
  const [studyMin, setStudyMin] = useState(0)
  const modKey = [...mods].sort().join(',')
  useEffect(() => {
    if (!uid) return
    const m = new Set(modKey.split(','))
    const start = new Date(`${day}T00:00:00-03:00`).toISOString()
    const end = new Date(new Date(start).getTime() + 86400000).toISOString()
    const jobs: PromiseLike<unknown>[] = []
    if (m.has('saude')) jobs.push(Promise.all([
      supabase.from('medications').select('id, name, dose, take_morning').eq('owner_id', uid).is('ended_on', null).order('name'),
      supabase.from('medication_doses').select('medication_id, taken').eq('owner_id', uid).eq('taken_on', day),
    ]).then(([a, b]) => { setMeds((a.data ?? []) as MorningMed[]); setDoses(Object.fromEntries((b.data ?? []).map((d) => [d.medication_id, d.taken]))) }))
    else setMeds([])
    if (m.has('agenda')) jobs.push(supabase.from('agenda_events').select('title, starts_at, kind').eq('owner_id', uid).eq('done', false).gte('starts_at', start).lt('starts_at', end).order('starts_at').limit(20)
      .then(({ data }) => setAgenda((data ?? []).map((e) => ({ title: e.title, when: new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date(e.starts_at)) })))))
    if (m.has('financas')) jobs.push(supabase.from('finance_transactions').select('description, amount_cents, due_on, occurred_on').eq('owner_id', uid).eq('kind', 'despesa').eq('status', 'previsto')
      .or(`due_on.eq.${day},and(due_on.is.null,occurred_on.eq.${day})`).limit(20)
      .then(({ data }) => setBills((data ?? []).map((t) => ({ description: t.description ?? 'Conta', amount_cents: Number(t.amount_cents) })))))
    if (m.has('estudos')) jobs.push(supabase.from('study_sessions').select('minutes').eq('owner_id', uid).eq('planned_on', day).eq('done', false)
      .then(({ data }) => setStudyMin((data ?? []).reduce((a, x) => a + x.minutes, 0))))
    void Promise.all(jobs.map((j) => Promise.resolve(j).catch(() => undefined)))
  }, [uid, modKey, day])
  async function mark(medId: string, taken: boolean) {
    setDoses((d) => ({ ...d, [medId]: taken }))
    await supabase.from('medication_doses').upsert({ owner_id: uid, medication_id: medId, taken_on: day, taken }, { onConflict: 'medication_id,taken_on' })
  }
  async function setMorning(medId: string, on: boolean) {
    setMeds((ms) => ms?.map((x) => (x.id === medId ? { ...x, take_morning: on } : x)) ?? ms)
    await supabase.from('medications').update({ take_morning: on }).eq('id', medId)
  }
  return { meds, doses, agenda, bills, studyMin, mark, setMorning }
}

const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const greeting = () => { const h = Number(new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: 'numeric', hourCycle: 'h23' }).format(new Date())); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite' }

/** Primeira abertura do dia: "Bom dia" com a frase, os remédios da manhã e o resumo do dia (uma vez por dia, neste aparelho). */
export function DailyPhrase({ withMystic }: { withMystic: boolean }) {
  const day = todayISO()
  const { session, profile, modules } = useAuth()
  const mods = new Set(modules.map((m) => m.key))
  const [show, setShow] = useState(() => { try { return localStorage.getItem('frase-do-dia') !== day } catch { return false } })
  const { sign } = useSign()
  const { prefs } = useMysticPrefs()
  const p = prefs ?? { faith: '', show_phrase: true, show_sign: true, show_tarot: true }
  const { phrase, horoscope, loaded } = useDailyContent(withMystic && p.show_sign ? sign?.key ?? null : null, withMystic ? p.faith : '')
  const mo = useMorning(show ? session?.user.id : undefined, mods)
  const [pickMeds, setPickMeds] = useState(false)
  if (!show || !loaded || prefs === undefined || mo.meds === null) return null
  const close = () => { setShow(false); try { localStorage.setItem('frase-do-dia', day) } catch { /* ok */ } }
  const showPhrase = phrase && (!withMystic || p.show_phrase)
  const morning = mo.meds.filter((m) => m.take_morning)
  const first = (profile?.display_name || profile?.full_name || '').split(' ')[0]
  const parts = [mo.agenda.length && `${mo.agenda.length} ${mo.agenda.length === 1 ? 'compromisso ou lembrete' : 'compromissos e lembretes'}`,
    mo.bills.length && `${mo.bills.length === 1 ? '1 conta que vence' : `${mo.bills.length} contas que vencem`} hoje`,
    mo.studyMin && `${Math.floor(mo.studyMin / 60) ? `${Math.floor(mo.studyMin / 60)}h` : ''}${mo.studyMin % 60 ? `${mo.studyMin % 60}min` : ''} de estudo`].filter(Boolean) as string[]
  const cheer = parts.length ? `Bora vencer! Hoje você tem ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}` : parts[0]}.` : 'Dia livre por aqui. Aproveite com calma! 🌿'
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center" onClick={close}>
      <div className="card animate-pop max-h-[90dvh] w-full max-w-sm overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="text-center">
          <div className="text-4xl">🌅</div>
          <div className="mt-1 font-display text-2xl font-semibold">{greeting()}{first ? `, ${first}` : ''}!</div>
          {showPhrase && <p className="mt-2 text-lg leading-snug text-stone-700 dark:text-stone-200">“{phrase}”</p>}
          {withMystic && sign && horoscope && p.show_sign && <p className="mt-3 rounded-2xl bg-stone-100 p-2 text-left text-sm dark:bg-stone-800"><b>{sign.emoji} {sign.name}:</b> {horoscope}</p>}
        </div>

        {morning.length > 0 && (
          <div className="mt-4 rounded-2xl bg-brand-50 p-3 dark:bg-brand-900/30">
            <div className="mb-2 text-sm font-semibold">💊 E aí, já tomou {morning.length === 1 ? 'o remédio' : 'os remédios'} da manhã?</div>
            <ul className="space-y-2">{morning.map((m) => (
              <li key={m.id} className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate"><b>{m.name}</b>{m.dose ? ` · ${m.dose}` : ''}</span>
                <button onClick={() => void mo.mark(m.id, true)} className={`rounded-full border-2 px-2.5 py-1 text-xs font-bold ${mo.doses[m.id] === true ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-stone-300 text-stone-600 dark:border-stone-600 dark:text-stone-300'}`}>✓ Tomei</button>
                <button onClick={() => void mo.mark(m.id, false)} className={`rounded-full border-2 px-2.5 py-1 text-xs font-bold ${mo.doses[m.id] === false ? 'border-amber-500 bg-amber-100 text-amber-800' : 'border-stone-300 text-stone-600 dark:border-stone-600 dark:text-stone-300'}`}>Ainda não</button>
              </li>
            ))}</ul>
          </div>
        )}
        {mo.meds.length > 0 && (
          <div className="mt-2 text-center">
            <button className="text-xs font-semibold text-brand-700 underline dark:text-brand-300" onClick={() => setPickMeds(!pickMeds)}>{morning.length ? 'Mudar remédios da manhã' : 'Quer que eu pergunte dos seus remédios da manhã aqui?'}</button>
            {pickMeds && <ul className="mt-2 space-y-1 text-left text-sm">{mo.meds.map((m) => (
              <li key={m.id}><label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-brand-600" checked={m.take_morning} onChange={(e) => void mo.setMorning(m.id, e.target.checked)} /> {m.name}{m.dose ? ` · ${m.dose}` : ''}</label></li>
            ))}</ul>}
          </div>
        )}

        <div className="mt-4 rounded-2xl border-2 border-stone-200 p-3 dark:border-stone-700">
          <div className="mb-1 text-sm font-semibold">📅 Seu dia</div>
          {mo.agenda.length > 0 && <ul className="mb-1 space-y-0.5 text-sm">{mo.agenda.slice(0, 4).map((a, i) => <li key={i} className="truncate"><span className="tabular-nums text-stone-500">{a.when}</span> · {a.title}</li>)}{mo.agenda.length > 4 && <li className="text-xs text-stone-500">+ {mo.agenda.length - 4}</li>}</ul>}
          {mo.bills.length > 0 && <ul className="mb-1 space-y-0.5 text-sm">{mo.bills.slice(0, 3).map((b, i) => <li key={i} className="truncate">💸 {b.description} · <b>{brl(b.amount_cents)}</b> vence hoje</li>)}</ul>}
          <p className="text-sm font-semibold text-brand-700 dark:text-brand-300">{cheer}</p>
        </div>

        <div className="mt-4 flex justify-center gap-2">
          {mo.agenda.length > 0 && <Link to="/app/agenda" className="btn-outline !py-2 text-sm" onClick={close}>Ver agenda</Link>}
          {withMystic && p.show_tarot && <Link to="/app/mistico" className="btn-outline !py-2 text-sm" onClick={close}>Carta do dia</Link>}
          <button className="btn-primary !py-2 text-sm" onClick={close}>Bora!</button>
        </div>
      </div>
    </div>
  )
}
