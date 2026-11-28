// Sala de vídeo privada para uma consulta online (Daily).
// Só entram o profissional dono da consulta e o paciente vinculado a ela,
// a partir de pouco antes do horário. A chave do Daily fica só no servidor.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-internal-key',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const DAILY = 'https://api.daily.co/v1'
async function daily(path: string, method: string, body?: unknown) {
  const res = await fetch(`${DAILY}${path}`, {
    method,
    headers: { Authorization: `Bearer ${Deno.env.get('DAILY_API_KEY')}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, status: res.status, data }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405)
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  // Verificação interna (chave do servidor): confere se a chave do Daily está salva e funcionando, sem expô-la.
  const internal = req.headers.get('x-internal-key')
  if (internal) {
    const { data: ok } = await db.rpc('check_internal_key', { _key: internal })
    if (ok !== true) return json({ error: 'Não autorizado' }, 401)
    if (!Deno.env.get('DAILY_API_KEY')) return json({ configured: false })
    const r = await daily('/rooms?limit=1', 'GET')
    return json({ configured: true, valid: r.ok, status: r.status })
  }
  const token = req.headers.get('Authorization')?.replace('Bearer ', '') ?? ''
  const { data: auth } = await db.auth.getUser(token)
  const user = auth?.user
  if (!user) return json({ error: 'Não autenticado' }, 401)

  let b: { appointment_id?: string } = {}
  try { b = await req.json() } catch { return json({ error: 'Corpo inválido' }, 400) }
  const { data: a } = await db.from('pro_appointments').select('id, owner_id, client_id, client_name, starts_at, duration_min, mode, status, video_room, video_url').eq('id', b.appointment_id ?? '').maybeSingle()
  const isPro = a?.owner_id === user.id
  const isClient = a?.client_id === user.id
  if (!a || (!isPro && !isClient)) return json({ error: 'Consulta não encontrada' }, 404)
  if (a.mode !== 'online') return json({ error: 'Esta consulta é presencial' }, 400)
  if (a.status === 'cancelada') return json({ error: 'Esta consulta foi cancelada' }, 400)

  const start = new Date(a.starts_at).getTime()
  const end = start + a.duration_min * 60_000
  const now = Date.now()
  const opensAt = start - (isPro ? 60 : 15) * 60_000
  if (now < opensAt) return json({ error: 'A sala abre perto do horário da consulta.', opens_at: new Date(opensAt).toISOString() }, 409)
  if (now > end + 2 * 3600_000) return json({ error: 'O horário desta consulta já passou.' }, 410)
  if (!Deno.env.get('DAILY_API_KEY')) return json({ error: 'A chamada de vídeo ainda não foi configurada.' }, 503)

  const exp = Math.floor((end + 2 * 3600_000) / 1000)
  let room = a.video_room as string | null
  let url = a.video_url as string | null
  if (!room || !url) {
    room = `consulta-${a.id.replace(/-/g, '').slice(0, 20)}`
    let r = await daily('/rooms', 'POST', {
      name: room, privacy: 'private',
      properties: { exp, eject_at_room_exp: true, enable_prejoin_ui: true, enable_chat: true, enable_screenshare: true, max_participants: 4 },
    })
    if (!r.ok) r = await daily(`/rooms/${room}`, 'GET') // já existia
    if (!r.ok || !r.data?.url) {
      console.error('daily room', r.status, JSON.stringify(r.data))
      return json({ error: 'Não consegui abrir a sala agora.' }, 502)
    }
    url = r.data.url as string
    await db.from('pro_appointments').update({ video_room: room, video_url: url }).eq('id', a.id)
  }

  const { data: prof } = await db.from('profiles').select('full_name').eq('id', user.id).maybeSingle()
  const name = isPro ? (prof?.full_name ?? 'Profissional') : (prof?.full_name ?? a.client_name)
  const t = await daily('/meeting-tokens', 'POST', { properties: { room_name: room, user_name: name, is_owner: isPro, exp } })
  if (!t.ok || !t.data?.token) {
    console.error('daily token', t.status, JSON.stringify(t.data))
    return json({ error: 'Não consegui liberar sua entrada agora.' }, 502)
  }
  return json({ url: `${url}?t=${t.data.token}`, role: isPro ? 'pro' : 'client', client_id: isPro ? a.client_id : null, client_name: isPro ? a.client_name : null })
})
