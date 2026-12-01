import { Flame, Star, X } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'

export interface GameStatus { xp: number; done: string[]; tours: string[]; streak: number; active_today: boolean; days_30: number }

/** Nível pela raiz do XP: nível 2 em 40 XP, 3 em 160, 4 em 360… */
export const levelOf = (xp: number) => Math.floor(Math.sqrt(xp / 40)) + 1
export const xpForLevel = (lvl: number) => 40 * (lvl - 1) ** 2

export const BADGES: Record<string, { emoji: string; title: string; text: string }> = {
  'medalha.primeira_conciliacao': { emoji: '🧩', title: 'Primeira conciliação', text: 'Disse o que era um lançamento do extrato.' },
  'medalha.cem_conciliados': { emoji: '🏆', title: '100 conciliados', text: 'Cem lançamentos organizados!' },
  'medalha.sequencia7': { emoji: '🔥', title: '7 dias seguidos', text: 'Uma semana registrando todo dia.' },
  'medalha.sequencia30': { emoji: '🌋', title: '30 dias seguidos', text: 'Um mês inteiro sem falhar.' },
  'medalha.nivel5': { emoji: '🚀', title: 'Nível 5', text: 'Chegou ao nível 5.' },
}

interface Celebration { emoji: string; title: string; text: string; xp?: number; levelUp?: number }
interface Ctx {
  status: GameStatus | null
  level: number
  refresh: () => Promise<void>
  /** Conclui missão/medalha (uma vez) e comemora. */
  complete: (key: string, celebrate?: Omit<Celebration, 'xp'>) => Promise<void>
  tourSeen: (key: string) => Promise<void>
  hasDone: (key: string) => boolean
}
const GameCtx = createContext<Ctx | null>(null)
export const useGame = () => useContext(GameCtx)

const XP: Record<string, number> = {
  'fin.conta': 20, 'fin.extrato': 30, 'fin.conciliar10': 40, 'fin.regra': 20, 'fin.conta_zerada': 50, 'fin.patrimonio': 20, 'fin.receber': 20, 'fin.resumo': 10, 'fin.aula': 15,
  'medalha.primeira_conciliacao': 25, 'medalha.cem_conciliados': 100, 'medalha.sequencia7': 70, 'medalha.sequencia30': 300, 'medalha.nivel5': 50,
}

export function GameProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<GameStatus | null>(null)
  const [party, setParty] = useState<Celebration | null>(null)
  const pending = useRef(new Set<string>())
  const refresh = useCallback(async () => {
    const { data } = await supabase.rpc('game_status')
    if (data) setStatus(data as GameStatus)
  }, [])
  useEffect(() => { void refresh() }, [refresh])

  const complete = useCallback(async (key: string, celebrate?: Omit<Celebration, 'xp'>) => {
    if (!status || status.done.includes(key) || pending.current.has(key)) return
    pending.current.add(key)
    const before = levelOf(status.xp)
    const { data, error } = await supabase.rpc('game_complete', { _key: key })
    pending.current.delete(key)
    if (error || !data) return
    const s = data as GameStatus
    setStatus(s)
    const after = levelOf(s.xp)
    const b = BADGES[key]
    setParty({ ...(celebrate ?? (b ? { emoji: b.emoji, title: `Medalha: ${b.title}`, text: b.text } : { emoji: '🎉', title: 'Missão cumprida!', text: '' })), xp: XP[key], levelUp: after > before ? after : undefined })
  }, [status])
  const tourSeen = useCallback(async (key: string) => {
    setStatus((s) => (s && !s.tours.includes(key) ? { ...s, tours: [...s.tours, key] } : s))
    await supabase.rpc('game_tour_seen', { _tour: key })
  }, [])

  // Medalhas gerais (sequência e nível) conferidas quando o status chega.
  useEffect(() => {
    if (!status) return
    if (status.streak >= 7 && !status.done.includes('medalha.sequencia7')) void complete('medalha.sequencia7')
    else if (status.streak >= 30 && !status.done.includes('medalha.sequencia30')) void complete('medalha.sequencia30')
    else if (levelOf(status.xp) >= 5 && !status.done.includes('medalha.nivel5')) void complete('medalha.nivel5')
  }, [status, complete])

  return (
    <GameCtx.Provider value={{ status, level: levelOf(status?.xp ?? 0), refresh, complete, tourSeen, hasDone: (k) => !!status?.done.includes(k) }}>
      {children}
      {party && <CelebrationPop c={party} onClose={() => setParty(null)} />}
    </GameCtx.Provider>
  )
}

function CelebrationPop({ c, onClose }: { c: Celebration; onClose: () => void }) {
  useEffect(() => { const t = setTimeout(onClose, 4500); return () => clearTimeout(t) }, [onClose])
  return (
    <div className="pointer-events-none fixed inset-x-0 top-16 z-[60] flex justify-center px-4">
      <div className="animate-pop pointer-events-auto flex max-w-sm items-center gap-3 rounded-3xl border-[2.5px] border-ink bg-sun p-3 pr-2 text-ink shadow-[5px_5px_0_0_var(--color-ink)]">
        <span className="animate-wiggle text-4xl">{c.levelUp ? '🚀' : c.emoji}</span>
        <div className="min-w-0 flex-1">
          <div className="font-display text-lg font-bold leading-tight">{c.levelUp ? `Subiu para o nível ${c.levelUp}!` : c.title}</div>
          <div className="text-sm font-semibold">{c.levelUp ? c.title : c.text}{c.xp ? <span className="sticker ml-1 bg-white">+{c.xp} XP</span> : null}</div>
        </div>
        <button className="rounded-full p-1 hover:bg-black/10" onClick={onClose} aria-label="Fechar"><X className="size-4" /></button>
      </div>
    </div>
  )
}

/** Chip do topo: sequência de dias e nível. Toque abre as conquistas. */
export function GameChip() {
  const g = useGame()
  if (!g?.status) return null
  const { status, level } = g
  return (
    <Link to="/app/conquistas" className="flex items-center gap-1" title="Suas conquistas">
      <span className={`sticker ${status.active_today ? 'bg-coral text-white' : 'bg-white text-stone-500'}`}><Flame className="size-3.5" />{status.streak}</span>
      <span className="sticker bg-sun text-ink"><Star className="size-3.5" />Nv {level}</span>
    </Link>
  )
}
