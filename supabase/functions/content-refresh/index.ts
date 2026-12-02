// Gera o conteúdo do mês do Místico, UMA VEZ para todos os usuários (barato):
//  - uma frase motivacional por dia (nunca repete: o banco recusa frase igual);
//  - um horóscopo curto por dia para cada um dos 12 signos.
// Chamada pelo banco (agendamento mensal ou quando falta o conteúdo do dia), com chave interna.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { logUsage } from '../_shared/usage.ts'

const MODEL = Deno.env.get('CONTENT_MODEL') ?? 'claude-haiku-5-5'
const SIGNS: [string, string][] = [
  ['aries', 'Áries'], ['touro', 'Touro'], ['gemeos', 'Gêmeos'], ['cancer', 'Câncer'], ['leao', 'Leão'], ['virgem', 'Virgem'],
  ['libra', 'Libra'], ['escorpiao', 'Escorpião'], ['sagitario', 'Sagitário'], ['capricornio', 'Capricórnio'], ['aquario', 'Aquário'], ['peixes', 'Peixes'],
]
// Tom da frase do dia para cada fé (a pessoa escolhe no Místico). Para as fés cristãs, a frase
// vem de um versículo (paráfrase curta) com a referência, para a pessoa poder conferir na Bíblia.
const FAITHS: Record<string, string> = {
  catolica: 'Fé católica: cada frase é inspirada em um versículo bíblico conhecido (pode ser uma paráfrase fiel e curta) e termina com a referência entre parênteses, com capítulo e versículo (ex.: "(Salmo 23,1)"). Tom de confiança em Deus e gratidão.',
  evangelica: 'Fé evangélica: cada frase é inspirada em um versículo bíblico conhecido (paráfrase fiel e curta) e termina com a referência entre parênteses, com capítulo e versículo (ex.: "(Filipenses 4:13)"). Tom de confiança em Deus e em Jesus.',
  protestante: 'Fé cristã protestante: cada frase é inspirada em um versículo bíblico conhecido (paráfrase fiel e curta) e termina com a referência entre parênteses, com capítulo e versículo (ex.: "(Romanos 8:28)"). Tom de graça, fé e esperança.',
  espirita: 'Tom espírita: caridade, evolução, amor ao próximo e serenidade; pode mencionar ideias do Espiritismo de forma respeitosa.',
  matriz_africana: 'Tom de religiões de matriz africana (Umbanda e Candomblé): axé, força dos orixás e da natureza, ancestralidade, com respeito.',
  judaica: 'Tom de fé judaica: esperança, sabedoria, gratidão e tikun olam (melhorar o mundo), com respeito.',
  budista: 'Tom budista: atenção plena, compaixão, impermanência e serenidade.',
  islamica: 'Tom de fé islâmica: confiança em Deus (Allah), paciência, gratidão e generosidade, com respeito.',
  espiritualizada: 'Tom espiritualizado sem religião específica: gratidão ao universo, intuição, energia boa e propósito.',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const LIST = (desc: string) => ({
  type: 'object', additionalProperties: false, required: ['items'],
  properties: { items: { type: 'array', items: { type: 'string' }, description: desc } },
})

async function ask(system: string, user: string, desc: string) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': Deno.env.get('ANTHROPIC_API_KEY') ?? '', 'anthropic-version': '2026-10-21', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: 8000, system, output_config: { format: { type: 'json_schema', schema: LIST(desc) } }, messages: [{ role: 'user', content: user }] }),
  })
  const body = await res.json()
  if (!res.ok) throw new Error(`Claude ${res.status}: ${body?.error?.message ?? ''}`)
  const out = JSON.parse(body.content?.find((c: { type: string }) => c.type === 'text')?.text ?? '{}') as { items?: string[] }
  return { items: (out.items ?? []).map((s) => String(s).trim()).filter((s) => s.length >= 5 && s.length <= 600), usage: body.usage }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405)
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data: ok } = await db.rpc('check_internal_key', { _key: req.headers.get('x-internal-key') ?? '' })
  if (ok !== true) return json({ error: 'Não autorizado' }, 401)
  if (!Deno.env.get('ANTHROPIC_API_KEY')) return json({ error: 'IA não configurada' }, 503)

  let month = ''
  try { month = String((await req.json()).month ?? '') } catch { /* vazio */ }
  if (!/^\d{4}-\d{2}$/.test(month)) month = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(new Date())
  const [y, m] = month.split('-').map(Number)
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const dates = Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
  const result = { frases: 0, signos: 0 }

  // 1) Frases: geral (sem religião) e uma versão para cada fé em uso. Só os dias que faltam;
  // manda as últimas usadas para a IA não repetir.
  const { data: inUse } = await db.rpc('mystic_faiths_in_use')
  const faiths = ['', ...((inUse ?? []) as string[]).filter((f) => FAITHS[f])]
  async function phrases(faith: string) {
    const { data: have } = await db.from('daily_content').select('day').eq('kind', 'frase').eq('faith', faith).gte('day', dates[0]).lte('day', dates[days - 1])
    let missing = dates.filter((d) => !(have ?? []).some((h) => h.day === d))
    for (let attempt = 0; attempt < 3 && missing.length; attempt++) {
      const { data: recent } = await db.from('daily_content').select('text').eq('kind', 'frase').eq('faith', faith).order('day', { ascending: false }).limit(120)
      const tone = faith ? FAITHS[faith] : 'Tom positivo, acolhedor e prático; sem referência religiosa, sem clichê, promessas, culpa ou cobrança.'
      const r = await ask(
        `Você escreve frases motivacionais curtas em português do Brasil para um app de bem-estar. ${tone} Frases originais, de 8 a 30 palavras. Respeitosas, sem julgar outras crenças, sem promessas de cura ou de dinheiro.`,
        `Escreva ${missing.length + 5} frases diferentes entre si. Não repita nem parafraseie estas já usadas:\n${(recent ?? []).map((x) => `- ${x.text}`).join('\n') || '(nenhuma)'}`,
        'Lista de frases motivacionais.')
      await logUsage(db, null, 'content-refresh', MODEL, r.usage)
      for (const text of r.items) {
        if (!missing.length) break
        const { error } = await db.from('daily_content').insert({ day: missing[0], kind: 'frase', faith, text })
        if (!error) { missing = missing.slice(1); result.frases++ }
      }
    }
  }
  const phrasesJob = Promise.all(faiths.map((f) => phrases(f).catch((e) => console.error('frases', f, e instanceof Error ? e.message : e))))

  // 2) Horóscopo: um texto por dia para cada signo que ainda não tem o mês completo.
  // Em paralelo, para caber no tempo máximo da função.
  await Promise.all(SIGNS.map(async ([key, name]) => {
    const { data: hs } = await db.from('daily_content').select('day').eq('kind', 'signo').eq('sign', key).gte('day', dates[0]).lte('day', dates[days - 1])
    const todo = dates.filter((d) => !(hs ?? []).some((h) => h.day === d))
    if (!todo.length) return
    try {
      const r = await ask(
        'Você escreve o horóscopo do dia, em português do Brasil, para um app de bem-estar, como entretenimento e reflexão. Texto leve, positivo e prático, de 25 a 45 palavras, com uma sugestão para o dia. Não faça previsões de doença, morte, dinheiro garantido ou acontecimentos certos. Não use datas.',
        `Signo: ${name}. Escreva ${todo.length} textos diferentes, um para cada dia do mês, variados entre si.`,
        `Lista com exatamente ${todo.length} textos.`)
      await logUsage(db, null, 'content-refresh', MODEL, r.usage)
      const rows = todo.slice(0, r.items.length).map((day, i) => ({ day, kind: 'signo', sign: key, faith: '', text: r.items[i] }))
      if (rows.length) {
        const { error } = await db.from('daily_content').upsert(rows, { onConflict: 'day,kind,sign,faith', ignoreDuplicates: true })
        if (!error) result.signos += rows.length
        else console.error('signo', key, error.message)
      }
    } catch (e) { console.error('content-refresh signo', key, e instanceof Error ? e.message : e) }
  }))
  await phrasesJob
  return json({ month, ...result })
})
