// Finanças: tipos, leitura de extratos (OFX/CSV) e cálculo de custo/lucro do patrimônio.
export interface Bank { id: string; name: string; code: string | null; cnpj: string | null }
export interface Account { id: string; owner_id: string; name: string; kind: string; bank: string | null; bank_id: string | null; agency: string | null; account_number: string | null; name_is_auto?: boolean; bank_code: string | null; account_ref: string | null; opening_balance_cents: number; opening_on: string | null; archived: boolean; irpf_year: number | null; irpf_value_prev_cents: number | null; irpf_value_cents: number | null; irpf_code: string | null; notes: string | null }
export interface Category { id: string; name: string; kind: 'despesa' | 'receita' | 'transferencia'; color: string | null; archived: boolean; affects_balance: boolean; merged_into?: string | null }
export type PayerKind = 'empregador' | 'cliente' | 'inquilino' | 'fonte_pagadora' | 'outro'
export const PAYER_KINDS: Record<PayerKind, string> = { empregador: 'Empregador', cliente: 'Cliente', inquilino: 'Inquilino', fonte_pagadora: 'Fonte pagadora', outro: 'Outro' }
export interface Payer { id: string; name: string; kind: PayerKind; document: string | null; notes: string | null; archived: boolean }
export interface Project { id: string; name: string; description: string | null; budget_cents: number | null; started_on: string | null; status: string }
export interface Asset {
  id: string; name: string; kind: string; subtype: string | null; ticker: string | null; project_id: string | null; acquired_on: string | null
  current_value_cents: number | null; valued_on: string | null; status: 'ativo' | 'vendido'; irpf_code: string | null
  irpf_value_prev_cents: number | null; irpf_value_cents: number | null; irpf_year: number | null; details: Record<string, string>; notes: string | null
}
export interface AssetEntry { id: string; asset_id: string; kind: 'compra' | 'venda' | 'rendimento' | 'despesa' | 'avaliacao'; entry_on: string; quantity: number | null; amount_cents: number; fees_cents: number; transaction_id: string | null; notes: string | null }
export interface Debt {
  id: string; name: string; kind: string; creditor: string | null; principal_cents: number; rate_percent: number | null; rate_period: 'mes' | 'ano'
  amortization: string | null; installments_total: number | null; installment_cents: number | null; first_due_on: string | null; started_on: string | null
  asset_id: string | null; project_id: string | null; status: string; notes: string | null
  irpf_year: number | null; irpf_value_prev_cents: number | null; irpf_value_cents: number | null
}
export interface DebtPayment { id: string; debt_id: string; paid_on: string; amount_cents: number; principal_cents: number | null; interest_cents: number | null; installment_no: number | null; transaction_id: string | null }
export interface Tx {
  id: string; kind: 'despesa' | 'receita'; status: string; amount_cents: number; occurred_on: string; due_on: string | null; description: string
  category: string | null; category_id: string | null; account_id: string | null; asset_id: string | null; project_id: string | null; debt_id: string | null
  payer_id: string | null; forecast_id?: string | null; was_forecast?: boolean; installments?: number | null; reconciled: boolean; auto_reconciled: boolean; payment_method: string | null; notes: string | null
}
export interface StatementLine { id: string; account_id: string; posted_on: string; amount_cents: number; description: string; fitid: string; status: 'pendente' | 'conciliado' | 'ignorado'; transaction_id: string | null; draft: Partial<{ category_id: string; description: string; asset_id: string; asset_entry_kind: string; project_id: string; debt_id: string; payer_id: string; transfer_account_id: string; learn: boolean; ai: boolean }> | null }
export interface Rule { id: string; pattern: string; kind: 'despesa' | 'receita'; category_id: string | null; description: string | null; asset_id: string | null; asset_entry_kind: string | null; project_id: string | null; debt_id: string | null; payer_id: string | null; transfer_account_id: string | null; auto: boolean; hits: number }

export const ACCOUNT_KINDS: Record<string, string> = { corrente: 'Conta corrente', poupanca: 'Poupança', cartao: 'Cartão de crédito', investimento: 'Conta investimento', carteira: 'Dinheiro / carteira', outro: 'Outra' }

export const ASSET_GROUPS: { key: string; label: string; color: string; kinds: [string, string][] }[] = [
  { key: 'imoveis', label: 'Imóveis', color: 'bg-amber-500', kinds: [['imovel_urbano', 'Imóvel urbano'], ['imovel_rural', 'Imóvel rural']] },
  { key: 'acoes', label: 'Ações', color: 'bg-emerald-600', kinds: [['acoes', 'Ações']] },
  { key: 'fundos', label: 'Fundos e FIIs', color: 'bg-teal-500', kinds: [['fundos', 'Fundos e FIIs']] },
  { key: 'investimentos', label: 'Outros investimentos', color: 'bg-emerald-400', kinds: [['renda_fixa', 'Renda fixa'], ['previdencia', 'Previdência'], ['cripto', 'Criptoativos'], ['outros_investimentos', 'Outros investimentos'], ['conta_saldo', 'Saldo em conta']] },
  { key: 'empresas', label: 'Empresas', color: 'bg-sky-500', kinds: [['empresa', 'Participação em empresa']] },
  { key: 'veiculos', label: 'Veículos', color: 'bg-violet-500', kinds: [['veiculo_carro', 'Carro'], ['veiculo_moto', 'Moto'], ['veiculo_caminhao', 'Caminhão'], ['veiculo_outro', 'Outro veículo']] },
  { key: 'rural', label: 'Atividade rural', color: 'bg-lime-600', kinds: [['atividade_rural', 'Máquinas, rebanho, lavoura']] },
  { key: 'outros', label: 'Outros bens', color: 'bg-stone-400', kinds: [['outro', 'Outro bem']] },
]
export const ASSET_KIND_LABEL: Record<string, string> = Object.fromEntries(ASSET_GROUPS.flatMap((g) => g.kinds))
export const groupOf = (kind: string) => ASSET_GROUPS.find((g) => g.kinds.some(([k]) => k === kind)) ?? ASSET_GROUPS[ASSET_GROUPS.length - 1]
/** Tipos negociados por quantidade (preço médio). */
export const QTY_KINDS = new Set(['acoes', 'fundos', 'cripto'])

export const ENTRY_KINDS: Record<AssetEntry['kind'], string> = { compra: 'Compra / aporte', venda: 'Venda / resgate', rendimento: 'Rendimento / receita', despesa: 'Despesa do bem', avaliacao: 'Avaliação (valor de mercado)' }

export const DEBT_KINDS: Record<string, string> = {
  financiamento_imovel: 'Financiamento de imóvel', financiamento_veiculo: 'Financiamento de veículo', emprestimo: 'Empréstimo', consignado: 'Consignado',
  cartao: 'Cartão de crédito', cheque_especial: 'Cheque especial', consorcio: 'Consórcio', credito_rural: 'Crédito rural', outro: 'Outra dívida',
}

// ------------------------------------------------------------------ números
export const parseMoney = (s: string) => {
  const t = s.trim().replace(/[R$\s]/g, '')
  if (!t) return null
  const n = /,\d{1,2}$/.test(t) ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t.replace(/,/g, ''))
  return Number.isFinite(n) ? Math.round(n * 100) : null
}
export const centsToInput = (c: number | null | undefined) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ','))
export const br = (iso: string | null | undefined) => (iso ? iso.split('-').reverse().join('/') : '')

// ------------------------------------------------------------------ posição de um bem (preço médio)
export interface Position { qty: number; cost: number; invested: number; realized: number; income: number; expenses: number; market: number | null; value: number; unrealized: number; result: number; avgPrice: number | null }
/**
 * Custo pelo preço médio (regra da Receita para ações): cada compra soma quantidade e custo;
 * cada venda baixa o custo médio da quantidade vendida e gera lucro/prejuízo.
 * Sem quantidade: resgate abaixo do custo devolve capital; acima, o excedente é lucro.
 */
export function position(asset: Pick<Asset, 'status' | 'current_value_cents'>, entries: AssetEntry[]): Position {
  let qty = 0, cost = 0, invested = 0, realized = 0, income = 0, expenses = 0, market: number | null = null
  for (const e of [...entries].sort((a, b) => a.entry_on.localeCompare(b.entry_on))) {
    if (e.kind === 'compra') { qty += Number(e.quantity ?? 0); cost += e.amount_cents + e.fees_cents; invested += e.amount_cents + e.fees_cents }
    else if (e.kind === 'venda') {
      const net = e.amount_cents - e.fees_cents
      if (e.quantity && qty > 0) {
        const q = Math.min(Number(e.quantity), qty)
        const sold = (cost / qty) * q
        realized += net - sold; cost -= sold; qty -= q
      } else if (net >= cost) { realized += net - cost; cost = 0; qty = 0 }
      else cost -= net
    } else if (e.kind === 'rendimento') income += e.amount_cents
    else if (e.kind === 'despesa') expenses += e.amount_cents
    else if (e.kind === 'avaliacao') market = e.amount_cents
  }
  const active = asset.status === 'ativo'
  const mk = market ?? asset.current_value_cents ?? null
  const value = active ? (mk ?? cost) : 0
  const unrealized = active && mk != null ? mk - cost : 0
  return { qty, cost: Math.round(cost), invested, realized: Math.round(realized), income, expenses, market: mk, value: Math.round(value), unrealized: Math.round(unrealized), result: Math.round(realized + income - expenses + unrealized), avgPrice: qty > 0 ? cost / qty : null }
}

// ------------------------------------------------------------------ leitura de extratos
export interface ParsedLine { posted_on: string; description: string; amount_cents: number; fitid: string }
export interface Parsed {
  lines: ParsedLine[]; bank?: string | null; account_ref?: string | null
  /** Dados da conta lidos do arquivo (para cadastrar a conta direto na importação). */
  bank_code?: string | null; agency?: string | null; account_number?: string | null; account_kind?: string | null
  /** Saldo antes do primeiro lançamento (lido ou estimado) e saldo final, em centavos. */
  opening_cents?: number | null; closing_cents?: number | null
}

export function decodeFile(buf: ArrayBuffer) {
  const utf = new TextDecoder('utf-8').decode(buf)
  return utf.includes('�') ? new TextDecoder('windows-1252').decode(buf) : utf
}

const normDesc = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()
/** Identificador estável para linhas sem FITID (PDF/CSV): data|valor|descrição|ocorrência. */
export function withFitids(lines: Omit<ParsedLine, 'fitid'>[], prefix: string): ParsedLine[] {
  const seen = new Map<string, number>()
  return lines.map((l) => {
    const k = `${l.posted_on}|${l.amount_cents}|${normDesc(l.description)}`
    const n = (seen.get(k) ?? 0) + 1
    seen.set(k, n)
    return { ...l, fitid: `${prefix}:${k}|${n}`.slice(0, 250) }
  })
}

/** Banco, agência, conta, tipo e saldos do cabeçalho do OFX. Saldo inicial = saldo final − soma dos lançamentos. */
function ofxAccount(text: string, sum: number): Partial<Parsed> {
  const tag = (t: string) => text.match(new RegExp(`<${t}>([^<\r\n]*)`, 'i'))?.[1]?.trim() ?? ''
  const isCard = /<CREDITCARDMSGSRSV1>|<CCACCTFROM>/i.test(text)
  const type = tag('ACCTTYPE').toUpperCase()
  const code = tag('BANKID').replace(/\D/g, '')
  const bal = text.match(/<LEDGERBAL>[\s\S]*?<BALAMT>([^<\r\n]*)/i)?.[1]?.trim() ?? ''
  const closing = bal ? Math.round(Number(bal.replace(',', '.')) * 100) : NaN
  return {
    bank_code: code ? code.slice(-3).padStart(3, '0') : null,
    agency: tag('BRANCHID') || null,
    account_number: tag('ACCTID') || null,
    account_kind: isCard ? 'cartao' : type === 'SAVINGS' ? 'poupanca' : type === 'MONEYMRKT' ? 'investimento' : 'corrente',
    closing_cents: Number.isFinite(closing) ? closing : null,
    opening_cents: Number.isFinite(closing) ? closing - sum : null,
  }
}

export function parseOFX(text: string): Parsed {
  const tag = (block: string, t: string) => block.match(new RegExp(`<${t}>([^<\\r\\n]*)`, 'i'))?.[1]?.trim() ?? ''
  const blocks = text.split(/<STMTTRN>/i).slice(1).map((b) => b.split(/<\/STMTTRN>/i)[0])
  const raw = blocks.map((b) => {
    const d = tag(b, 'DTPOSTED')
    const posted = /^\d{8}/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : ''
    const amt = Number(tag(b, 'TRNAMT').replace(',', '.'))
    const desc = [tag(b, 'NAME'), tag(b, 'MEMO')].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' — ') || tag(b, 'TRNTYPE') || 'Lançamento'
    return { posted_on: posted, description: desc, amount_cents: Math.round(amt * 100), fitid: tag(b, 'FITID') }
  }).filter((l) => l.posted_on && l.amount_cents)
  const noId = raw.filter((l) => !l.fitid)
  const ids = withFitids(noId, 'ofx')
  let i = 0
  return {
    lines: raw.map((l) => (l.fitid ? { ...l, fitid: `ofx:${l.fitid}:${l.posted_on}:${l.amount_cents}` } : ids[i++])),
    bank: tag(text, 'ORG') || tag(text, 'BANKID') || null, account_ref: tag(text, 'ACCTID') || null,
    ...ofxAccount(text, raw.reduce((s, l) => s + l.amount_cents, 0)),
  }
}

/** CSV de banco: procura colunas de data, descrição e valor (ou débito/crédito). */
export function parseCSV(text: string): Parsed {
  const rows = text.split(/\r?\n/).filter((r) => r.trim())
  if (!rows.length) return { lines: [] }
  const sep = (rows[0].match(/;/g)?.length ?? 0) >= (rows[0].match(/,/g)?.length ?? 0) ? ';' : ','
  const split = (r: string) => {
    const out: string[] = []; let cur = '', q = false
    for (const ch of r) { if (ch === '"') q = !q; else if (ch === sep && !q) { out.push(cur); cur = '' } else cur += ch }
    out.push(cur); return out.map((c) => c.trim())
  }
  const hi = rows.findIndex((r) => /data/i.test(r) && /(valor|d[eé]bito|cr[eé]dito)/i.test(r))
  if (hi < 0) throw new Error('Não encontrei as colunas de data e valor no CSV.')
  const h = split(rows[hi]).map((c) => c.toLowerCase())
  const di = h.findIndex((c) => /data/.test(c))
  const si = h.findIndex((c) => /(hist|descri|lan[cç]amento|estabelecimento)/.test(c))
  const vi = h.findIndex((c) => /^valor|valor \(r\$\)|valor$/.test(c))
  const dbi = h.findIndex((c) => /d[eé]bito/.test(c)), cri = h.findIndex((c) => /cr[eé]dito/.test(c))
  const toDate = (s: string) => {
    const m = s.match(/(\d{2})\/(\d{2})\/(\d{2,4})/)
    if (m) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2]}-${m[1]}`
    return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : ''
  }
  const lines = rows.slice(hi + 1).map(split).map((c) => {
    let v: number | null = null
    if (vi >= 0) v = parseMoney(c[vi] ?? '')
    else { const d = parseMoney(c[dbi] ?? ''), cr = parseMoney(c[cri] ?? ''); v = cr ? Math.abs(cr) : d ? -Math.abs(d) : null }
    return { posted_on: toDate(c[di] ?? ''), description: (si >= 0 ? c[si] : c.filter((_, k) => k !== di && k !== vi).join(' ')) || 'Lançamento', amount_cents: v ?? 0 }
  }).filter((l) => l.posted_on && l.amount_cents)
  return { lines: withFitids(lines, 'csv') }
}

/** Bens agrupados por tipo (Imóveis, Ações, Veículos…) para as listas de escolha, na ordem do patrimônio. */
export function assetOptions(assets: { id: string; name: string; kind: string; status: string }[], prefix = '') {
  const order = new Map(ASSET_GROUPS.map((g, i) => [g.key, i]))
  return assets.filter((a) => a.status === 'ativo')
    .map((a) => { const g = groupOf(a.kind); return { value: `${prefix}${a.id}`, label: a.name, group: g.label, hint: g.kinds.find(([k]) => k === a.kind)?.[1], o: order.get(g.key) ?? 99 } })
    .sort((x, y) => x.o - y.o || x.label.localeCompare(y.label))
    .map(({ o: _o, ...rest }) => rest)
}
