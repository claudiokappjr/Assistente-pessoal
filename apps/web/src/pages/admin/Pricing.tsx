import { AlertTriangle, Calculator, CheckCircle2, ChevronDown, Lock, Plus, Rocket, Save } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, PageHeader, Spinner } from '../../components/ui'
import { errorMessage, supabase } from '../../lib/supabase'
import type { Module } from '../../lib/types'
import { brl, calcPlan, effective, measuredExtras, measuredMsgUsd, measuredPdfUsd, measuredReaction, pct, type Extras, type Measurements, type PlanLimits, type PricingConfig } from './pricingCalc'

interface PlanRow {
  id: string; key: string; name: string; audience: 'individual' | 'professional'; description: string | null
  price_monthly_cents: number | null; price_yearly_cents: number | null; limits: PlanLimits & Record<string, number>
  is_active: boolean; published: boolean; highlight: boolean; internal: boolean; sort_order: number
  plan_modules: { module_key: string }[]
}
interface Req {
  subscription_id: string; user_name: string | null; plan_name: string; status: string; price_cents: number | null
  pending_price_cents: number | null; pending_effective_at: string | null; cancel_requested_at: string | null
  refund_requested: boolean; cancel_reason: string | null; started_at: string | null
}

const CONFIG_FIELDS: { key: keyof PricingConfig; label: string; hint?: string; step?: string }[] = [
  { key: 'usd_brl', label: 'Dólar (R$)', step: '0.01' },
  { key: 'iof_pct', label: 'IOF no cartão internacional (%)', step: '0.1' },
  { key: 'msg_cost_usd', label: 'Custo por mensagem (US$) se não houver medição', step: '0.0001' },
  { key: 'pdf_cost_usd', label: 'Custo médio por PDF (US$) se não houver medição', step: '0.01' },
  { key: 'pdf_cost_worst_usd', label: 'Custo de um PDF grande (US$), pior caso', step: '0.01' },
  { key: 'outros_ia_usd_tipico', label: 'Outras IA por pessoa/mês (US$), típico', hint: 'Usado enquanto não houver medição.', step: '0.01' },
  { key: 'outros_ia_usd_pior', label: 'Outras IA por pessoa/mês (US$), pior caso', step: '0.01' },
  { key: 'conteudo_mensal_usd', label: 'Místico: conteúdo do mês (US$, mínimo)', step: '0.01' },
  { key: 'wa_cost_usd', label: 'WhatsApp: custo por resposta (US$)', step: '0.0001' },
  { key: 'uso_tipico_pct', label: 'Uso típico (% do limite)', hint: 'Quanto do limite um cliente comum usa.' },
  { key: 'cartao_pct', label: 'Taxa do cartão (%)', step: '0.01' },
  { key: 'cartao_fixo', label: 'Taxa fixa por cobrança (R$)', step: '0.01' },
  { key: 'imposto_pct', label: 'Imposto sobre a venda (%)', step: '0.1' },
  { key: 'fixo_mes', label: 'Custos fixos por mês (R$)', hint: 'Supabase, Vercel, domínio, e-mail…' },
  { key: 'assinantes_previstos', label: 'Assinantes previstos', hint: 'Para dividir o custo fixo.' },
  { key: 'margem_minima_pct', label: 'Margem mínima no pior caso (%)', hint: 'A trava não deixa publicar abaixo disso.' },
]

const money = (c: number | null | undefined) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ','))
const toCents = (v: string) => { const t = v.trim(); if (!t) return null; const n = Number(t.replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) : null }
const dt = (s: string | null) => (s ? new Date(s).toLocaleDateString('pt-BR') : '—')

export function AdminPricingPage() {
  const [cfg, setCfg] = useState<PricingConfig | null>(null)
  const [meas, setMeas] = useState<Measurements | null>(null)
  const [extras, setExtras] = useState<Extras | null>(null)
  const [plans, setPlans] = useState<PlanRow[] | null>(null)
  const [modules, setModules] = useState<Module[]>([])
  const [reqs, setReqs] = useState<Req[]>([])
  const [useMeasured, setUseMeasured] = useState(true)
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null)
  const [cfgOpen, setCfgOpen] = useState(false)

  const load = useCallback(async () => {
    const [c, m, p, mo, r, x] = await Promise.all([
      supabase.from('pricing_config').select('data').maybeSingle(),
      supabase.rpc('admin_cost_measurements'),
      supabase.from('plans').select('*, plan_modules(module_key)').order('audience').order('sort_order'),
      supabase.from('modules').select('*').eq('is_active', true).order('sort_order'),
      supabase.rpc('admin_billing_requests'),
      supabase.rpc('admin_cost_extras'),
    ])
    setExtras((x.data ?? null) as Extras | null)
    setCfg((c.data?.data ?? null) as PricingConfig | null)
    setMeas((m.data ?? null) as Measurements | null)
    setPlans(((p.data ?? []) as PlanRow[]).filter((x) => x.is_active || x.published || x.internal))
    setModules((mo.data ?? []) as Module[])
    setReqs((r.data ?? []) as Req[])
  }, [])
  useEffect(() => { void load() }, [load])

  const eff = useMemo(() => (cfg ? effective(cfg, meas, useMeasured, extras) : null), [cfg, meas, useMeasured, extras])
  const clientPlan = plans?.find((p) => p.key === 'cliente_pro') ?? null

  async function saveConfig() {
    if (!cfg) return
    setMsg(null)
    const { error } = await supabase.from('pricing_config').update({ data: cfg, updated_at: new Date().toISOString() }).eq('id', true)
    setMsg(error ? { kind: 'error', text: errorMessage(error) } : { kind: 'success', text: 'Parâmetros salvos. As margens já foram recalculadas.' })
  }

  if (!cfg || !plans || !eff) return <Spinner className="size-6" />
  const mMsg = measuredMsgUsd(cfg, meas), mPdf = measuredPdfUsd(cfg, meas), mReac = measuredReaction(meas), mX = measuredExtras(cfg, extras)

  return (
    <div>
      <PageHeader title="Planos e custos" subtitle="Calculadora com trava de margem. O que você publicar aqui atualiza a página de preços, o cadastro e os limites dentro do app."
        actions={<Link to="/precos" target="_blank" className="btn-outline">Ver página de preços</Link>} />
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}

      {/* Consumo medido */}
      <section className="card mb-4">
        <div className="mb-2 flex items-center gap-2"><Calculator className="size-5 text-brand-600" /><h2 className="flex-1 text-base font-bold">Consumo real (últimos 90 dias)</h2>
          <label className="flex items-center gap-1.5 text-xs font-semibold"><input type="checkbox" className="accent-brand-600" checked={useMeasured} onChange={(e) => setUseMeasured(e.target.checked)} /> usar o medido</label>
        </div>
        <div className="grid gap-2 text-sm sm:grid-cols-3 lg:grid-cols-5">
          <Stat label="Custo por mensagem" value={mMsg != null ? `R$ ${(mMsg * eff.fx).toFixed(4).replace('.', ',')}` : 'sem dados'}
            hint={meas?.mensagens?.total ? `${meas.mensagens.total} mensagens · ${meas.mensagens.revisadas} revisadas pelo modelo maior` : 'Usando o valor dos parâmetros.'} />
          <Stat label="Custo por PDF" value={mPdf ? `${brl(mPdf.avg * eff.fx)} (maior ${brl(mPdf.worst * eff.fx)})` : 'sem dados'}
            hint={mPdf ? `${mPdf.n} leituras` : 'Começou a medir hoje; usando o valor dos parâmetros.'} />
          <Stat label="Reação no WhatsApp é cobrada?" value={mReac === 'sim' ? 'Sim' : mReac === 'nao' ? 'Não' : 'Ainda não se sabe'}
            hint={mReac === 'desconhecido' ? 'Até a Meta confirmar, o cálculo considera que sim (pior caso).' : 'Informado pela própria Meta.'} />
          <Stat label="Outras IA por pessoa/mês" value={mX?.hasData ? `${brl(mX.avg * eff.fx)} (maior ${brl(mX.max * eff.fx)})` : 'sem dados'}
            hint="Calorias das refeições e treinos, receitas, cardápio, sonhos, categorias. No pior caso usa o maior valor ou o dos parâmetros." />
          <Stat label="Místico (conteúdo do mês)" value={brl(eff.contentUsd * eff.fx)} hint="Frases e horóscopo gerados 1 vez por mês para todos; entra no custo fixo." />
        </div>
        {meas?.por_usuario?.usuarios ? <p className="mt-2 text-xs text-stone-500">Mensagens por pessoa nos últimos 30 dias: média {meas.por_usuario.media}, maior {meas.por_usuario.maior} ({meas.por_usuario.usuarios} pessoas).</p> : null}
      </section>

      {/* Parâmetros */}
      <section className="card mb-4">
        <button className="flex w-full items-center gap-2 text-left" onClick={() => setCfgOpen((o) => !o)}>
          <h2 className="flex-1 text-base font-bold">Parâmetros de custo</h2>
          <span className="text-xs text-stone-500">dólar {cfg.usd_brl.toFixed(2).replace('.', ',')} · margem mínima {cfg.margem_minima_pct}%</span>
          <ChevronDown className={`size-5 transition ${cfgOpen ? 'rotate-180' : ''}`} />
        </button>
        {cfgOpen && (
          <div className="mt-3">
            <div className="grid gap-3 sm:grid-cols-2">
              {CONFIG_FIELDS.map((f) => (
                <label key={f.key} className="block">
                  <span className="label !mb-0.5 text-xs">{f.label}</span>
                  <input className="input" type="number" step={f.step ?? '1'} value={String(cfg[f.key] ?? '')}
                    onChange={(e) => setCfg({ ...cfg, [f.key]: Number(e.target.value) })} />
                  {f.hint && <span className="text-[11px] text-stone-500">{f.hint}</span>}
                </label>
              ))}
              <label className="block">
                <span className="label !mb-0.5 text-xs">Reação do WhatsApp é cobrada? (se a Meta ainda não informou)</span>
                <select className="input" value={cfg.wa_reacao_cobrada} onChange={(e) => setCfg({ ...cfg, wa_reacao_cobrada: e.target.value as PricingConfig['wa_reacao_cobrada'] })}>
                  <option value="desconhecido">Não sei (considerar que sim)</option><option value="sim">Sim</option><option value="nao">Não</option>
                </select>
              </label>
            </div>
            <div className="mt-2 grid gap-3 text-xs sm:grid-cols-4">
              {(['haiku_in', 'haiku_out', 'sonnet_in', 'sonnet_out'] as const).map((k) => (
                <label key={k} className="block"><span className="text-stone-500">{k.replace('_', ' ').replace('in', 'entrada').replace('out', 'saída')} (US$/milhão)</span>
                  <input className="input mt-0.5" type="number" step="0.01" value={cfg[k]} onChange={(e) => setCfg({ ...cfg, [k]: Number(e.target.value) })} /></label>
              ))}
            </div>
            <div className="mt-3 flex justify-end"><button className="btn-primary" onClick={() => void saveConfig()}><Save className="size-4" /> Salvar parâmetros</button></div>
          </div>
        )}
      </section>

      {/* Planos */}
      {(['individual', 'professional'] as const).map((aud) => (
        <div key={aud} className="mb-6">
          <h2 className="mb-2 text-lg font-bold">{aud === 'individual' ? 'Para o usuário final' : 'Para profissionais'}</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {plans.filter((p) => p.audience === aud && !p.internal).map((p) => (
              <PlanEditor key={p.id} plan={p} cfg={cfg} eff={eff} clientPlan={clientPlan} modules={modules} onSaved={(t) => { setMsg(t); void load() }} />
            ))}
            <NewPlan audience={aud} onSaved={(t) => { setMsg(t); void load() }} />
          </div>
        </div>
      ))}
      {clientPlan && (
        <div className="mb-6">
          <h2 className="mb-1 text-lg font-bold">Cliente trazido pelo profissional (interno)</h2>
          <p className="mb-2 text-sm text-stone-500">Limites de quem usa o app pelo plano do profissional. Esse consumo entra no custo dos planos de profissional acima.</p>
          <div className="grid gap-4 lg:grid-cols-2"><PlanEditor plan={clientPlan} cfg={cfg} eff={eff} clientPlan={null} modules={modules} onSaved={(t) => { setMsg(t); void load() }} /></div>
        </div>
      )}

      {/* Pedidos */}
      <section className="card">
        <h2 className="mb-2 text-base font-bold">Cancelamentos, desistências e reajustes agendados</h2>
        {reqs.length === 0 ? <p className="text-sm text-stone-500">Nenhum pedido.</p> : (
          <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
            {reqs.map((r) => (
              <li key={r.subscription_id} className="py-2">
                <div className="flex flex-wrap items-center gap-2"><b>{r.user_name ?? 'Sem nome'}</b><span className="text-stone-500">{r.plan_name}</span>
                  {r.refund_requested && <span className="badge bg-rose-100 text-rose-800">Desistência: devolver {brl((r.price_cents ?? 0) / 100)}</span>}
                  {r.cancel_requested_at && !r.refund_requested && <span className="badge bg-amber-100 text-amber-800">Cancelou em {dt(r.cancel_requested_at)}</span>}
                  {r.pending_price_cents != null && <span className="badge bg-sky-100 text-sky-800">Reajuste {brl((r.price_cents ?? 0) / 100)} → {brl(r.pending_price_cents / 100)} em {dt(r.pending_effective_at)}</span>}
                </div>
                {r.cancel_reason && <div className="text-xs text-stone-500">Motivo: {r.cancel_reason}</div>}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-stone-500">Enquanto a cobrança automática não estiver ligada, o estorno das desistências é feito por você no banco ou no Asaas.</p>
      </section>
    </div>
  )
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return <div className="rounded-2xl bg-stone-100 p-2.5 dark:bg-stone-800"><div className="text-xs text-stone-500">{label}</div><div className="font-bold">{value}</div>{hint && <div className="text-[11px] text-stone-500">{hint}</div>}</div>
}

function PlanEditor({ plan, cfg, eff, clientPlan, modules, onSaved }: {
  plan: PlanRow; cfg: PricingConfig; eff: ReturnType<typeof effective>; clientPlan: PlanRow | null; modules: Module[]
  onSaved: (m: { kind: 'error' | 'success'; text: string }) => void
}) {
  const [d, setD] = useState(() => ({
    name: plan.name, description: plan.description ?? '', price: money(plan.price_monthly_cents), yearly: money(plan.price_yearly_cents),
    msgs: String(plan.limits.mensagens_ia_mes ?? ''), pdfs: String(plan.limits.pdfs_mes ?? ''), clientes: String(plan.limits.clientes ?? ''),
    extra: money(plan.limits.cliente_extra_cents ?? null), highlight: plan.highlight, mods: plan.plan_modules.map((m) => m.module_key),
  }))
  const [busy, setBusy] = useState(false)
  const pro = plan.audience === 'professional'
  const limits: PlanLimits = {
    mensagens_ia_mes: d.msgs ? Number(d.msgs) : undefined, pdfs_mes: d.pdfs ? Number(d.pdfs) : undefined,
    clientes: pro && d.clientes ? Number(d.clientes) : undefined,
  }
  const r = calcPlan(cfg, eff, toCents(d.price), toCents(d.yearly), limits, pro ? (clientPlan?.limits ?? null) : null)
  const worstMargin = Math.min(r.worst.margin, r.yearlyMarginWorst ?? Infinity)
  const ok = plan.internal || worstMargin >= cfg.margem_minima_pct
  const dirty = JSON.stringify(d) !== JSON.stringify({
    name: plan.name, description: plan.description ?? '', price: money(plan.price_monthly_cents), yearly: money(plan.price_yearly_cents),
    msgs: String(plan.limits.mensagens_ia_mes ?? ''), pdfs: String(plan.limits.pdfs_mes ?? ''), clientes: String(plan.limits.clientes ?? ''),
    extra: money(plan.limits.cliente_extra_cents ?? null), highlight: plan.highlight, mods: plan.plan_modules.map((m) => m.module_key),
  })

  async function save(publish: boolean | null) {
    setBusy(true)
    const fullLimits: Record<string, number> = { ...plan.limits }
    for (const [k, v] of Object.entries({ mensagens_ia_mes: d.msgs, pdfs_mes: d.pdfs, ...(pro ? { clientes: d.clientes } : {}) })) {
      if (v.trim() === '') delete fullLimits[k]; else fullLimits[k] = Number(v)
    }
    const extra = toCents(d.extra); if (pro) { if (extra == null) delete fullLimits.cliente_extra_cents; else fullLimits.cliente_extra_cents = extra }
    const payload = {
      key: plan.key, name: d.name, description: d.description, highlight: d.highlight, limits: fullLimits, modules: d.mods,
      ...(plan.internal ? {} : { price_monthly_cents: toCents(d.price), price_yearly_cents: toCents(d.yearly) }),
    }
    const { data, error } = await supabase.rpc('admin_save_plan', {
      _p: payload, _publish: publish, _margin_worst: Math.round(worstMargin * 10) / 10,
      _calc: { margem_tipica: r.typical.margin, margem_pior: worstMargin, custo_pior: r.worst.total, em: new Date().toISOString() },
    })
    setBusy(false)
    if (error) return onSaved({ kind: 'error', text: errorMessage(error) })
    const res = data as { aviso_aumento: number; reducao_imediata: number }
    const extraTxt = res.aviso_aumento ? ` ${res.aviso_aumento} assinante(s) recebem aviso e pagam o novo preço só daqui a 30 dias.` : res.reducao_imediata ? ` ${res.reducao_imediata} assinante(s) já passam a pagar menos.` : ''
    onSaved({ kind: 'success', text: `${d.name}: ${publish ? 'publicado' : 'salvo'}.${extraTxt}` })
  }
  async function unpublish() {
    if (!confirm(`Tirar "${plan.name}" da página de preços? Quem já assina continua normalmente.`)) return
    const { error } = await supabase.rpc('admin_unpublish_plan', { _key: plan.key })
    onSaved(error ? { kind: 'error', text: errorMessage(error) } : { kind: 'success', text: `${plan.name} saiu da página de preços.` })
  }

  const field = (label: string, v: string, set: (s: string) => void, opts: { money?: boolean; hint?: string } = {}) => (
    <label className="block"><span className="text-xs font-semibold text-stone-600 dark:text-stone-300">{label}</span>
      <input className="input mt-0.5 !py-2" inputMode={opts.money ? 'decimal' : 'numeric'} value={v} onChange={(e) => set(e.target.value)} placeholder={opts.money ? '0,00' : 'sem limite'} />
      {opts.hint && <span className="text-[11px] text-stone-500">{opts.hint}</span>}</label>
  )
  const mColor = (m: number) => (m >= cfg.margem_minima_pct ? 'text-emerald-700 dark:text-emerald-300' : m >= 0 ? 'text-amber-700 dark:text-amber-300' : 'text-rose-700 dark:text-rose-300')

  return (
    <section className={`card !p-4 ${plan.published ? 'ring-2 ring-emerald-400' : ''}`}>
      <div className="mb-2 flex items-center gap-2">
        <input className="input !py-1.5 font-display text-lg font-bold" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
        {plan.published ? <span className="badge shrink-0 bg-emerald-100 text-emerald-800">No ar</span> : plan.internal ? <span className="badge shrink-0 bg-stone-200">Interno</span> : <span className="badge shrink-0 bg-stone-200 text-stone-700">Rascunho</span>}
      </div>
      {!plan.internal && <textarea className="input mb-2 !py-1.5 text-sm" rows={2} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} placeholder="Frase curta para a página de preços" />}
      <div className="grid grid-cols-2 gap-2">
        {!plan.internal && field('Preço mensal (R$)', d.price, (v) => setD({ ...d, price: v }), { money: true })}
        {!plan.internal && field('Preço anual (R$)', d.yearly, (v) => setD({ ...d, yearly: v }), { money: true, hint: r.yearlyMonthly ? `= ${brl(r.yearlyMonthly)}/mês` : undefined })}
        {field('Mensagens por mês', d.msgs, (v) => setD({ ...d, msgs: v.replace(/\D/g, '') }))}
        {field('Leituras de PDF por mês', d.pdfs, (v) => setD({ ...d, pdfs: v.replace(/\D/g, '') }))}
        {pro && field('Clientes incluídos', d.clientes, (v) => setD({ ...d, clientes: v.replace(/\D/g, '') }))}
        {pro && field('Cliente extra (R$/mês)', d.extra, (v) => setD({ ...d, extra: v }), { money: true })}
      </div>
      {!pro && (
        <div className="mt-2">
          <span className="text-xs font-semibold text-stone-600 dark:text-stone-300">Módulos do pacote</span>
          <div className="mt-1 flex flex-wrap gap-1">
            {modules.map((m) => {
              const on = d.mods.includes(m.key)
              return <button key={m.key} type="button" onClick={() => setD({ ...d, mods: on ? d.mods.filter((x) => x !== m.key) : [...d.mods, m.key] })}
                className={`badge border ${on ? 'border-brand-500 bg-brand-100 text-brand-800' : 'border-stone-300 text-stone-500'}`}>{m.name}</button>
            })}
          </div>
        </div>
      )}

      {/* Resultado da calculadora */}
      {!plan.internal && (
        <div className="mt-3 rounded-2xl bg-stone-50 p-3 text-sm dark:bg-stone-900">
          <div className="grid grid-cols-3 gap-1 text-center text-[11px] text-stone-500"><span /><span>Típico</span><span>Pior caso</span></div>
          {([['IA (mensagens)', 'ia'], ['Outras IA', 'outras'], ['Leitura de PDFs', 'pdf'], ['WhatsApp', 'whatsapp'], ['Cartão + imposto', 'taxas'], ['Custo fixo + Místico', 'fixo']] as const).map(([l, k]) => (
            <div key={k} className="grid grid-cols-3 gap-1 tabular-nums"><span className="text-xs">{l}</span><span className="text-center">{brl(r.typical[k])}</span><span className="text-center">{brl(r.worst[k])}</span></div>
          ))}
          <div className="mt-1 grid grid-cols-3 gap-1 border-t border-stone-200 pt-1 font-bold tabular-nums dark:border-stone-700"><span className="text-xs">Custo total</span><span className="text-center">{brl(r.typical.total)}</span><span className="text-center">{brl(r.worst.total)}</span></div>
          <div className="grid grid-cols-3 gap-1 font-bold tabular-nums"><span className="text-xs">Margem</span><span className={`text-center ${mColor(r.typical.margin)}`}>{pct(r.typical.margin)}</span><span className={`text-center ${mColor(worstMargin)}`}>{pct(worstMargin)}</span></div>
          <p className="mt-1.5 text-xs">Preço mínimo para {cfg.margem_minima_pct}% no pior caso: <b>{brl(r.minPrice)}</b>/mês{pro && clientPlan && <> (inclui {limits.clientes ?? 0} clientes × {clientPlan.limits.mensagens_ia_mes ?? 0} mensagens e {clientPlan.limits.pdfs_mes ?? 0} PDFs)</>}</p>
          {!ok && <p className="mt-1 flex items-start gap-1 text-xs font-semibold text-rose-700 dark:text-rose-300"><Lock className="mt-0.5 size-3.5 shrink-0" /> Trava: margem no pior caso abaixo de {cfg.margem_minima_pct}%. Aumente o preço ou reduza os limites para publicar.</p>}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!plan.internal && <label className="mr-auto flex items-center gap-1.5 text-xs"><input type="checkbox" className="accent-brand-600" checked={d.highlight} onChange={(e) => setD({ ...d, highlight: e.target.checked })} /> Destacar como "mais escolhido"</label>}
        {plan.published && <button className="btn-ghost !px-2 text-xs" onClick={() => void unpublish()}>Tirar do ar</button>}
        <button className="btn-outline !py-2 text-sm" disabled={busy || !dirty} onClick={() => void save(null)}><Save className="size-4" /> Salvar</button>
        {!plan.internal && <button className="btn-primary !py-2 text-sm" disabled={busy || !ok} onClick={() => void save(true)} title={ok ? '' : 'Margem abaixo do mínimo'}>
          {busy ? <Spinner /> : ok ? <Rocket className="size-4" /> : <Lock className="size-4" />} {plan.published ? 'Publicar alterações' : 'Publicar'}</button>}
      </div>
      {plan.published && dirty && !plan.internal && (
        <p className="mt-2 flex items-start gap-1 text-[11px] text-stone-500"><AlertTriangle className="mt-0.5 size-3 shrink-0" /> Se o preço subir, quem já assina recebe aviso e só paga o novo valor depois de 30 dias. Se descer, vale na hora.</p>
      )}
      {plan.published && !dirty && <p className="mt-2 flex items-center gap-1 text-[11px] text-emerald-700"><CheckCircle2 className="size-3" /> Publicado como está.</p>}
    </section>
  )
}

function NewPlan({ audience, onSaved }: { audience: 'individual' | 'professional'; onSaved: (m: { kind: 'error' | 'success'; text: string }) => void }) {
  const [name, setName] = useState('')
  const [open, setOpen] = useState(false)
  async function create() {
    const key = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40)
    if (key.length < 2) return
    const { error } = await supabase.rpc('admin_save_plan', { _p: { key, name, audience, limits: { mensagens_ia_mes: 300, pdfs_mes: 5 } } })
    if (error) return onSaved({ kind: 'error', text: errorMessage(error) })
    setOpen(false); setName(''); onSaved({ kind: 'success', text: `Plano "${name}" criado como rascunho.` })
  }
  return open ? (
    <section className="card flex items-center gap-2 !p-4">
      <input className="input" autoFocus placeholder="Nome do novo plano" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void create() }} />
      <button className="btn-primary" onClick={() => void create()}>Criar</button>
    </section>
  ) : (
    <button className="flex min-h-24 items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-stone-300 text-sm font-bold text-stone-500 hover:bg-white/60" onClick={() => setOpen(true)}><Plus className="size-4" /> Novo plano</button>
  )
}
