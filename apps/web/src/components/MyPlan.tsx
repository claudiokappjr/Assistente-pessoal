import { AlertTriangle, CreditCard, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { errorMessage, supabase } from '../lib/supabase'

export interface PlanUsage {
  plan_name: string; plan_key: string; status: string; source: 'payment' | 'admin' | 'professional'; sponsor_name: string | null
  billing_cycle: 'mensal' | 'anual'; price_cents: number | null; pending_price_cents: number | null; pending_effective_at: string | null
  started_at: string | null; current_period_end: string | null; cancel_requested_at: string | null; refund_requested: boolean
  can_withdraw: boolean; msgs_limit: number | null; msgs_used: number; pdfs_limit: number | null; pdfs_used: number
}
const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dt = (s: string | null) => (s ? new Date(s).toLocaleDateString('pt-BR') : '')

export function usePlanUsage() {
  const [u, setU] = useState<PlanUsage | null | undefined>(undefined)
  const load = useCallback(async () => {
    const { data } = await supabase.rpc('my_plan_usage')
    setU((data ?? null) as PlanUsage | null)
  }, [])
  useEffect(() => { void load() }, [load])
  return { usage: u, reload: load }
}

/** Faixa no topo do app: aviso de reajuste (30 dias) e de limite do mês perto do fim. */
export function PlanBanner() {
  const { usage: u } = usePlanUsage()
  const [hidden, setHidden] = useState(() => { try { return sessionStorage.getItem('plan-banner') === 'off' } catch { return false } })
  if (!u || hidden) return null
  const msgPct = u.msgs_limit ? u.msgs_used / u.msgs_limit : 0
  const pdfPct = u.pdfs_limit ? u.pdfs_used / u.pdfs_limit : 0
  let text: string | null = null
  if (u.pending_price_cents != null && u.pending_effective_at) {
    text = `Aviso de reajuste: seu plano ${u.plan_name} passa de ${brl(u.price_cents ?? 0)} para ${brl(u.pending_price_cents)} a partir de ${dt(u.pending_effective_at)}. Se não quiser continuar, cancele antes dessa data, sem custo.`
  } else if (msgPct >= 1 || pdfPct >= 1) {
    text = `Você chegou ao limite do mês no plano ${u.plan_name}${msgPct >= 1 ? ' (mensagens ao assistente)' : ' (leituras de arquivo)'}. Renova no dia 1º. Nada é cobrado a mais.`
  } else if (msgPct >= 0.8 || pdfPct >= 0.8) {
    text = `Você já usou ${Math.round(Math.max(msgPct, pdfPct) * 100)}% do limite do mês do plano ${u.plan_name}.`
  }
  if (!text) return null
  return (
    <div className="mb-4 flex items-start gap-2 rounded-2xl border-2 border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <span className="flex-1">{text} <Link to="/app/configuracoes#assinatura" className="font-bold underline">Ver meu plano</Link></span>
      <button aria-label="Fechar" onClick={() => { setHidden(true); try { sessionStorage.setItem('plan-banner', 'off') } catch { /* ok */ } }}><X className="size-4" /></button>
    </div>
  )
}

function Bar({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const p = limit ? Math.min(100, (used / limit) * 100) : 0
  return (
    <div>
      <div className="flex justify-between text-xs"><span>{label}</span><span className="tabular-nums">{used}{limit != null ? ` de ${limit}` : ' (sem limite)'}</span></div>
      {limit != null && <div className="mt-0.5 h-2.5 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800"><div className={`h-full ${p >= 100 ? 'bg-rose-500' : p >= 80 ? 'bg-amber-500' : 'bg-asaas-500'}`} style={{ width: `${p}%` }} /></div>}
    </div>
  )
}

/** Card "Minha assinatura" em Configurações: plano, uso do mês, reajuste e cancelamento. */
export function MySubscriptionCard() {
  const { usage: u, reload } = usePlanUsage()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState('')
  if (u === undefined) return null
  if (u === null) return (
    <section id="assinatura" className="card"><h2 className="text-base font-bold">Minha assinatura</h2><p className="mt-1 text-sm text-stone-500">Você não tem plano ativo. <Link to="/precos" className="underline">Ver planos</Link></p></section>
  )

  async function cancel(withdraw: boolean) {
    const msg = withdraw
      ? 'Desistir da assinatura? O acesso termina agora e o valor pago é devolvido integralmente. Seus dados continuam guardados.'
      : `Cancelar a renovação? ${u!.current_period_end ? `Você continua usando até ${dt(u!.current_period_end)}.` : 'O acesso termina agora.'} Seus dados continuam guardados.`
    if (!confirm(msg)) return
    const reason = prompt('Se quiser, conte o motivo (opcional):') ?? ''
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('request_cancellation', { _reason: reason || null, _withdraw: withdraw })
    setBusy(false)
    if (error) return setErr(errorMessage(error))
    setDone(withdraw ? 'Desistência registrada. A devolução é feita em até 10 dias úteis no mesmo meio de pagamento.' : 'Cancelamento registrado. Nenhuma nova cobrança será feita.')
    void reload()
  }
  async function undo() {
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('undo_cancellation')
    setBusy(false)
    if (error) return setErr(errorMessage(error))
    setDone('Cancelamento desfeito.'); void reload()
  }

  const sponsored = u.source === 'professional'
  return (
    <section id="assinatura" className="card">
      <div className="flex items-center gap-2"><CreditCard className="size-5 text-brand-600" /><h2 className="flex-1 text-base font-bold">Minha assinatura</h2>
        <Link to="/precos" className="text-xs font-semibold text-brand-700 underline dark:text-brand-300">Ver planos</Link></div>
      <div className="mt-2 text-sm">
        <b>{u.plan_name}</b>
        {sponsored ? <span className="text-stone-500"> · incluído pelo seu profissional{u.sponsor_name ? ` (${u.sponsor_name})` : ''}</span>
          : u.source === 'admin' ? <span className="text-stone-500"> · cortesia</span>
          : u.price_cents != null && <span className="text-stone-500"> · {brl(u.price_cents)} por {u.billing_cycle === 'anual' ? 'ano' : 'mês'}</span>}
        {u.status === 'pending_payment' && <span className="ml-1 badge bg-amber-100 text-amber-800">aguardando pagamento</span>}
      </div>
      {u.pending_price_cents != null && <p className="mt-1 text-sm text-amber-800 dark:text-amber-200">Reajuste avisado: {brl(u.pending_price_cents)} a partir de {dt(u.pending_effective_at)}. Você pode cancelar antes, sem custo.</p>}
      <div className="mt-3 space-y-2">
        <Bar label="Mensagens ao assistente neste mês" used={u.msgs_used} limit={u.msgs_limit} />
        <Bar label="Leituras de arquivo (extratos, exames, receitas)" used={u.pdfs_used} limit={u.pdfs_limit} />
        <p className="text-[11px] text-stone-500">Os limites renovam no dia 1º. Ao chegar no limite, o app avisa e para; nada é cobrado a mais.</p>
      </div>
      {err && <p className="mt-2 text-sm text-rose-600">{err}</p>}
      {done && <p className="mt-2 text-sm text-emerald-700">{done}</p>}
      {u.source === 'payment' && (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-stone-100 pt-3 dark:border-stone-800">
          {u.cancel_requested_at ? (
            <>
              <span className="text-sm text-stone-600">Cancelamento pedido em {dt(u.cancel_requested_at)}{u.current_period_end ? `; acesso até ${dt(u.current_period_end)}` : ''}.</span>
              {!u.refund_requested && u.status === 'active' && <button className="btn-outline !py-1.5 text-sm" disabled={busy} onClick={() => void undo()}>Desfazer cancelamento</button>}
            </>
          ) : (
            <>
              {u.can_withdraw && <button className="btn-outline !py-1.5 text-sm" disabled={busy} onClick={() => void cancel(true)}>Desistir (até 7 dias, devolução integral)</button>}
              <button className="btn-ghost !py-1.5 text-sm text-rose-700" disabled={busy} onClick={() => void cancel(false)}>Cancelar assinatura</button>
            </>
          )}
        </div>
      )}
    </section>
  )
}
