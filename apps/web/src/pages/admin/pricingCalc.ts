// Calculadora de planos: custo típico e pior caso de cada plano, margem e preço mínimo.
// Tudo em reais por mês. Os parâmetros vêm de pricing_config (editáveis no Admin)
// e o consumo medido vem de admin_cost_measurements().

export interface PricingConfig {
  usd_brl: number; iof_pct: number
  haiku_in: number; haiku_out: number; sonnet_in: number; sonnet_out: number
  msg_cost_usd: number; pdf_cost_usd: number; pdf_cost_worst_usd: number
  wa_cost_usd: number; wa_reacao_cobrada: 'sim' | 'nao' | 'desconhecido'
  uso_tipico_pct: number
  cartao_pct: number; cartao_fixo: number
  imposto_pct: number; fixo_mes: number; assinantes_previstos: number
  margem_minima_pct: number
  outros_ia_usd_tipico?: number; outros_ia_usd_pior?: number; conteudo_mensal_usd?: number
}

/** Outras IA por pessoa (refeições, treinos, receitas, sonhos, categorias) e conteúdo mensal do Místico. */
export interface Extras {
  por_usuario: { h_in: number | null; h_out: number | null; s_in: number | null; s_out: number | null }[]
  usuarios_ativos: number
  conteudo: { h_in: number; h_out: number; s_in: number; s_out: number }
}

export interface Measurements {
  mensagens?: { total: number; revisadas: number; h_in: number | null; h_out: number | null; r_in: number | null; r_out: number | null }
  por_usuario?: { media: number | null; maior: number | null; usuarios: number }
  funcoes?: { fn: string; model: string; n: number; in: number; out: number; max_in: number; max_out: number }[]
  whatsapp?: Record<string, { n: number; cobradas: number; gratis: number }>
  assinantes?: number
}

export interface PlanLimits { mensagens_ia_mes?: number; pdfs_mes?: number; clientes?: number; cliente_extra_cents?: number }

const usd = (c: PricingConfig, model: string, tin: number, tout: number) => {
  const sonnet = model.includes('sonnet')
  return (tin * (sonnet ? c.sonnet_in : c.haiku_in) + tout * (sonnet ? c.sonnet_out : c.haiku_out)) / 1e6
}

/** Custo real medido por mensagem do assistente (US$), ou null se ainda não há dados. */
export function measuredMsgUsd(c: PricingConfig, m: Measurements | null) {
  const x = m?.mensagens
  if (!x || !x.total) return null
  const normal = x.total - x.revisadas
  // Mensagem revisada: metade dos tokens de entrada em cada modelo; a saída maior vai para o Sonnet.
  const h = normal > 0 && x.h_in != null && x.h_out != null ? usd(c, 'haiku', x.h_in, x.h_out) : 0
  const r = x.revisadas > 0 && x.r_in != null && x.r_out != null
    ? usd(c, 'haiku', x.r_in / 2, x.h_out ?? 0) + usd(c, 'sonnet', x.r_in / 2, Math.max(0, x.r_out - (x.h_out ?? 0)))
    : 0
  return (normal * h + x.revisadas * r) / x.total
}

/** Custo medido por leitura de PDF (média e maior), em US$. */
export function measuredPdfUsd(c: PricingConfig, m: Measurements | null) {
  const f = (m?.funcoes ?? []).filter((x) => x.fn === 'finance-doc-parse' || x.fn === 'health-doc-parse')
  const n = f.reduce((s, x) => s + x.n, 0)
  if (!n) return null
  const avg = f.reduce((s, x) => s + x.n * usd(c, x.model, x.in, x.out), 0) / n
  const worst = Math.max(...f.map((x) => usd(c, x.model, x.max_in, x.max_out)))
  return { avg, worst, n }
}

/** O que a Meta informou sobre reações: 'sim' se alguma foi cobrada, 'nao' se já passou de 1.000 no mês e nenhuma foi, senão 'desconhecido'. */
export function measuredReaction(m: Measurements | null): 'sim' | 'nao' | 'desconhecido' {
  const r = m?.whatsapp?.reaction
  if (!r) return 'desconhecido'
  if (r.cobradas > 0) return 'sim'
  const total = Object.values(m?.whatsapp ?? {}).reduce((s, x) => s + x.n, 0)
  return total > 1000 && r.gratis > 0 ? 'nao' : 'desconhecido'
}

const tok = (c: PricingConfig, x: { h_in?: number | null; h_out?: number | null; s_in?: number | null; s_out?: number | null }) =>
  ((x.h_in ?? 0) * c.haiku_in + (x.h_out ?? 0) * c.haiku_out + (x.s_in ?? 0) * c.sonnet_in + (x.s_out ?? 0) * c.sonnet_out) / 1e6

/** Custo medido das "outras IA" por pessoa no mês (média e maior) e do conteúdo mensal compartilhado, em US$. */
export function measuredExtras(c: PricingConfig, x: Extras | null) {
  if (!x) return null
  const per = x.por_usuario.map((u) => tok(c, u))
  const users = Math.max(1, x.usuarios_ativos)
  const content = tok(c, x.conteudo)
  return { avg: per.reduce((a, b) => a + b, 0) / users, max: per.length ? Math.max(...per) : 0, content, users: x.usuarios_ativos, hasData: per.length > 0 }
}

export interface Effective { msgUsd: number; pdfUsd: number; pdfWorstUsd: number; reacao: 'sim' | 'nao' | 'desconhecido'; fx: number; otherTypUsd: number; otherWorstUsd: number; contentUsd: number }
export function effective(c: PricingConfig, m: Measurements | null, useMeasured: boolean, x: Extras | null = null): Effective {
  const mx = useMeasured ? measuredExtras(c, x) : null
  const mm = useMeasured ? measuredMsgUsd(c, m) : null
  const mp = useMeasured ? measuredPdfUsd(c, m) : null
  const mr = useMeasured ? measuredReaction(m) : 'desconhecido'
  return {
    msgUsd: mm ?? c.msg_cost_usd,
    pdfUsd: mp?.avg ?? c.pdf_cost_usd,
    pdfWorstUsd: Math.max(mp?.worst ?? 0, c.pdf_cost_worst_usd),
    reacao: mr !== 'desconhecido' ? mr : c.wa_reacao_cobrada,
    fx: c.usd_brl * (1 + c.iof_pct / 100),
    otherTypUsd: mx?.hasData ? mx.avg : (c.outros_ia_usd_tipico ?? 0.02),
    otherWorstUsd: Math.max(mx?.hasData ? mx.max : 0, c.outros_ia_usd_pior ?? 0.3),
    contentUsd: Math.max(mx?.content ?? 0, c.conteudo_mensal_usd ?? 0.05),
  }
}

export interface PlanCalc {
  price: number
  typical: { ia: number; outras: number; pdf: number; whatsapp: number; taxas: number; fixo: number; total: number; margin: number }
  worst: { ia: number; outras: number; pdf: number; whatsapp: number; taxas: number; fixo: number; total: number; margin: number }
  minPrice: number
  yearlyMonthly: number | null
  yearlyMarginWorst: number | null
}

/** Calcula um plano. Para planos de profissional, soma o consumo dos clientes incluídos (plano cliente_pro). */
export function calcPlan(c: PricingConfig, e: Effective, priceCents: number | null, yearlyCents: number | null, l: PlanLimits, clientLimits: PlanLimits | null): PlanCalc {
  const price = (priceCents ?? 0) / 100
  const clients = l.clientes ?? 0
  const msgs = (l.mensagens_ia_mes ?? 0) + clients * (clientLimits?.mensagens_ia_mes ?? 0)
  const pdfs = (l.pdfs_mes ?? 0) + clients * (clientLimits?.pdfs_mes ?? 0)
  // Custo fixo por assinante: infraestrutura + conteúdo mensal compartilhado (frases e horóscopo).
  const fixedShare = (c.fixo_mes + e.contentUsd * e.fx) / Math.max(1, c.assinantes_previstos)
  const people = 1 + clients
  const usage = c.uso_tipico_pct / 100
  // Pior caso: toda mensagem gera uma resposta cobrada. Típico: se a Meta não cobra reação, só ~20% viram texto cobrado.
  const waFactorTypical = e.reacao === 'nao' ? 0.2 : 1
  const waFactorWorst = e.reacao === 'nao' ? 0.2 : 1

  const build = (p: number, mult: number, pdfUsd: number, waFactor: number, otherUsd: number) => {
    const ia = msgs * mult * e.msgUsd * e.fx
    const outras = people * otherUsd * e.fx
    const pdf = pdfs * mult * pdfUsd * e.fx
    const whatsapp = msgs * mult * waFactor * c.wa_cost_usd * e.fx
    const taxas = p > 0 ? p * (c.cartao_pct + c.imposto_pct) / 100 + c.cartao_fixo : 0
    const total = ia + outras + pdf + whatsapp + taxas + fixedShare
    return { ia, outras, pdf, whatsapp, taxas, fixo: fixedShare, total, margin: p > 0 ? ((p - total) / p) * 100 : -100 }
  }
  const typical = build(price, usage, e.pdfUsd, waFactorTypical, e.otherTypUsd)
  const worst = build(price, 1, e.pdfWorstUsd, waFactorWorst, e.otherWorstUsd)
  // Preço mínimo para a margem mínima no pior caso: p = (custos fixos por assinante) / (1 - margem - taxas%)
  const variable = worst.ia + worst.outras + worst.pdf + worst.whatsapp + c.cartao_fixo + fixedShare
  const denom = 1 - (c.margem_minima_pct + c.cartao_pct + c.imposto_pct) / 100
  const minPrice = denom > 0 ? variable / denom : Infinity

  let yearlyMonthly: number | null = null, yearlyMarginWorst: number | null = null
  if (yearlyCents) {
    yearlyMonthly = yearlyCents / 100 / 12
    const taxasAno = ((yearlyCents / 100) * (c.cartao_pct + c.imposto_pct) / 100 + c.cartao_fixo) / 12
    const totalAno = worst.ia + worst.outras + worst.pdf + worst.whatsapp + taxasAno + fixedShare
    yearlyMarginWorst = ((yearlyMonthly - totalAno) / yearlyMonthly) * 100
  }
  return { price, typical, worst, minPrice, yearlyMonthly, yearlyMarginWorst }
}

export const brl = (n: number) => (Number.isFinite(n) ? n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '—')
export const pct = (n: number | null) => (n == null || !Number.isFinite(n) ? '—' : `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`)
