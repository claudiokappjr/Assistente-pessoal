// Convite para criar a senha (/convite/<código>). Pública: quem tem o código cria a senha.
//  - action "info": confere se o convite vale e devolve o primeiro nome (para a tela de boas-vindas).
//  - action "accept": salva a senha e gasta o convite. O app então entra direto com e-mail e senha.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const passwordProblem = (p?: string) =>
  !p || p.length < 8 ? 'A senha precisa ter pelo menos 8 caracteres.' : p.length > 72 ? 'Senha longa demais (máx. 72).' : !/[A-Za-z]/.test(p) || !/\d/.test(p) ? 'Use letras e números na senha.' : null
const toHex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405)
  let body: { action?: string; token?: string; password?: string; terms_version?: string }
  try { body = await req.json() } catch { return json({ error: 'Corpo inválido' }, 400) }
  const token = String(body.token ?? '')
  if (!/^[A-Za-z0-9_-]{30,80}$/.test(token)) return json({ error: 'Link inválido.' }, 400)

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const hash = toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))
  const { data: inv } = await db.from('account_invites').select('user_id, expires_at, used_at').eq('token_hash', hash).maybeSingle()
  if (!inv) return json({ error: 'Este link não vale mais. Peça um novo para quem te cadastrou.' }, 404)
  if (inv.used_at) return json({ error: 'Este link já foi usado. Entre com seu e-mail e a senha que você criou.', used: true }, 410)
  if (new Date(inv.expires_at) < new Date()) return json({ error: 'Este link expirou. Peça um novo para quem te cadastrou.' }, 410)

  const { data: u, error: uErr } = await db.auth.admin.getUserById(inv.user_id)
  if (uErr || !u?.user?.email) return json({ error: 'Conta não encontrada.' }, 404)
  const { data: prof } = await db.from('profiles').select('full_name').eq('id', inv.user_id).maybeSingle()
  const first = (prof?.full_name ?? '').split(' ')[0]
  const named = first && !u.user.email.startsWith(first) ? first : ''

  if (body.action === 'info') return json({ ok: true, name: named, email: u.user.email })

  if (body.action === 'accept') {
    const pwErr = passwordProblem(body.password)
    if (pwErr) return json({ error: pwErr }, 400)
    const terms = String(body.terms_version ?? '').slice(0, 60)
    if (!terms) return json({ error: 'Aceite os Termos de Uso e a Política de Privacidade para continuar.' }, 400)
    // Gasta o convite antes (evita duas senhas ao mesmo tempo com o mesmo link).
    const { data: spent } = await db.from('account_invites').update({ used_at: new Date().toISOString() })
      .eq('token_hash', hash).is('used_at', null).select('user_id')
    if (!spent?.length) return json({ error: 'Este link já foi usado.', used: true }, 410)
    const { error } = await db.auth.admin.updateUserById(inv.user_id, {
      password: body.password, email_confirm: true,
      user_metadata: { ...(u.user.user_metadata ?? {}), terms_version: terms, terms_accepted_at: new Date().toISOString(), health_consent_at: new Date().toISOString() },
    })
    if (error) {
      await db.from('account_invites').update({ used_at: null }).eq('token_hash', hash)
      return json({ error: error.message }, 400)
    }
    // Senha criada: os outros links desta pessoa deixam de valer.
    await db.from('account_invites').delete().eq('user_id', inv.user_id).is('used_at', null)
    await db.from('audit_logs').insert({ actor_id: inv.user_id, subject_id: inv.user_id, action: 'set_password', table_name: 'auth.users', record_id: inv.user_id, changes: { motivo: 'senha criada pela própria pessoa pelo convite' } })
    return json({ ok: true, email: u.user.email })
  }
  return json({ error: 'Ação inválida' }, 400)
})
