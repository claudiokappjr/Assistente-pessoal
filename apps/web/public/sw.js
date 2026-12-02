// Service worker do Assistente: faz o app abrir e mostrar os últimos dados sem internet.
// - Telas e arquivos do app: guardados para abrir offline.
// - Dados (leituras do banco): sempre busca na internet; sem conexão, mostra a última cópia
//   guardada NESTE aparelho. A cópia é apagada ao sair da conta ou ao trocar de usuário.
// - Nada é gravado offline aqui: registros feitos sem internet ficam numa fila do app.
const SHELL = 'shell-v3'
const DATA = 'dados-v1'
const OFFLINE = '/offline.html'
// Consultas (RPC) que só leem dados e podem ser mostradas da cópia.
const READ_RPC = ['my_consultations', 'my_plan_usage', 'my_credit_balances', 'my_pro_plan', 'game_status', 'public_plans']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll([OFFLINE, '/', '/manifest.webmanifest', '/icon-192.png'])).catch(() => {}))
  self.skipWaiting()
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('message', (e) => {
  if (e.data === 'limpar-dados') e.waitUntil(caches.delete(DATA))
})

const offlineHeaders = (res) => {
  const h = new Headers(res.headers)
  h.set('x-dados-offline', '1')
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h })
}

async function bodyKey(req) {
  const text = await req.clone().text()
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return `${req.url}?__corpo=${[...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')}`
}

async function networkFirstData(req, key) {
  try {
    const res = await fetch(req)
    if (res.status === 200) { try { const c = await caches.open(DATA); await c.put(key, res.clone()) } catch { /* sem espaço: segue sem cópia */ } }
    return res
  } catch (err) {
    const hit = await caches.match(key, { cacheName: DATA })
    if (hit) return offlineHeaders(hit)
    throw err
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)

  // Páginas do app: internet primeiro; sem conexão, a última versão guardada.
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put('/', copy)) }
      return res
    }).catch(async () => (await caches.match('/', { cacheName: SHELL })) ?? caches.match(OFFLINE)))
    return
  }

  // Arquivos do app (nomes mudam a cada versão): guarda e reaproveita.
  if (url.origin === location.origin && (url.pathname.startsWith('/assets/') || /\.(png|svg|webmanifest)$/.test(url.pathname))) {
    e.respondWith(caches.match(req, { cacheName: SHELL }).then((hit) => hit ?? fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)) }
      return res
    })))
    return
  }

  // Fontes do Google.
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.match(req, { cacheName: SHELL }).then((hit) => {
      const net = fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)) } return res })
      return hit ?? net
    }))
    return
  }

  // Leituras do banco (Supabase).
  if (url.pathname.includes('/rest/v1/')) {
    if (req.method === 'GET') { e.respondWith(networkFirstData(req, req.url)); return }
    const rpc = url.pathname.split('/rest/v1/rpc/')[1]
    if (req.method === 'POST' && rpc && READ_RPC.includes(rpc)) { e.respondWith(bodyKey(req).then((k) => networkFirstData(req, k))); return }
  }
})

// Avisos da agenda (push): aparecem mesmo com o app fechado.
self.addEventListener('push', (e) => {
  let d = {}
  try { d = e.data ? e.data.json() : {} } catch { d = { title: e.data ? e.data.text() : 'Assistente' } }
  e.waitUntil(self.registration.showNotification(d.title || 'Assistente', {
    body: d.body || '', icon: '/icon-192.png', badge: '/icon-192.png', tag: d.tag, data: { url: d.url || '/app/agenda' },
  }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = (e.notification.data && e.notification.data.url) || '/app/agenda'
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ('focus' in c) { c.navigate(url); return c.focus() } }
    return self.clients.openWindow(url)
  }))
})
