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

/** Primeira abertura do dia: mostra a frase do dia (uma vez por dia, neste aparelho). */
export function DailyPhrase({ withMystic }: { withMystic: boolean }) {
  const day = todayISO()
  const [show, setShow] = useState(() => { try { return localStorage.getItem('frase-do-dia') !== day } catch { return false } })
  const { sign } = useSign()
  const { prefs } = useMysticPrefs()
  const p = prefs ?? { faith: '', show_phrase: true, show_sign: true, show_tarot: true }
  const { phrase, horoscope, loaded } = useDailyContent(withMystic && p.show_sign ? sign?.key ?? null : null, withMystic ? p.faith : '')
  if (!show || !loaded || !phrase || prefs === undefined || (withMystic && !p.show_phrase)) return null
  const close = () => { setShow(false); try { localStorage.setItem('frase-do-dia', day) } catch { /* ok */ } }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={close}>
      <div className="card animate-pop w-full max-w-sm text-center" onClick={(e) => e.stopPropagation()}>
        <div className="text-4xl">🌅</div>
        <div className="mt-1 text-xs font-bold uppercase tracking-wide text-brand-700 dark:text-brand-300">Frase do dia</div>
        <p className="mt-2 font-display text-xl font-semibold leading-snug">{phrase}</p>
        {withMystic && sign && horoscope && <p className="mt-3 rounded-2xl bg-stone-100 p-2 text-left text-sm dark:bg-stone-800"><b>{sign.emoji} {sign.name}:</b> {horoscope}</p>}
        <div className="mt-4 flex justify-center gap-2">
          {withMystic && <Link to="/app/mistico" className="btn-outline !py-2 text-sm" onClick={close}>Ver carta do dia</Link>}
          <button className="btn-primary !py-2 text-sm" onClick={close}>Bora!</button>
        </div>
      </div>
    </div>
  )
}
