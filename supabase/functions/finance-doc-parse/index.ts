// Lê PDFs de Finanças enviados pelo usuário ao bucket privado `finance-files` (pasta = id do usuário):
//  - kind = 'extrato': extrato bancário -> lista de lançamentos (data, descrição, valor com sinal).
//  - kind = 'irpf'   : declaração do Imposto de Renda -> bens e direitos + dívidas e ônus.
// Só devolve os dados lidos; o app mostra para o usuário conferir antes de salvar.
// O arquivo é apagado depois da leitura.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { logUsage, pdfLimitMessage, pdfQuota } from '../_shared/usage.ts'

const MODEL = Deno.env.get('FINANCE_DOC_MODEL') ?? 'claude-sonnet-5-5'
const BUCKET = 'finance-files'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const KINDS = ['imovel_urbano', 'imovel_rural', 'renda_fixa', 'acoes', 'fundos', 'previdencia', 'cripto', 'outros_investimentos', 'empresa',
  'veiculo_carro', 'veiculo_moto', 'veiculo_caminhao', 'veiculo_outro', 'atividade_rural', 'conta_saldo', 'outro']
const DEBT_KINDS = ['financiamento_imovel', 'financiamento_veiculo', 'emprestimo', 'consignado', 'cartao', 'cheque_especial', 'consorcio', 'credito_rural', 'outro']

const STATEMENT_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['is_statement', 'bank', 'bank_code', 'agency', 'account_number', 'account_kind', 'account_ref', 'opening_balance', 'closing_balance', 'period_start', 'period_end', 'lines'],
  properties: {
    is_statement: { type: 'boolean', description: 'false se não for extrato bancário ou fatura de cartão.' },
    bank: { type: 'string', description: 'Nome do banco; vazio se não houver.' },
    bank_code: { type: 'string', description: 'Código do banco com 3 dígitos (ex.: 001, 104, 237, 341, 756); vazio se não aparecer nem for óbvio pelo nome.' },
    agency: { type: 'string', description: 'Número da agência como aparece (ex.: 0957 ou 0957-1); vazio se não houver.' },
    account_number: { type: 'string', description: 'Número da conta com dígito (ex.: 6236-7) ou final do cartão; vazio se não houver.' },
    account_kind: { type: 'string', enum: ['corrente', 'poupanca', 'cartao', 'investimento', 'outro'], description: 'Tipo: conta corrente, poupança, fatura de cartão, conta investimento.' },
    account_ref: { type: 'string', description: 'Agência/conta ou final do cartão, como aparece; vazio se não houver.' },
    opening_balance: { type: 'string', description: 'Saldo ANTERIOR (antes do primeiro lançamento), em reais com sinal, ex.: "-125.40"; vazio se o extrato não mostrar.' },
    closing_balance: { type: 'string', description: 'Saldo FINAL do período, em reais com sinal; vazio se não mostrar.' },
    period_start: { type: 'string', description: 'AAAA-MM-DD ou vazio.' },
    period_end: { type: 'string', description: 'AAAA-MM-DD ou vazio.' },
    lines: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['date', 'description', 'amount'],
        properties: {
          date: { type: 'string', description: 'AAAA-MM-DD' },
          description: { type: 'string', description: 'Histórico/descrição exatamente como no extrato.' },
          amount: { type: 'number', description: 'Valor em reais com sinal: saída/débito/compra NEGATIVO, entrada/crédito POSITIVO.' },
        },
      },
    },
  },
}

const IRPF_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['is_irpf', 'calendar_year', 'assets', 'debts'],
  properties: {
    is_irpf: { type: 'boolean', description: 'false se não for declaração de IRPF.' },
    calendar_year: { type: 'string', description: 'Ano-calendário (ex.: 2025).' },
    assets: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['group_code', 'item_code', 'kind', 'name', 'description', 'value_prev', 'value_current', 'identifier'],
        properties: {
          group_code: { type: 'string', description: 'Grupo do bem (ex.: 01, 02, 03, 04, 06, 07, 08, 99).' },
          item_code: { type: 'string', description: 'Código do bem dentro do grupo (ex.: 11, 01).' },
          kind: { type: 'string', enum: KINDS, description: 'Classificação no app. Imóvel rural = terra nua, fazenda, sítio; contas correntes e poupança = conta_saldo; quotas/ações de empresa fechada = empresa; ações em bolsa = acoes.' },
          name: { type: 'string', description: 'Nome curto e claro (ex.: "Apartamento Rua X", "CDB Banco Y", "Hilux 2020", "Quotas Empresa Z").' },
          description: { type: 'string', description: 'Discriminação completa como na declaração.' },
          value_prev: { type: 'number', description: 'Situação em 31/12 do ano anterior, em reais (0 se vazio).' },
          value_current: { type: 'number', description: 'Situação em 31/12 do ano-calendário, em reais (0 se vazio).' },
          identifier: { type: 'string', description: 'CNPJ, placa/RENAVAM, matrícula/inscrição, ticker ou conta, se houver; vazio se não.' },
        },
      },
    },
    debts: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['code', 'kind', 'name', 'creditor', 'description', 'value_prev', 'value_current'],
        properties: {
          code: { type: 'string' },
          kind: { type: 'string', enum: DEBT_KINDS },
          name: { type: 'string' },
          creditor: { type: 'string', description: 'Credor (banco/pessoa), se houver.' },
          description: { type: 'string' },
          value_prev: { type: 'number' },
          value_current: { type: 'number' },
        },
      },
    },
  },
}

const STATEMENT_SYSTEM = `Você transcreve extratos bancários e faturas de cartão brasileiros para dados estruturados.
- Uma linha por lançamento. Ignore linhas de saldo ("SALDO ANTERIOR", "SALDO DO DIA", "S A L D O"), totais e cabeçalhos.
- Valor com sinal: débito/saída/compra/pagamento negativo; crédito/entrada positivo. Em fatura de cartão, compras são negativas e pagamentos da fatura positivos.
- Datas em AAAA-MM-DD. Se o extrato só mostra dia/mês, use o ano do período.
- Mantenha a descrição como está no documento. Não invente lançamentos.
- Leia o cabeçalho: banco, agência, número da conta e tipo de conta. Leia o "SALDO ANTERIOR" (saldo de abertura) e o saldo final, se aparecerem. Não calcule nem invente saldos: deixe vazio se não estiver escrito.`

const IRPF_SYSTEM = `Você transcreve a Declaração de Imposto de Renda Pessoa Física (Receita Federal do Brasil).
Leia as fichas "Declaração de Bens e Direitos" e "Dívidas e Ônus Reais". Para cada item, transcreva o grupo/código,
a discriminação, e os valores em 31/12 do ano anterior e do ano-calendário. Não invente itens.
Classifique cada bem no campo "kind" de acordo com o grupo e a descrição:
- Grupo 01 (imóveis): terra nua, fazenda, sítio, chácara rural = imovel_rural; demais = imovel_urbano.
- Grupo 02 (móveis): automóvel = veiculo_carro; motocicleta = veiculo_moto; caminhão = veiculo_caminhao; trator, máquinas, implementos agrícolas, rebanho = atividade_rural; outros veículos = veiculo_outro; demais = outro.
- Grupo 03 (participações): ações em bolsa = acoes; quotas de empresa = empresa.
- Grupo 04 (aplicações): CDB, LCI, LCA, Tesouro, debêntures, poupança aplicada = renda_fixa.
- Grupo 06 (depósitos à vista): conta corrente, poupança, dinheiro em espécie = conta_saldo.
- Grupo 07 (fundos) = fundos; Grupo 08 (criptoativos) = cripto; previdência (PGBL/VGBL) = previdencia.
- Outros = outros_investimentos ou outro.`

function encodeBase64(bytes: Uint8Array) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const date = (s: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s ?? '')) ? String(s) : null)
const str = (s: unknown) => String(s ?? '').trim() || null
const cents = (n: unknown) => { const v = Number(n); return Number.isFinite(v) ? Math.round(v * 100) : 0 }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405)
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const token = req.headers.get('Authorization')?.replace('Bearer ', '')
  const { data: auth } = await db.auth.getUser(token ?? '')
  const user = auth?.user
  if (!user) return json({ error: 'Não autenticado' }, 401)
  const { count: active } = await db.from('subscriptions').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('status', 'active')
  if (!active) return json({ error: 'Sua assinatura não está ativa.' }, 402)

  let path = '', kind = ''
  try { const b = await req.json(); path = String(b.path ?? ''); kind = String(b.kind ?? '') } catch { return json({ error: 'Corpo inválido' }, 400) }
  if (!['extrato', 'irpf'].includes(kind)) return json({ error: 'Tipo inválido' }, 400)
  if (!path.startsWith(`${user.id}/`) || path.includes('..') || !path.toLowerCase().endsWith('.pdf')) return json({ error: 'Arquivo inválido' }, 403)
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!apiKey) return json({ error: 'IA não configurada' }, 503)
  const quota = await pdfQuota(db, user.id)
  if (!quota.allowed) return json({ error: pdfLimitMessage(quota), limit_reached: true }, 429)

  const { data: file, error: dlErr } = await db.storage.from(BUCKET).download(path)
  if (dlErr || !file) return json({ error: 'Arquivo não encontrado. Envie de novo.' }, 404)
  const data = encodeBase64(new Uint8Array(await file.arrayBuffer()))
  const cleanup = () => db.storage.from(BUCKET).remove([path])

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2026-10-21', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODEL, max_tokens: 32000,
      system: kind === 'extrato' ? STATEMENT_SYSTEM : IRPF_SYSTEM,
      output_config: { format: { type: 'json_schema', schema: kind === 'extrato' ? STATEMENT_SCHEMA : IRPF_SCHEMA } },
      messages: [{ role: 'user', content: [
        { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } },
        { type: 'text', text: kind === 'extrato' ? 'Transcreva os lançamentos deste extrato.' : 'Transcreva os bens e as dívidas desta declaração.' },
      ] }],
    }),
  })
  const body = await res.json()
  await cleanup()
  await logUsage(db, user.id, 'finance-doc-parse', MODEL, body?.usage)
  if (!res.ok) { console.error('finance-doc-parse', res.status, body?.error?.message); return json({ error: 'Não consegui ler o arquivo agora. Tente de novo em instantes.' }, 502) }
  let out
  try { out = JSON.parse(body.content?.find((c: { type: string }) => c.type === 'text')?.text ?? '') } catch { return json({ error: 'Não consegui entender o arquivo.' }, 502) }

  if (kind === 'extrato') {
    if (!out.is_statement) return json({ error: 'Não encontrei um extrato bancário nesse PDF.' }, 422)
    const lines = (out.lines ?? []).map((l: Record<string, unknown>) => ({ date: date(l.date), description: str(l.description), amount_cents: cents(l.amount) }))
      .filter((l: { date: string | null; description: string | null; amount_cents: number }) => l.date && l.description && l.amount_cents !== 0)
    const bal = (v: unknown) => { const t = String(v ?? '').trim(); if (!t) return null; const n = Number(t.replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) : null }
    return json({
      bank: str(out.bank), bank_code: /^\d{3}$/.test(String(out.bank_code ?? '')) ? out.bank_code : null, agency: str(out.agency), account_number: str(out.account_number),
      account_kind: ['corrente', 'poupanca', 'cartao', 'investimento', 'outro'].includes(String(out.account_kind)) ? out.account_kind : null,
      account_ref: str(out.account_ref), opening_cents: bal(out.opening_balance), closing_cents: bal(out.closing_balance),
      period_start: date(out.period_start), period_end: date(out.period_end), lines,
    })
  }
  if (!out.is_irpf) return json({ error: 'Não encontrei uma declaração de Imposto de Renda nesse PDF.' }, 422)
  const assets = (out.assets ?? []).map((a: Record<string, unknown>) => ({
    group_code: str(a.group_code), item_code: str(a.item_code), kind: KINDS.includes(String(a.kind)) ? a.kind : 'outro',
    name: str(a.name) ?? str(a.description)?.slice(0, 80) ?? 'Bem', description: str(a.description),
    value_prev_cents: cents(a.value_prev), value_cents: cents(a.value_current), identifier: str(a.identifier),
  }))
  const debts = (out.debts ?? []).map((d: Record<string, unknown>) => ({
    code: str(d.code), kind: DEBT_KINDS.includes(String(d.kind)) ? d.kind : 'outro', name: str(d.name) ?? 'Dívida',
    creditor: str(d.creditor), description: str(d.description), value_prev_cents: cents(d.value_prev), value_cents: cents(d.value_current),
  }))
  return json({ calendar_year: str(out.calendar_year), assets, debts })
})
