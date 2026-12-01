import { Sparkles, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { PageHeader } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { todayISO } from '../config'
import { FALLBACK_PHRASES, MAJOR_ARCANA, SIGNS, pick, signOf } from './tarot'

const SIGN_KEY = 'mistico-signo'

/** Frase do dia e horóscopo do signo (conteúdo do mês, gerado uma vez para todos). */
export function useDailyContent(signKey: string | null) {
  const [phrase, setPhrase] = useState<string | null>(null)
  const [horoscope, setHoroscope] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    const day = todayISO()
    void supabase.from('daily_content').select('kind, sign, text').eq('day', day).then(({ data }) => {
      const f = data?.find((x) => x.kind === 'frase')?.text ?? null
      const h = signKey ? data?.find((x) => x.kind === 'signo' && x.sign === signKey)?.text ?? null : null
      if (!f) void supabase.rpc('request_content_refresh') // conteúdo do mês ainda não gerado: pede (no máximo a cada 2 h)
      setPhrase(f ?? FALLBACK_PHRASES[pick(day, FALLBACK_PHRASES.length)])
      setHoroscope(h); setLoaded(true)
    })
  }, [signKey])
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
  const { phrase, horoscope } = useDailyContent(sign?.key ?? null)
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
      <PageHeader title="Místico" subtitle="Frase do dia, seu signo e a carta do dia. Para entretenimento e reflexão." />
      <section className="card mb-4 bg-gradient-to-br from-brand-50 to-sky/40 dark:from-brand-900/30 dark:to-transparent">
        <div className="text-xs font-bold uppercase tracking-wide text-brand-700 dark:text-brand-300">Frase do dia</div>
        <p className="mt-1 font-display text-xl font-semibold leading-snug">{phrase ?? '…'}</p>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="card">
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
        </section>

        <section className="card">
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
        </section>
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
  const { phrase, horoscope, loaded } = useDailyContent(withMystic ? sign?.key ?? null : null)
  if (!show || !loaded || !phrase) return null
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
