// Envia os avisos da agenda para o celular (Web Push), mesmo com o app fechado.
// Chamada só pelo robô do banco (pg_cron), com a chave interna.
// As chaves VAPID ficam em private.app_config (lidas por push_vapid, só serviço).
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } })
const fmt = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405)
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data: ok } = await db.rpc('check_internal_key', { _key: req.headers.get('x-internal-key') ?? '' })
  if (!ok) return json({ error: 'Não autorizado' }, 401)

  const { data: keys } = await db.rpc('push_vapid')
  const k = keys as { public?: string; private?: string; subject?: string } | null
  if (!k?.public || !k.private) return json({ error: 'Chaves de aviso não configuradas' }, 503)
  webpush.setVapidDetails(k.subject ?? 'mailto:contato@assistente.app', k.public, k.private)

  let body: { selftest?: boolean } = {}
  try { body = await req.json() } catch { /* vazio */ }
  // Teste interno: confere se a criptografia do aviso funciona neste servidor (sem enviar nada).
  if (body.selftest) {
    const ecdh = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', ecdh.publicKey))
    const b64u = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    const details = webpush.generateRequestDetails({ endpoint: 'https://fcm.googleapis.com/fcm/send/teste', keys: { p256dh: b64u(raw), auth: b64u(crypto.getRandomValues(new Uint8Array(16))) } }, JSON.stringify({ title: 'teste' }))
    return json({ ok: true, bytes: (details.body as Uint8Array).length, headers: Object.keys(details.headers) })
  }

  const { data: due, error } = await db.rpc('push_take_due')
  if (error) return json({ error: error.message }, 500)
  const events = (due ?? []) as { event_id: string; owner_id: string; title: string; kind: string; starts_at: string }[]
  if (!events.length) return json({ sent: 0 })

  const owners = [...new Set(events.map((e) => e.owner_id))]
  const { data: subs } = await db.from('push_subscriptions').select('id, owner_id, endpoint, p256dh, auth').in('owner_id', owners)
  let sent = 0, gone = 0
  for (const e of events) {
    const payload = JSON.stringify({
      title: e.kind === 'lembrete' ? `🔔 ${e.title}` : `📅 ${e.title}`,
      body: e.kind === 'lembrete' ? `Lembrete · ${fmt(e.starts_at)}` : `Compromisso · ${fmt(e.starts_at)}`,
      url: `/app/agenda?dia=${e.starts_at.slice(0, 10)}`,
      tag: e.event_id,
    })
    for (const s of (subs ?? []).filter((x) => x.owner_id === e.owner_id)) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, urgency: 'high' })
        sent++
      } catch (err) {
        const code = (err as { statusCode?: number }).statusCode
        // Aparelho que desinstalou ou recusou: apaga o cadastro.
        if (code === 404 || code === 410) { await db.from('push_subscriptions').delete().eq('id', s.id); gone++ }
        else console.error('push', code, String((err as Error).message).slice(0, 200))
      }
    }
  }
  return json({ events: events.length, sent, removidos: gone })
})
