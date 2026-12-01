// Sugere categorias para linhas de extrato ainda sem sugestão (primeira importação, nomes novos).
// A IA só escolhe entre as categorias da pessoa e só quando tem certeza; senão deixa em branco.
// Nada é conciliado aqui: a sugestão vai como rascunho na linha, para a pessoa conferir.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { logUsage } from '../_shared/usage.ts'

const MODEL = Deno.env.get('FIN_SUGGEST_MODEL') ?? 'claude-haiku-5-5'
const MIN_CONFIDENCE = 0.85
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['n', 'category', 'confidence'],
        properties: {
          n: { type: 'integer', description: 'Número da linha.' },
          category: { type: 'string', description: 'Nome EXATO de uma categoria da lista, ou vazio se não tiver certeza.' },
          confidence: { type: 'number', description: 'De 0 a 1.' },
        },
      },
    },
  },
}

const SYSTEM = `Você classifica lançamentos de extrato bancário brasileiro nas categorias da própria pessoa.
Regras:
- Use SOMENTE nomes da lista de categorias recebida, exatamente como escritos. Saída (valor negativo) só em categorias de despesa; entrada (positivo) só em receita.
- Transferências entre contas, aplicações, resgates e pagamentos de fatura de cartão: deixe vazio (a pessoa indica a conta).
- Só sugira quando a descrição deixar claro o tipo de gasto/receita (ex.: posto de combustível, supermercado, farmácia, restaurante, tarifa bancária, conta de luz, salário, rendimento).
- Pix/TED para pessoa física sem pista do motivo, nomes que não dizem o que é, ou qualquer dúvida: category vazio e confidence baixa. É melhor não sugerir do que errar.
- Não invente categorias.`

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405)
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data: auth } = await db.auth.getUser(req.headers.get('Authorization')?.replace('Bearer ', '') ?? '')
  const user = auth?.user
  if (!user) return json({ error: 'Não autenticado' }, 401)
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!apiKey) return json({ suggested: 0 })

  let ids: string[] = []
  try { const b = await req.json(); ids = (Array.isArray(b.line_ids) ? b.line_ids : []).map(String).slice(0, 200) } catch { return json({ error: 'Corpo inválido' }, 400) }
  if (!ids.length) return json({ suggested: 0 })

  // Só linhas da própria pessoa, pendentes e ainda sem categoria no rascunho.
  const { data: lines } = await db.from('fin_statement_lines').select('id, description, amount_cents, draft')
    .eq('owner_id', user.id).eq('status', 'pendente').in('id', ids)
  const todo = (lines ?? []).filter((l) => !(l.draft as { category_id?: string } | null)?.category_id)
  if (!todo.length) return json({ suggested: 0 })
  const { data: cats } = await db.from('fin_categories').select('id, name, kind, archived, merged_into, affects_balance').eq('owner_id', user.id)
  const active = (cats ?? []).filter((c) => !c.archived && !c.merged_into)
  if (!active.length) return json({ suggested: 0 })

  const list = ['Despesas: ' + active.filter((c) => c.kind === 'despesa').map((c) => c.name).join(' | '),
    'Receitas: ' + active.filter((c) => c.kind === 'receita').map((c) => c.name).join(' | ')].join('\n')
  const rows = todo.map((l, i) => `${i + 1}. ${l.amount_cents < 0 ? 'SAÍDA' : 'ENTRADA'} | ${String(l.description).slice(0, 120)}`).join('\n')

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2026-10-21', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODEL, max_tokens: 8000, system: SYSTEM,
      output_config: { format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: `Categorias da pessoa:\n${list}\n\nLançamentos:\n${rows}` }],
    }),
  })
  const body = await res.json()
  await logUsage(db, user.id, 'fin-suggest-categories', MODEL, body?.usage)
  if (!res.ok) { console.error('fin-suggest', res.status, body?.error?.message); return json({ suggested: 0 }) }
  let out: { items: { n: number; category: string; confidence: number }[] }
  try { out = JSON.parse(body.content?.find((c: { type: string }) => c.type === 'text')?.text ?? '') } catch { return json({ suggested: 0 }) }

  let n = 0
  for (const it of out.items ?? []) {
    const l = todo[it.n - 1]
    if (!l || !it.category || (Number(it.confidence) || 0) < MIN_CONFIDENCE) continue
    const kind = l.amount_cents < 0 ? 'despesa' : 'receita'
    const c = active.find((x) => x.name === it.category && x.kind === kind)
    if (!c) continue
    const draft = { ...((l.draft as Record<string, unknown>) ?? {}), category_id: c.id, ai: true, learn: true }
    const { error } = await db.from('fin_statement_lines').update({ draft }).eq('id', l.id).eq('owner_id', user.id).eq('status', 'pendente')
    if (!error) n++
  }
  return json({ suggested: n, analyzed: todo.length })
})
