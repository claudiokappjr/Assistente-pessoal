// Lê o PDF (ou print) exportado de outro app de ciclo menstrual (Flo, Clue, Meu Calendário etc.)
// e devolve as menstruações encontradas para a pessoa CONFERIR antes de salvar.
// Não grava nada: o app mostra a lista e a pessoa confirma. A IA só transcreve.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { encodeBase64 } from 'jsr:@std/encoding@1/base64'
import { logUsage, pdfLimitMessage, pdfQuota } from '../_shared/usage.ts'

const MODEL = Deno.env.get('CYCLE_IMPORT_MODEL') ?? 'claude-sonnet-5-5'
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } })
const MEDIA: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['is_cycle_report', 'app_name', 'cycle_length', 'period_length', 'periods'],
  properties: {
    is_cycle_report: { type: 'boolean', description: 'false se o documento não tiver histórico de menstruação/ciclo.' },
    app_name: { type: 'string', description: 'Nome do app de origem, se aparecer; "" se não.' },
    cycle_length: { type: 'integer', description: 'Duração média do ciclo em dias impressa no relatório; 0 se não houver.' },
    period_length: { type: 'integer', description: 'Duração média da menstruação em dias impressa; 0 se não houver.' },
    periods: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['start', 'end', 'flow', 'symptoms'],
        properties: {
          start: { type: 'string', description: 'Primeiro dia da menstruação AAAA-MM-DD.' },
          end: { type: 'string', description: 'Último dia da menstruação AAAA-MM-DD; "" se não houver.' },
          flow: { type: 'string', enum: ['', 'leve', 'moderado', 'intenso'] },
          symptoms: { type: 'array', items: { type: 'string' }, description: 'Sintomas anotados nesse período, em português; vazio se não houver.' },
        },
      },
    },
  },
}
const SYSTEM = `Você transcreve relatórios exportados de aplicativos de ciclo menstrual (ex.: Flo, Clue, Meu Calendário, Period Tracker) para dados estruturados.
Regras:
- Transcreva só o que está escrito. Não invente datas. Não interprete nem dê orientação de saúde.
- Um item por menstruação (período de sangramento), com o primeiro e o último dia. Se o relatório mostra só "início do ciclo", use como start.
- Datas em AAAA-MM-DD. Se o ano não aparecer em uma linha, use o ano do contexto da tabela/calendário.
- Previsões futuras ("próxima menstruação prevista") NÃO entram.
- Se não houver histórico de ciclo, is_cycle_report = false e periods vazio.`

const date = (s: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s ?? '')) && !Number.isNaN(Date.parse(String(s))) ? String(s) : null)

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405)
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data: auth } = await db.auth.getUser(req.headers.get('Authorization')?.replace('Bearer ', '') ?? '')
  const user = auth?.user
  if (!user) return json({ error: 'Não autenticado' }, 401)
  const { count: active } = await db.from('subscriptions').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('status', 'active')
  if (!active) return json({ error: 'Sua assinatura não está ativa.' }, 402)

  let path = ''
  try { path = String((await req.json()).path ?? '') } catch { return json({ error: 'Corpo inválido' }, 400) }
  if (!path.startsWith(`${user.id}/`) || path.includes('..')) return json({ error: 'Arquivo inválido' }, 403)
  const mediaType = MEDIA[path.split('.').pop()?.toLowerCase() ?? '']
  if (!mediaType) return json({ error: 'Envie PDF, JPG, PNG ou WEBP.' }, 400)
  if (!Deno.env.get('ANTHROPIC_API_KEY')) return json({ error: 'IA não configurada' }, 503)
  const quota = await pdfQuota(db, user.id)
  if (!quota.allowed) return json({ error: pdfLimitMessage(quota), limit_reached: true }, 429)

  const { data: file, error: dl } = await db.storage.from('health-files').download(path)
  if (dl || !file) return json({ error: 'Arquivo não encontrado. Envie de novo.' }, 404)
  const data = encodeBase64(new Uint8Array(await file.arrayBuffer()))
  const doc = mediaType === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: mediaType, data } }
    : { type: 'image', source: { type: 'base64', media_type: mediaType, data } }

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': Deno.env.get('ANTHROPIC_API_KEY')!, 'anthropic-version': '2026-10-21', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: 12000, system: SYSTEM, output_config: { format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: [doc, { type: 'text', text: 'Transcreva o histórico de menstruações deste relatório.' }] }] }),
  })
  const body = await res.json()
  await logUsage(db, user.id, 'cycle-import', MODEL, body?.usage)
  if (!res.ok) { console.error('cycle-import', res.status, body?.error?.message); return json({ error: 'Não consegui ler o arquivo agora. Tente de novo.' }, 502) }
  let out
  try { out = JSON.parse(body.content?.find((c: { type: string }) => c.type === 'text')?.text ?? '') } catch { return json({ error: 'Não consegui entender o arquivo.' }, 502) }
  if (!out.is_cycle_report) return json({ error: 'Não encontrei histórico de menstruação nesse arquivo.' }, 422)

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
  const seen = new Set<string>()
  const periods = (out.periods ?? []).map((p: Record<string, unknown>) => {
    const start = date(p.start)
    let end = date(p.end)
    if (!start || start > today || seen.has(start)) return null
    seen.add(start)
    if (end && (end < start || Date.parse(end) - Date.parse(start) > 15 * 86400000)) end = null
    const flow = ['leve', 'moderado', 'intenso'].includes(String(p.flow)) ? String(p.flow) : null
    const symptoms = ((p.symptoms as string[]) ?? []).map((s) => String(s).trim()).filter(Boolean).slice(0, 15)
    return { start, end, flow, symptoms }
  }).filter(Boolean).sort((a: { start: string }, b: { start: string }) => (a.start < b.start ? -1 : 1))
  if (!periods.length) return json({ error: 'Não encontrei datas de menstruação nesse arquivo.' }, 422)
  const cl = Number(out.cycle_length), pl = Number(out.period_length)
  return json({
    app_name: String(out.app_name ?? '').trim() || null, periods,
    cycle_length: cl >= 18 && cl <= 60 ? cl : null, period_length: pl >= 1 && pl <= 15 ? pl : null,
  })
})
