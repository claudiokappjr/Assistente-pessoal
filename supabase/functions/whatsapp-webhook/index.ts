// Receptor do WhatsApp (Meta Cloud API).
// - GET: verificação do webhook pela Meta (hub.verify_token).
// - POST: mensagens recebidas. A assinatura da Meta é conferida com o
//   segredo do app. Só números verificados no app viram registros.
//
// Segredos (Supabase → Edge Functions → Secrets; nunca no frontend):
//   WHATSAPP_TOKEN            token de acesso da Meta
//   WHATSAPP_PHONE_NUMBER_ID  id do número que envia (reserva: a resposta sai pelo mesmo número que recebeu)
//   WHATSAPP_APP_SECRET       "Chave secreta do app" (Configurações do app → Básico)
//   WHATSAPP_VERIFY_TOKEN     senha combinada para ligar o webhook
//   SITE_URL                  endereço do app (para os links)
import { createClient } from 'npm:@supabase/supabase-js@2'
import { AsyncLocalStorage } from 'node:async_hooks'
import { IMAGE_TYPES, MAX_TEXT, processMessage, type ImageInput } from '../_shared/assistant.ts'

const GRAPH = `https://graph.facebook.com/${Deno.env.get('WHATSAPP_GRAPH_VERSION') ?? 'v25.0'}`
const SITE = Deno.env.get('SITE_URL') ?? 'https://assistente-pessoal-pink.vercel.app'

// Número (id da Meta) que recebeu a mensagem: a resposta sai por ele.
const replyFrom = new AsyncLocalStorage<string>()

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

// ------------------------------------------------------------------ assinatura da Meta
async function validSignature(raw: string, header: string | null) {
  const secret = Deno.env.get('WHATSAPP_APP_SECRET')
  if (!secret || !header?.startsWith('sha256=')) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)))
  const hex = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('')
  const got = header.slice(7)
  if (got.length !== hex.length) return false
  let diff = 0
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ got.charCodeAt(i)
  return diff === 0
}

// ------------------------------------------------------------------ envio
/** Envia para o número como a Meta entregou; se a lista de teste recusar (131030), tenta com/sem o 9. */
async function send(to: string, payload: Record<string, unknown>) {
  for (const dest of [...new Set([to, replyTo(to), without9(to)])]) {
    const res = await fetch(`${GRAPH}/${replyFrom.getStore() ?? Deno.env.get('WHATSAPP_PHONE_NUMBER_ID')}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${Deno.env.get('WHATSAPP_TOKEN')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: dest, ...payload }),
    })
    const body = await res.text()
    if (res.ok) {
      console.log('whatsapp send ok', dest.slice(0, 6) + '…')
      // Contador de custo: só o tipo da mensagem (sem conteúdo nem número da pessoa).
      const t = String(payload.type ?? 'outro')
      let wamid: string | null = null
      try { wamid = (JSON.parse(body) as { messages?: { id?: string }[] }).messages?.[0]?.id ?? null } catch { /* resposta sem id */ }
      await db.from('whatsapp_outbound_log').insert({ kind: ['text', 'reaction', 'interactive', 'template'].includes(t) ? t : 'outro', phone_number_id: replyFrom.getStore() ?? null, wamid })
        .then(({ error }) => { if (error) console.error('contador', error.message) })
      return
    }
    console.error('whatsapp send', res.status, body.slice(0, 300))
    if (!body.includes('131030')) return
  }
}
const sendText = (to: string, body: string) => send(to, { type: 'text', text: { body: body.slice(0, 4000), preview_url: false } })
/** Reação (emoji) na mensagem da pessoa: confirma sem mandar texto (economia de mensagens cobradas). */
const react = (to: string, messageId: string, emoji: string) => send(to, { type: 'reaction', reaction: { message_id: messageId, emoji } })
const sendButtons = (to: string, body: string, buttons: { id: string; title: string }[]) =>
  send(to, {
    type: 'interactive',
    interactive: { type: 'button', body: { text: body.slice(0, 1000) }, action: { buttons: buttons.map((b) => ({ type: 'reply', reply: b })) } },
  })

// ------------------------------------------------------------------ fotos recebidas
/** Baixa a foto enviada no WhatsApp (via Graph API) e devolve em base64. */
async function downloadImage(mediaId: string): Promise<ImageInput | undefined> {
  try {
    const token = Deno.env.get('WHATSAPP_TOKEN')
    const meta = await fetch(`${GRAPH}/${mediaId}`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json()) as { url?: string; mime_type?: string; file_size?: number }
    if (!meta.url || !IMAGE_TYPES.includes(String(meta.mime_type)) || Number(meta.file_size ?? 0) > 5_000_000) return undefined
    const res = await fetch(meta.url, { headers: { Authorization: `Bearer ${token}` } })
    if (!res.ok) return undefined
    const bytes = new Uint8Array(await res.arrayBuffer())
    let bin = ''
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return { media_type: String(meta.mime_type), data: btoa(bin) }
  } catch (e) {
    console.error('whatsapp foto', e instanceof Error ? e.message : e)
    return undefined
  }
}

// ------------------------------------------------------------------ número → usuário
/** Celulares do Brasil às vezes chegam sem o 9 (55 + DDD + 8 dígitos). Testa as duas formas. */
function phoneVariants(waId: string) {
  const d = waId.replace(/\D/g, '')
  const out = new Set([`+${d}`])
  const br = d.match(/^55(\d{2})(\d{8,9})$/)
  if (br) {
    const [, ddd, n] = br
    if (n.length === 8) out.add(`+55${ddd}9${n}`)
    if (n.length === 9 && n.startsWith('9')) out.add(`+55${ddd}${n.slice(1)}`)
  }
  return [...out]
}

interface Identity { id: string; user_id: string; verified_at: string | null; verify_code: string | null; verify_expires_at: string | null }
async function findIdentity(waId: string) {
  const { data } = await db.from('whatsapp_identities').select('id, user_id, verified_at, verify_code, verify_expires_at').in('phone_e164', phoneVariants(waId))
  const list = (data ?? []) as Identity[]
  return list.find((i) => i.verified_at) ?? list[0] ?? null
}

// ------------------------------------------------------------------ tratamento de cada mensagem
interface WaMessage {
  from: string; id: string; type: string
  text?: { body: string }
  image?: { id: string; mime_type?: string; caption?: string }
  interactive?: { type: string; button_reply?: { id: string; title: string } }
  button?: { payload: string; text: string }
}

/** Celular BR: formato com o 9 / sem o 9 (a Meta às vezes entrega sem ele). */
function replyTo(waId: string) {
  const d = waId.replace(/\D/g, '')
  const br = d.match(/^55(\d{2})([6-9]\d{7})$/)
  return br ? `55${br[1]}9${br[2]}` : d
}
function without9(waId: string) {
  const d = waId.replace(/\D/g, '')
  const br = d.match(/^55(\d{2})9([6-9]\d{7})$/)
  return br ? `55${br[1]}${br[2]}` : d
}

async function handle(m: WaMessage) {
  const to = m.from
  const identity = await findIdentity(m.from)
  const text = m.text?.body?.trim() ?? ''

  // 1) Código de verificação enviado pelo próprio dono do número.
  const code = text.match(/\b(\d{6})\b/)?.[1]
  if (identity && !identity.verified_at) {
    if (code && identity.verify_code === code && identity.verify_expires_at && new Date(identity.verify_expires_at) > new Date()) {
      await db.from('whatsapp_identities').update({ verified_at: new Date().toISOString(), verify_code: null, verify_expires_at: null }).eq('id', identity.id)
      return sendText(to, '✅ Número confirmado! A partir de agora é só me mandar o que quiser registrar. Ex.: "almocei arroz, feijão e frango" ou "paguei 80 reais de farmácia".')
    }
    return sendText(to, `Para ligar este número à sua conta, abra o app em Configurações → WhatsApp, toque em "Verificar" e me envie o código de 6 dígitos.\n${SITE}/app/configuracoes`)
  }
  if (!identity) {
    return sendText(to, `Olá! Este número ainda não está ligado a uma conta do Assistente Pessoal. Cadastre-o no app em Configurações → WhatsApp.\n${SITE}/app/configuracoes`)
  }
  const userId = identity.user_id

  // 2) Botões "Confirmar" / "Descartar".
  const buttonId = m.interactive?.button_reply?.id ?? m.button?.payload
  if (buttonId) {
    const [action, messageId] = buttonId.split(':')
    if (!messageId) return
    const { data: drafts } = await db.from('assistant_drafts').select('id, module_key, title')
      .eq('owner_id', userId).eq('message_id', messageId).eq('status', 'pending')
    if (!drafts?.length) return sendText(to, 'Esses registros já foram decididos.')
    if (action === 'ok') {
      const ok = drafts.filter((d) => d.module_key)
      if (ok.length) {
        const { error } = await db.from('assistant_drafts').update({ status: 'confirmed', decided_at: new Date().toISOString() }).in('id', ok.map((d) => d.id))
        if (error) { console.error('confirm', error.message); return sendText(to, 'Não consegui salvar agora. Confira na Caixa de entrada do app.') }
      }
      const left = drafts.length - ok.length
      const calc = ok.some((d) => d.module_key === 'nutricao' || d.module_key === 'exercicios') ? '\nCalorias e nutrientes aparecem no app em instantes.' : ''
      return sendText(to, `✅ Salvo: ${ok.map((d) => d.title).join('; ') || 'nada'}.${calc}${left ? `\n${left} item(ns) sem destino ficaram na Caixa de entrada: ${SITE}/app/caixa-de-entrada` : ''}`)
    }
    if (action === 'no') {
      await db.from('assistant_drafts').update({ status: 'rejected', decided_at: new Date().toISOString() }).in('id', drafts.map((d) => d.id))
      return sendText(to, '🗑️ Descartado. Pode mandar de novo do jeito certo.')
    }
    return
  }

  // 3) Texto e fotos. Áudio ainda não (transcrição tem custo): sugerimos ditar pelo teclado.
  let image: ImageInput | undefined
  let caption = text
  if (m.type === 'image' && m.image?.id) {
    image = await downloadImage(m.image.id)
    caption = m.image.caption?.trim() ?? ''
    if (!image) return sendText(to, 'Não consegui abrir essa foto. Mande em JPG ou PNG, ou tente de novo.')
  } else if (m.type === 'audio') {
    return sendText(to, 'Ainda não entendo áudio por aqui. Dica: toque no microfone do teclado do celular e dite a mensagem, que ela vai como texto.')
  } else if (m.type !== 'text' || !text) {
    return sendText(to, 'Por enquanto eu entendo texto e fotos (prato, nota fiscal, comprovante, print do treino). PDFs de exames e extratos: use o app.')
  }
  if (caption.length > MAX_TEXT) return sendText(to, `Mensagem muito longa. Mande em partes de até ${MAX_TEXT} caracteres.`)

  const r = await processMessage(db, userId, { text: caption, channel: 'whatsapp', externalId: m.id, image })
  if (r.body.duplicate) return
  if (r.status !== 200) return sendText(to, String(r.body.error ?? 'Não consegui processar agora. Tente de novo em instantes.'))

  const reply = String(r.body.reply ?? 'Entendi.')
  const confirmable = Number(r.body.confirmable ?? 0)
  const draftsN = Number(r.body.drafts ?? 0)

  // Modo econômico (padrão): registro entendido é salvo direto e a resposta é só uma reação.
  // Texto só quando a pessoa fez uma pergunta ou algo deu errado.
  const { data: prof } = await db.from('profiles').select('whatsapp_reply_mode').eq('id', userId).maybeSingle()
  if ((prof?.whatsapp_reply_mode ?? 'economico') === 'economico' && (confirmable > 0 || draftsN > 0)) {
    if (confirmable > 0) {
      const { data: drafts } = await db.from('assistant_drafts').select('id, module_key, ambiguity')
        .eq('owner_id', userId).eq('message_id', r.body.message_id).eq('status', 'pending')
      // Só salva direto o que foi entendido sem dúvida; o resto espera na Caixa de entrada.
      const ok = (drafts ?? []).filter((d) => d.module_key && !d.ambiguity)
      if (ok.length) {
        const { error } = await db.from('assistant_drafts').update({ status: 'confirmed', decided_at: new Date().toISOString() }).in('id', ok.map((d) => d.id))
        if (error) { console.error('auto-confirm', error.message); return sendText(to, 'Não consegui salvar agora. Confira na Caixa de entrada do app.') }
      }
      // ✅ = tudo salvo; 📥 = parte ficou na Caixa de entrada para revisar no app.
      return react(to, m.id, (drafts ?? []).length > ok.length ? '📥' : '✅')
    }
    return react(to, m.id, '📥')
  }

  if (confirmable > 0) {
    return sendButtons(to, `${reply}\n\nPosso salvar?`, [
      { id: `ok:${r.body.message_id}`, title: 'Confirmar' },
      { id: `no:${r.body.message_id}`, title: 'Descartar' },
    ])
  }
  if (Number(r.body.drafts ?? 0) > 0) return sendText(to, `${reply}\n\nRevise na Caixa de entrada: ${SITE}/app/caixa-de-entrada`)
  return sendText(to, reply)
}

// ------------------------------------------------------------------ servidor
Deno.serve(async (req) => {
  const url = new URL(req.url)

  if (req.method === 'GET') {
    const ok = url.searchParams.get('hub.mode') === 'subscribe'
      && Deno.env.get('WHATSAPP_VERIFY_TOKEN')
      && url.searchParams.get('hub.verify_token') === Deno.env.get('WHATSAPP_VERIFY_TOKEN')
    return ok ? new Response(url.searchParams.get('hub.challenge') ?? '', { status: 200 }) : new Response('Forbidden', { status: 403 })
  }
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })

  const raw = await req.text()
  if (!(await validSignature(raw, req.headers.get('x-hub-signature-256')))) {
    console.warn('whatsapp-webhook: assinatura inválida')
    return new Response('Invalid signature', { status: 401 })
  }

  type Status = { id?: string; status: string; pricing?: { billable?: boolean; category?: string; type?: string }; errors?: { code: number; title?: string; message?: string; error_data?: { details?: string } }[] }
  let payload: { entry?: { changes?: { value?: { messages?: WaMessage[]; statuses?: Status[]; metadata?: { phone_number_id?: string } } }[] }[] }
  try { payload = JSON.parse(raw) } catch { return new Response('Bad request', { status: 400 }) }
  const values = (payload.entry ?? []).flatMap((e) => e.changes ?? []).map((c) => c.value ?? {})
  const messages = values.flatMap((v) => (v.messages ?? []).map((m) => ({ m, phone: v.metadata?.phone_number_id })))
  // Entrega que falhou depois de aceita pela Meta: registra o motivo (sem conteúdo da mensagem).
  for (const st of values.flatMap((v) => v.statuses ?? [])) {
    if (st.status === 'failed') console.error('whatsapp entrega falhou', JSON.stringify(st.errors ?? []).slice(0, 400))
    // A Meta diz no status se a mensagem foi cobrada: é assim que sabemos o custo real (inclusive das reações).
    if (st.id && st.pricing && typeof st.pricing.billable === 'boolean') {
      const { error } = await db.rpc('whatsapp_log_pricing', { _wamid: st.id, _billable: st.pricing.billable, _category: st.pricing.category ?? null, _type: st.pricing.type ?? null })
      if (error) console.error('pricing', error.message)
    }
  }

  // Responde rápido para a Meta e processa em segundo plano.
  const work = Promise.all(messages.map(({ m, phone }) => (phone ? replyFrom.run(phone, () => handle(m)) : handle(m)).catch((e) => console.error('whatsapp handle', e instanceof Error ? e.message : e))))
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime
  if (rt?.waitUntil) rt.waitUntil(work)
  else await work
  return new Response('ok', { status: 200 })
})
