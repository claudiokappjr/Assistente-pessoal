import { Lock } from 'lucide-react'
import { Link } from 'react-router-dom'
import { BADGES, levelOf, useGame, xpForLevel } from '../../game/GameProvider'
import { PageHeader, Spinner } from '../../components/ui'

/** Conquistas: nível, XP, sequência de dias e medalhas. */
export function AchievementsPage() {
  const g = useGame()
  if (!g?.status) return <Spinner className="size-6" />
  const { status } = g
  const lvl = levelOf(status.xp), from = xpForLevel(lvl), to = xpForLevel(lvl + 1)
  const pct = Math.round(((status.xp - from) / (to - from)) * 100)
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Suas conquistas" subtitle="Cada missão e cada dia registrando vale pontos." />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="card bg-sun/40">
          <div className="text-sm font-bold">Nível</div>
          <div className="font-display text-5xl font-bold text-ink">{lvl} <span className="text-2xl">⭐</span></div>
          <div className="mt-2 h-4 overflow-hidden rounded-full border-2 border-ink bg-white"><div className="h-full bg-asaas-500" style={{ width: `${pct}%` }} /></div>
          <div className="mt-1 text-xs font-semibold">{status.xp} XP · faltam {to - status.xp} para o nível {lvl + 1}</div>
        </div>
        <div className="card bg-coral/25">
          <div className="text-sm font-bold">Sequência</div>
          <div className="font-display text-5xl font-bold text-ink">{status.streak} <span className="text-2xl">🔥</span></div>
          <div className="mt-1 text-xs font-semibold">{status.streak === 1 ? 'dia seguido' : 'dias seguidos'} com registro · {status.days_30} dias ativos no último mês</div>
          {!status.active_today && <div className="mt-2 text-sm">Registre algo hoje para não perder a sequência! <Link to="/app/assistente" className="font-bold text-brand-700 underline">Registrar</Link></div>}
        </div>
      </div>
      <h2 className="mb-3 mt-8 text-xl font-bold">Medalhas</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {Object.entries(BADGES).map(([k, b]) => {
          const got = status.done.includes(k)
          return (
            <div key={k} className={`card !p-3 text-center ${got ? '' : 'opacity-60 grayscale'}`}>
              <div className="text-4xl">{got ? b.emoji : <Lock className="mx-auto size-9 text-stone-400" />}</div>
              <div className="mt-1 font-display font-bold">{b.title}</div>
              <div className="text-xs text-stone-500">{b.text}</div>
            </div>
          )
        })}
      </div>
      <h2 className="mb-3 mt-8 text-xl font-bold">Jornadas</h2>
      <Link to="/app/financas" className="card flex items-center gap-3 !p-3 hover:-translate-y-0.5 transition">
        <span className="text-3xl">💰</span>
        <span className="flex-1"><b className="font-display">Finanças</b><span className="block text-xs text-stone-500">{status.done.filter((d) => d.startsWith('fin.')).length} de 9 missões</span></span>
        <span className="sticker bg-lime">Abrir</span>
      </Link>
      <p className="mt-3 text-xs text-stone-500">Em breve: jornadas de Saúde, Nutrição, Treinos e Agenda.</p>
    </div>
  )
}
