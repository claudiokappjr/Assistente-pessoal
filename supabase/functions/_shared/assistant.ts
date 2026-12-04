// Núcleo do assistente central, usado pelo app (assistant-process) e pelo
// WhatsApp (whatsapp-webhook): classifica a mensagem com Claude e cria
// rascunhos para o usuário confirmar. Nada vira definitivo aqui.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'

// Haiku classifica (barato e rápido); Sonnet revisa só quando há dúvida.
const MODEL = Deno.env.get('ANTHROPIC_MODEL') ?? 'claude-haiku-5-5'
const FALLBACK_MODEL = Deno.env.get('ANTHROPIC_FALLBACK_MODEL') ?? 'claude-sonnet-5-5'
const ESCALATE_BELOW = 0.6
const DEFAULT_MONTHLY_LIMIT = 1000
export const MAX_TEXT = 4000

// Tipos de registro aceitos por módulo (orienta a IA e a interface).
const KINDS: Record<string, string[]> = {
  financas: ['despesa', 'receita', 'conta_a_pagar', 'conta_a_receber'],
  agenda: ['compromisso', 'lembrete'],
  saude: ['sintoma', 'medicamento', 'consulta', 'exame', 'peso'],
  psicanalise: ['sonho', 'insight'],
  nutricao: ['refeicao', 'agua', 'peso', 'compra'],
  exercicios: ['treino', 'peso'],
  ciclo: ['menstruacao', 'sintoma_ciclo', 'duracao_ciclo'],
  memorias: ['nota', 'ideia', 'acontecimento', 'cultura', 'lugar'],
}

interface FinNames { contas: string[]; despesa: string[]; receita: string[]; projetos: string[] }

function finSection(f: FinNames | null) {
  if (!f) return ''
  const list = (xs: string[]) => (xs.length ? xs.map((x) => `"${x}"`).join(', ') : '(nenhuma cadastrada)')
  return `

Cadastros de finanças desta pessoa (use o nome EXATO, copiado da lista; se nenhum combinar com segurança, deixe o campo de fora — nunca invente nome):
- conta (de onde saiu ou entrou o dinheiro; ex.: Pix pelo Mercado Pago → a conta do Mercado Pago; cartão → a conta de cartão): ${list(f.contas)}
- categoria de despesa: ${list(f.despesa)}
- categoria de receita: ${list(f.receita)}
- projeto (quando o texto ou o comprovante citar um projeto, obra, imóvel ou cliente da lista): ${list(f.projetos)}`
}

function systemPrompt(modules: { key: string; name: string }[], today: string, fin: FinNames | null = null) {
  const list = modules.map((m) => `- ${m.key} (${m.name}): ${KINDS[m.key]?.join(', ') ?? ''}`).join('\n')
  return `Você é o organizador de um aplicativo pessoal brasileiro. Sua única função é transformar mensagens do usuário em registros estruturados para os módulos do app. Você não é um assistente de conversa geral.

Hoje é ${today} (fuso America/Sao_Paulo). Converta datas relativas ("hoje", "ontem", "sexta") em AAAA-MM-DD.

Módulos habilitados para este usuário e tipos aceitos:
${list}

Regras:
1. Uma mensagem pode gerar vários itens, um por fato (ex.: "paguei R$ 120 na academia e fiz 40 min de musculação" = despesa em financas + treino em exercicios).
2. Use somente módulos da lista. Se o fato pertence a um módulo não habilitado, ou não tem destino claro, use module_key "nenhum" e explique em "ambiguity".
3. Valores em dinheiro: campo valor_centavos, inteiro em centavos (R$ 120,50 = "12050").
4. Preencha "ambiguity" quando faltar informação importante (ex.: forma de pagamento desconhecida não é ambiguidade; valor ausente numa despesa é). Confiança de 0 a 1.
5. Nunca invente valores que o usuário não disse.
6. Saúde, sonhos e emoções: registre o que foi relatado. Não faça diagnóstico, não interprete clinicamente, não recomende tratamento.
7. Perguntas: intent "pergunta", nenhum item; responda em "reply" que a consulta aos dados registrados estará disponível em breve. Não responda perguntas de conhecimento geral.
8. "reply": uma frase curta, em português, resumindo o que foi entendido, para o usuário confirmar.
9. "ambiguity": string vazia quando não houver dúvida.
10. Fotos: se vier uma imagem, registre o que ela mostra. Prato de comida = refeição com os alimentos visíveis (porções estimadas). Nota fiscal, cupom, boleto ou comprovante = despesa com valor, data, estabelecimento e forma de pagamento se aparecerem. Print de relógio/app de treino = treino com atividade, duração e distância. Balança = peso. Se a foto não mostrar nada para registrar, intent "indefinido" e explique em "reply". Use a legenda, se houver, como contexto.

Em "fields", informe pares campo/valor (valor sempre como texto). Campos sugeridos (use os que se aplicam):
- financas: valor_centavos, data, descricao, categoria, conta, projeto, forma_pagamento, vencimento, parcelas
- exercicios: atividade, duracao_min, series, repeticoes, carga_kg, distancia_km, data
- agenda: titulo, data, horario, duracao_min, local, com_quem
- saude: descricao, intensidade (1-10), medicamento, dose, data, horario; consulta: especialidade, profissional, local
- peso (em saude, nutricao ou exercicios, o que estiver habilitado; prefira saude): peso_kg, data
- psicanalise: relato, emocoes, data
- nutricao: refeicao, alimentos, quantidade_ml, data, horario; compra (coisas para comprar no mercado/loja, ex.: "comprar leite e pão"): itens (separados por vírgula), quantidade, data (só se disser quando vai comprar), local (loja, se disser)
- ciclo: data_inicio, fluxo, sintomas, intensidade; duracao_ciclo (quando a pessoa diz quantos dias o ciclo dela costuma durar): duracao_dias
- memorias: texto, tags; cultura (livro, série, filme, música ou podcast que leu/assistiu/ouviu): tipo (livro|serie|filme|musica|podcast), titulo, autor, nota (0 a 10, só se a pessoa disser), resumo (o que a pessoa achou, nas palavras dela), status (quero|andamento|concluido|abandonado), data; lugar (restaurante, bar, café, viagem ou passeio que quer ir ou já foi): nome, tipo_lugar (restaurante|bar|cafe|viagem|passeio|loja), cidade, status (quero_ir|fui), nota (0 a 10), observacao${finSection(fin)}`
}

// Saída estruturada (output_config.format). Regras do formato: todo objeto
// precisa de additionalProperties:false e não aceita chaves livres; por isso
// os campos do registro vêm como lista de pares {campo, valor}.
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['intent', 'reply', 'items'],
  properties: {
    intent: { type: 'string', enum: ['registro', 'pergunta', 'comando', 'agendamento', 'indefinido'] },
    reply: { type: 'string', description: 'Frase curta em português para o usuário.' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['module_key', 'kind', 'title', 'fields', 'confidence', 'ambiguity'],
        properties: {
          module_key: { type: 'string', description: 'Chave do módulo habilitado, ou "nenhum".' },
          kind: { type: 'string' },
          title: { type: 'string', description: 'Título curto, ex.: "Academia — R$ 120,00".' },
          fields: {
            type: 'array',
            description: 'Dados do registro como pares campo/valor. Use os nomes de campo sugeridos.',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['campo', 'valor'],
              properties: { campo: { type: 'string' }, valor: { type: 'string' } },
            },
          },
          confidence: { type: 'number', description: 'De 0 a 1.' },
          ambiguity: { type: 'string', description: 'O que falta ou é duvidoso; string vazia se nada.' },
        },
      },
    },
  },
}

interface ClaudeItem { module_key: string; kind: string; title: string; fields: { campo: string; valor: string }[]; confidence: number; ambiguity: string }
interface ClaudeResult { intent: string; reply: string; items: ClaudeItem[] }

const NUMERIC = new Set(['nota', 'valor_centavos', 'parcelas', 'duracao_min', 'series', 'repeticoes', 'carga_kg', 'distancia_km', 'intensidade', 'quantidade_ml', 'peso_kg', 'duracao_dias'])
const LISTS = new Set(['alimentos', 'emocoes', 'sintomas', 'tags', 'itens'])

function toData(fields: ClaudeItem['fields']): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const { campo, valor } of fields ?? []) {
    const k = String(campo).trim().toLowerCase()
    const v = String(valor).trim()
    if (!k || !v) continue
    if (NUMERIC.has(k)) {
      const n = Number(v.replace(/[^\d,.-]/g, '').replace(',', '.'))
      if (Number.isFinite(n)) out[k] = k === 'valor_centavos' ? Math.round(n) : n
    } else if (LISTS.has(k)) {
      out[k] = v.split(/[,;]/).map((x) => x.trim()).filter(Boolean)
    } else {
      out[k] = v
    }
  }
  return out
}

export interface ImageInput { media_type: string; data: string }
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

async function callClaude(apiKey: string, model: string, system: string, text: string, image?: ImageInput) {
  const content = image
    ? [{ type: 'image', source: { type: 'base64', media_type: image.media_type, data: image.data } }, { type: 'text', text: text || 'Registre o que aparece nesta foto.' }]
    : text
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2026-10-21', 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      max_tokens: 2000,
      system,
      output_config: { format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content }],
    }),
  })
  const body = await res.json()
  if (!res.ok) throw new Error(`Claude ${res.status}: ${body?.error?.message ?? 'erro desconhecido'}`)
  const block = body.content?.find((c: { type: string }) => c.type === 'text')
  if (!block?.text) throw new Error('Resposta da IA vazia')
  const result = JSON.parse(block.text) as ClaudeResult
  return { result, usage: body.usage as { input_tokens: number; output_tokens: number } }
}

function needsReview(r: ClaudeResult) {
  if (r.intent === 'registro' && (!r.items || r.items.length === 0)) return true
  return (r.items ?? []).some((i) => (Number(i.confidence) || 0) < ESCALATE_BELOW)
}

export interface ProcessResult { status: number; body: Record<string, unknown> }

/**
 * Processa uma mensagem do usuário. Com reprocessId, refaz uma mensagem já salva.
 * Com externalId (id do WhatsApp), mensagens repetidas são ignoradas.
 */
export async function processMessage(
  admin: SupabaseClient, userId: string,
  opts: { text?: string; channel?: 'app' | 'whatsapp'; externalId?: string; reprocessId?: string; image?: ImageInput; sentAt?: string },
): Promise<ProcessResult> {
  const json = (body: Record<string, unknown>, status = 200) => ({ status, body })
  const user = { id: userId }
  const body = { text: opts.text, reprocess_message_id: opts.reprocessId }
  // 2. Módulos habilitados.
  const { data: mods } = await admin.from('user_modules').select('modules(key, name, is_active)').eq('user_id', user.id).eq('enabled', true)
  const modules = (mods ?? []).map((m) => m.modules as unknown as { key: string; name: string; is_active: boolean }).filter((m) => m?.is_active)
  const enabled = new Set(modules.map((m) => m.key))

  // 3. Mensagem nova ou reprocessamento.
  let messageId: string
  let text: string
  let attempts = 1
  if (body.reprocess_message_id) {
    const { data: msg } = await admin.from('assistant_messages').select('*').eq('id', body.reprocess_message_id).eq('owner_id', user.id).maybeSingle()
    if (!msg) return json({ error: 'Mensagem não encontrada' }, 404)
    if (msg.status === 'processing') return json({ error: 'Mensagem já está sendo processada' }, 409)
    if (msg.content_type === 'image') return json({ error: 'Fotos não ficam guardadas: envie a foto de novo.' }, 400)
    await admin.from('assistant_drafts').delete().eq('message_id', msg.id).eq('status', 'pending')
    await admin.from('assistant_messages').update({ status: 'processing', error: null }).eq('id', msg.id)
    messageId = msg.id
    text = msg.content_text ?? ''
    attempts = (msg.attempts ?? 0) + 1
  } else {
    text = (body.text ?? '').trim()
    if (opts.image && (!IMAGE_TYPES.includes(opts.image.media_type) || !opts.image.data || opts.image.data.length > 8_000_000)) {
      return json({ error: 'Foto inválida ou grande demais. Envie JPG, PNG ou WEBP de até 5 MB.' }, 400)
    }
    if (!text && !opts.image) return json({ error: 'Mensagem vazia' }, 400)
    if (text.length > MAX_TEXT) return json({ error: `Mensagem muito longa (máx. ${MAX_TEXT} caracteres)` }, 400)

    // Limite mensal conforme a assinatura ativa (o maior, se houver mais de uma).
    const { data: subs } = await admin.from('subscriptions').select('plans(limits)').eq('user_id', user.id).eq('status', 'active')
    if (!subs?.length) return json({ error: 'Sua assinatura não está ativa. Fale com o suporte para liberar o acesso.' }, 402)
    const limit = Math.max(...subs.map((s) => Number((s.plans as unknown as { limits: Record<string, number> } | null)?.limits?.mensagens_ia_mes ?? DEFAULT_MONTHLY_LIMIT)))
    const ym = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(new Date())
    const monthStart = new Date(`${ym}-01T00:00:00-03:00`)
    const { count } = await admin.from('assistant_messages').select('id', { count: 'exact', head: true })
      .eq('owner_id', user.id).gte('created_at', monthStart.toISOString())
    if ((count ?? 0) >= limit) return json({ error: `Você atingiu o limite de ${limit} mensagens deste mês no seu plano.` }, 429)

    const { data: msg, error } = await admin.from('assistant_messages')
      .insert({ owner_id: user.id, channel: opts.channel ?? 'app', external_id: opts.externalId ?? null, content_type: opts.image ? 'image' : 'text', content_text: text || (opts.image ? '[foto]' : ''), status: 'processing' })
      .select('id').single()
    if (error?.code === '23505') return json({ error: 'Mensagem repetida', duplicate: true }, 409)
    if (error) return json({ error: 'Não foi possível registrar a mensagem' }, 500)
    messageId = msg.id
  }

  // 4. IA configurada?
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!apiKey) {
    await admin.from('assistant_messages').update({ status: 'failed', error: 'IA não configurada (ANTHROPIC_API_KEY ausente)' }).eq('id', messageId)
    return json({ error: 'O assistente ainda não foi configurado. Sua mensagem ficou salva e poderá ser reprocessada.', message_id: messageId }, 503)
  }

  // 5. Classificação e extração.
  // Registro feito sem internet e enviado depois: "hoje" é o dia em que a pessoa escreveu (até 7 dias atrás).
  const sent = opts.sentAt ? new Date(opts.sentAt) : null
  const when = sent && !Number.isNaN(sent.getTime()) && sent.getTime() <= Date.now() + 60000 && Date.now() - sent.getTime() < 7 * 86400000 ? sent : new Date()
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'long' }).format(when)
  try {
    // Nomes de contas, categorias e projetos da pessoa, para o registro cair no lugar certo.
    let fin: FinNames | null = null
    if (enabled.has('financas')) {
      const [a, c, p] = await Promise.all([
        admin.from('fin_accounts').select('name').eq('owner_id', user.id).eq('archived', false).limit(80),
        admin.from('fin_categories').select('name, kind').eq('owner_id', user.id).eq('archived', false).is('merged_into', null).limit(200),
        admin.from('fin_projects').select('name').eq('owner_id', user.id).in('status', ['ativo', 'pausado']).limit(60),
      ])
      const cats = (c.data ?? []) as { name: string; kind: string }[]
      fin = {
        contas: (a.data ?? []).map((x) => x.name), projetos: (p.data ?? []).map((x) => x.name),
        despesa: cats.filter((x) => x.kind === 'despesa').map((x) => x.name), receita: cats.filter((x) => x.kind === 'receita').map((x) => x.name),
      }
    }
    const system = systemPrompt(modules, today, fin)
    // Continuação de conversa: se a mensagem anterior (até 30 min) ficou sem registro e a Mandys
    // fez uma pergunta, a resposta de agora completa aquela mensagem ("É um lembrete para hoje").
    let prompt = text
    const { data: prev } = await admin.from('assistant_messages').select('id, content_text, reply_text, intent, created_at')
      .eq('owner_id', user.id).neq('id', messageId).eq('status', 'processed')
      .gte('created_at', new Date(Date.now() - 30 * 60000).toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (prev?.reply_text && prev.content_text && (prev.intent === 'indefinido' || /\?\s*$/.test(prev.reply_text))) {
      const { count: done } = await admin.from('assistant_drafts').select('id', { count: 'exact', head: true }).eq('message_id', prev.id).neq('status', 'rejected')
      if (!done) {
        prompt = `Mensagem anterior da pessoa: "${prev.content_text.slice(0, 800)}"\nSua pergunta em resposta: "${prev.reply_text.slice(0, 500)}"\n\nMensagem atual (resposta da pessoa à sua pergunta): "${text}"\n\nJunte as duas: registre o que a mensagem anterior pedia, com os detalhes da resposta atual. Use o conteúdo da mensagem anterior como título ou descrição do registro.`
      }
    }
    const first = await callClaude(apiKey, MODEL, system, prompt, opts.image)
    let result = first.result
    let usedModel = MODEL
    let tokensIn = first.usage?.input_tokens ?? 0
    let tokensOut = first.usage?.output_tokens ?? 0
    // Escala para o modelo mais capaz só quando o primeiro ficou em dúvida.
    if (FALLBACK_MODEL && FALLBACK_MODEL !== MODEL && needsReview(result)) {
      try {
        const second = await callClaude(apiKey, FALLBACK_MODEL, system, prompt, opts.image)
        result = second.result
        usedModel = `${MODEL}→${FALLBACK_MODEL}`
        tokensIn += second.usage?.input_tokens ?? 0
        tokensOut += second.usage?.output_tokens ?? 0
      } catch (e) {
        console.warn('fallback falhou; mantendo primeira resposta', e instanceof Error ? e.message : e)
      }
    }
    const items = (result.items ?? []).map((i) => {
      const valid = enabled.has(i.module_key)
      const amb = (i.ambiguity ?? '').trim()
      return {
        owner_id: user.id,
        message_id: messageId,
        module_key: valid ? i.module_key : null,
        kind: String(i.kind || 'indefinido').slice(0, 40),
        title: String(i.title || 'Registro').slice(0, 200),
        data: toData(i.fields),
        confidence: Math.max(0, Math.min(1, Number(i.confidence) || 0)),
        ambiguity: valid ? (amb || null) : (amb || 'Sem módulo de destino disponível no seu plano'),
      }
    })
    if (items.length) {
      const { error } = await admin.from('assistant_drafts').insert(items)
      if (error) throw new Error(`Falha ao salvar rascunhos: ${error.message}`)
    }
    await admin.from('assistant_messages').update({
      status: 'processed', intent: result.intent, reply_text: result.reply?.slice(0, 1000) ?? null,
      model: usedModel, tokens_in: tokensIn, tokens_out: tokensOut,
      processed_at: new Date().toISOString(), error: null, attempts,
    }).eq('id', messageId)
    return json({ message_id: messageId, intent: result.intent, reply: result.reply, drafts: items.length, confirmable: items.filter((i) => i.module_key).length })
  } catch (e) {
    const err = e instanceof Error ? e.message : String(e)
    await admin.from('assistant_messages').update({ status: 'failed', error: err.slice(0, 500), attempts }).eq('id', messageId)
    console.error('assistant-process', messageId, err)
    return json({ error: 'Não consegui processar agora. A mensagem ficou salva; tente reprocessar.', message_id: messageId }, 502)
  }
}
