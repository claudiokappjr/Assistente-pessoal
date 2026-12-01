import { CheckCircle2, ChevronUp, GraduationCap, HelpCircle, Map as MapIcon } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useGame, type GameStatus } from '../../game/GameProvider'
import { Tour, type TourStep } from '../../game/Tour'
import { supabase } from '../../lib/supabase'
import { useFin } from './data'

type Go = (tab: string, extra?: Record<string, string>) => void

interface Counts { imports: number; reconciled: number; rules: number; zeroAccount: boolean; receivables: number }

/** A "aula" de gestão financeira para quem nunca fez: o caminho do dinheiro em 6 cartões. */
export function lessonSteps(go: Go): TourStep[] {
  return [
    { emoji: '💰', title: 'Gestão financeira em 5 passos', body: <>Organizar o dinheiro é responder 3 perguntas: <b>quanto entra</b>, <b>quanto sai</b> e <b>para onde vai</b>. O app faz a parte chata; você só confirma. Vamos ver o caminho?</> },
    { emoji: '🏦', title: '1. Contas: onde o dinheiro mora', body: <>Cada conta corrente, poupança, cartão ou investimento é uma "caixinha". Você não precisa digitar nada: ao importar o primeiro extrato, o app lê o banco, a agência e o saldo e cria a conta.</>, action: { label: 'Importar um extrato', run: () => go('conciliacao', { importar: '1' }) } },
    { emoji: '📥', title: '2. Extrato: a lista do banco', body: <>No app do banco, baixe o extrato em <b>OFX</b> (ou PDF) e traga para cá. Cada linha é algo que entrou ou saiu.</> },
    { emoji: '🧩', title: '3. Conciliar: dizer o que é cada linha', body: <>Conciliar é dar nome às coisas: "Posto Shell" = <b>Combustível</b>. Com "Lembrar" marcado, o app aprende e no mês seguinte faz sozinho. Transferência entre suas contas não é gasto: marque a outra conta.</>, action: { label: 'Ir para a conciliação', run: () => go('conciliacao') } },
    { emoji: '📊', title: '4. Resumo: o retrato do mês', body: <>Com tudo conciliado, o Resumo mostra quanto ganhou, gastou e em quê. Dica de ouro: o <b>saldo da conta no app</b> deve bater com o saldo do banco — se bater, está tudo certo.</> },
    { emoji: '🏡', title: '5. O que você tem e o que vem por aí', body: <><b>Patrimônio</b>: seus bens (imóveis, carros, investimentos). <b>A receber / pagar</b>: dinheiro que ainda vai entrar ou sair. Assim você enxerga o futuro, não só o passado.</>, action: { label: 'Ver patrimônio', run: () => go('patrimonio') } },
  ]
}

export function tourSteps(go: Go): TourStep[] {
  return [
    { target: 'fin-tabs', emoji: '🗂️', title: 'As abas das Finanças', body: 'Cada aba é uma etapa. Arraste para o lado para ver todas.' },
    { target: 'fin-tab-conciliacao', emoji: '🧩', title: 'Conciliação', body: 'Comece por aqui: importe o extrato e diga o que é cada lançamento.', action: { label: 'Abrir', run: () => go('conciliacao') } },
    { target: 'fin-tab-resumo', emoji: '📊', title: 'Resumo', body: 'O retrato do mês: entradas, saídas e onde você mais gasta.' },
    { target: 'fin-tab-extrato', emoji: '📜', title: 'Extrato', body: 'Todos os lançamentos, com filtro por conta, data, categoria e pagador. Escolha uma conta para ver o saldo dela numa data.' },
    { target: 'fin-tab-receber', emoji: '📅', title: 'A receber / pagar', body: 'Dinheiro que ainda vai entrar ou sair, com vencimento. Quando cair no extrato, a conciliação dá baixa.' },
    { target: 'fin-tab-cadastros', emoji: '🛠️', title: 'Cadastros', body: 'Contas, categorias, empregadores e regras aprendidas.' },
    { target: 'fin-journey', emoji: '🗺️', title: 'Sua jornada', body: 'Missões que ensinam a usar tudo. Cada uma dá XP — e o botão "Fazer agora" leva direto para a tela certa.' },
  ]
}

/** Painel de missões das Finanças + aula + tour (abre sozinho na primeira visita). */
export function FinanceJourney({ go }: { go: Go }) {
  const g = useGame()
  const { owner, accounts, assets, readOnly } = useFin()
  const [c, setC] = useState<Counts | null>(null)
  const [open, setOpen] = useState(false)
  const [show, setShow] = useState<'aula' | 'tour' | null>(null)

  const load = useCallback(async () => {
    const [imp, rec, rul, pend, rcv] = await Promise.all([
      supabase.from('fin_imports').select('id', { count: 'exact', head: true }).eq('owner_id', owner),
      supabase.from('fin_statement_lines').select('account_id', { count: 'exact' }).eq('owner_id', owner).eq('status', 'conciliado').limit(2000),
      supabase.from('fin_rules').select('id', { count: 'exact', head: true }).eq('owner_id', owner),
      supabase.from('fin_statement_lines').select('account_id').eq('owner_id', owner).eq('status', 'pendente').limit(5000),
      supabase.from('finance_transactions').select('id', { count: 'exact', head: true }).eq('owner_id', owner).or('status.eq.previsto,was_forecast.eq.true'),
    ])
    const withLines = new Set((rec.data ?? []).map((x) => x.account_id))
    const pendAcc = new Set((pend.data ?? []).map((x) => x.account_id))
    setC({ imports: imp.count ?? 0, reconciled: rec.count ?? 0, rules: rul.count ?? 0, zeroAccount: [...withLines].some((a) => !pendAcc.has(a)), receivables: rcv.count ?? 0 })
  }, [owner])
  useEffect(() => { void load() }, [load])

  const missions = useMemo(() => [
    { key: 'fin.aula', emoji: '🎓', title: 'Fazer a aula de 1 minuto', ok: !!g?.hasDone('fin.aula'), act: () => setShow('aula'), label: 'Começar' },
    { key: 'fin.conta', emoji: '🏦', title: 'Ter sua primeira conta', ok: accounts.some((a) => !a.archived), act: () => go('conciliacao', { importar: '1' }), label: 'Importar extrato' },
    { key: 'fin.extrato', emoji: '📥', title: 'Importar um extrato', ok: (c?.imports ?? 0) > 0, act: () => go('conciliacao', { importar: '1' }), label: 'Importar' },
    { key: 'fin.conciliar10', emoji: '🧩', title: `Conciliar 10 lançamentos (${Math.min(10, c?.reconciled ?? 0)}/10)`, ok: (c?.reconciled ?? 0) >= 10, act: () => go('conciliacao'), label: 'Conciliar' },
    { key: 'fin.regra', emoji: '🧠', title: 'Ensinar uma regra ao app (marque "Lembrar")', ok: (c?.rules ?? 0) > 0, act: () => go('conciliacao'), label: 'Ir' },
    { key: 'fin.conta_zerada', emoji: '✅', title: 'Deixar uma conta sem pendências', ok: !!c?.zeroAccount, act: () => go('conciliacao'), label: 'Ir' },
    { key: 'fin.receber', emoji: '📅', title: 'Lançar uma conta a receber ou a pagar', ok: (c?.receivables ?? 0) > 0, act: () => go('receber', { novo: '1' }), label: 'Lançar' },
    { key: 'fin.patrimonio', emoji: '🏡', title: 'Cadastrar um bem no patrimônio', ok: assets.length > 0, act: () => go('patrimonio'), label: 'Cadastrar' },
    { key: 'fin.resumo', emoji: '📊', title: 'Ver o resumo do mês', ok: !!g?.hasDone('fin.resumo'), act: () => { go('resumo'); void g?.complete('fin.resumo', { emoji: '📊', title: 'Resumo visto!', text: 'Agora você sabe o retrato do mês.' }) }, label: 'Ver' },
  ], [g, accounts, assets, c, go])

  // Missões cumpridas viram XP (e medalhas de conciliação).
  useEffect(() => {
    if (!g?.status || readOnly) return
    for (const m of missions) if (m.ok && !g.hasDone(m.key) && m.key !== 'fin.aula' && m.key !== 'fin.resumo') { void g.complete(m.key, { emoji: m.emoji, title: 'Missão cumprida!', text: m.title.replace(/ \(.*\)$/, '') }); return }
    if ((c?.reconciled ?? 0) >= 1 && !g.hasDone('medalha.primeira_conciliacao')) void g.complete('medalha.primeira_conciliacao')
    else if ((c?.reconciled ?? 0) >= 100 && !g.hasDone('medalha.cem_conciliados')) void g.complete('medalha.cem_conciliados')
  }, [missions, g, c, readOnly])

  // Primeira visita: aula + tour sozinhos.
  useEffect(() => { if (g?.status && !readOnly && !g.status.tours.includes('financas')) setShow('aula') }, [g?.status, readOnly])
  function finish(kind: 'aula' | 'tour', finished: boolean) {
    setShow(null)
    if (kind === 'aula') {
      if (finished) void g?.complete('fin.aula', { emoji: '🎓', title: 'Aula concluída!', text: 'Você já sabe o caminho do dinheiro.' })
      if (!g?.status?.tours.includes('financas')) { void g?.tourSeen('financas'); if (finished) setTimeout(() => setShow('tour'), 600) }
    }
  }

  if (readOnly || !g?.status) return null
  const done = missions.filter((m) => m.ok || g.hasDone(m.key)).length
  const pct = Math.round((done / missions.length) * 100)
  const next = missions.find((m) => !(m.ok || g.hasDone(m.key)))
  return (
    <>
      {/* Botão pequeno ao lado de "Pelo assistente"; a lista abre por cima. */}
      <button data-tour="fin-journey" onClick={() => setOpen(true)} className="btn-outline !gap-1.5 !px-3" title="Sua jornada financeira">
        <span aria-hidden>🗺️</span><span className="hidden sm:inline">Jornada</span>
        <span className="relative h-2 w-12 overflow-hidden rounded-full bg-stone-200"><span className="absolute inset-y-0 left-0 bg-asaas-500" style={{ width: `${pct}%` }} /></span>
        <span className="text-xs tabular-nums">{done}/{missions.length}</span>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-2 sm:items-start sm:pt-20" onClick={() => setOpen(false)}>
          <div className="card max-h-[85dvh] w-full max-w-xl overflow-y-auto !p-0" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 bg-lime/70 p-3 dark:bg-lime/20">
              <span className="text-3xl">🗺️</span>
              <span className="min-w-0 flex-1">
                <span className="block font-display text-lg font-bold text-ink dark:text-white">Sua jornada financeira</span>
                <span className="mt-1 block h-3 overflow-hidden rounded-full border-2 border-ink bg-white dark:border-black"><span className="block h-full bg-asaas-500 transition-all" style={{ width: `${pct}%` }} /></span>
              </span>
              <span className="sticker bg-white text-ink">{done}/{missions.length}</span>
              <button aria-label="Fechar" onClick={() => setOpen(false)}><ChevronUp className="size-5" /></button>
            </div>
          <div className="p-3">
            {next && <p className="mb-2 text-sm">Próximo passo: <b>{next.emoji} {next.title}</b></p>}
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {missions.map((m) => {
                const ok = m.ok || g.hasDone(m.key)
                return (
                  <li key={m.key} className={`flex items-center gap-2 rounded-2xl border-2 px-2.5 py-2 text-sm ${ok ? 'border-lime bg-lime/15' : 'border-stone-200 dark:border-stone-700'}`}>
                    <span className="text-xl">{m.emoji}</span>
                    <span className={`min-w-0 flex-1 ${ok ? 'text-stone-500 line-through decoration-2' : 'font-semibold'}`}>{m.title}</span>
                    {ok ? <CheckCircle2 className="size-5 shrink-0 text-emerald-600" /> : <button className="btn-primary shrink-0 !px-2.5 !py-1 text-xs" onClick={() => { setOpen(false); m.act() }}>{m.label}</button>}
                  </li>
                )
              })}
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn-outline !py-1.5" onClick={() => { setOpen(false); setShow('aula') }}><GraduationCap className="size-4" /> Aula: como funciona</button>
              <button className="btn-outline !py-1.5" onClick={() => { setOpen(false); setShow('tour') }}><MapIcon className="size-4" /> Tour pela tela</button>
            </div>
            {done === missions.length && <p className="mt-2 text-sm font-bold text-emerald-700">🏁 Jornada completa! Agora é manter: importe o extrato todo mês e concilie.</p>}
          </div>
          </div>
        </div>
      )}
      {show === 'aula' && <Tour steps={lessonSteps(go)} onClose={(f) => finish('aula', f)} />}
      {show === 'tour' && <Tour steps={tourSteps(go)} onClose={() => setShow(null)} />}
    </>
  )
}

export function HelpButton({ onClick }: { onClick: () => void }) {
  return <button className="btn-outline !px-2.5" onClick={onClick} aria-label="Ajuda"><HelpCircle className="size-4" /></button>
}
export type { GameStatus }
