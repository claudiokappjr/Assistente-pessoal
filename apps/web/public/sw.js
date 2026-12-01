// Service worker mínimo: permite instalar o app e mostra um aviso quando estiver sem internet.
// Não guarda dados pessoais em cache (só a página de "sem conexão").
const OFFLINE = '/offline.html'
self.addEventListener('install', (e) => { e.waitUntil(caches.open('app-v1').then((c) => c.add(OFFLINE))); self.skipWaiting() })
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()) })
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return
  e.respondWith(fetch(e.request).catch(() => caches.match(OFFLINE)))
})
