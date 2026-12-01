// Modo sem internet.
// 1) Leituras: o service worker (public/sw.js) mostra a última cópia guardada neste aparelho.
//    A cópia é apagada ao sair da conta ou quando outra pessoa entra no mesmo aparelho.
// 2) Registros pelo botão "Registrar"/assistente: sem internet, ficam numa fila no aparelho
//    (IndexedDB) e são enviados sozinhos quando a conexão volta.
import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// ------------------------------------------------------------------ conexão
export function useOnline() {
  const [on, setOn] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  useEffect(() => {
    const up = () => setOn(true), down = () => setOn(false)
    window.addEventListener('online', up); window.addEventListener('offline', down)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down) }
  }, [])
  return on
}

// ------------------------------------------------------------------ cópia dos dados
function clearDataCache() {
  navigator.serviceWorker?.controller?.postMessage('limpar-dados')
  if ('caches' in window) void caches.delete('dados-v1')
}
/** Chamado a cada mudança de login: apaga a cópia se saiu ou se é outra pessoa. */
export function watchUser(uid: string | null) {
  let last: string | null = null
  try { last = localStorage.getItem('dados-de') } catch { /* ok */ }
  if (!uid) { if (last) clearDataCache(); try { localStorage.removeItem('dados-de') } catch { /* ok */ } return }
  if (last && last !== uid) clearDataCache()
  try { localStorage.setItem('dados-de', uid) } catch { /* ok */ }
}

// ------------------------------------------------------------------ fila de registros
export interface Queued { id: string; uid: string; text: string; image?: { media_type: string; data: string }; sent_at: string }
const DB = 'assistente-offline', STORE = 'fila'
function db(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' })
    r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error)
  })
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db()
  return new Promise((ok, fail) => { const r = fn(d.transaction(STORE, mode).objectStore(STORE)); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error) })
}
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

export async function enqueue(item: Omit<Queued, 'id' | 'sent_at'>) {
  await tx('readwrite', (s) => s.put({ ...item, id: crypto.randomUUID(), sent_at: new Date().toISOString() }))
  notify()
}
export async function queued(uid: string): Promise<Queued[]> {
  try {
    const all = await tx<Queued[]>('readonly', (s) => s.getAll())
    // Itens com mais de 7 dias não são mais enviados (o assistente não saberia a data certa).
    const old = all.filter((q) => Date.now() - new Date(q.sent_at).getTime() > 7 * 86400000)
    for (const q of old) await tx('readwrite', (s) => s.delete(q.id))
    return all.filter((q) => q.uid === uid && !old.includes(q)).sort((a, b) => (a.sent_at < b.sent_at ? -1 : 1))
  } catch { return [] }
}

let flushing = false
/** Envia o que ficou na fila. Devolve quantos foram enviados. */
export async function flushQueue(uid: string): Promise<number> {
  if (flushing || !navigator.onLine) return 0
  flushing = true
  let sent = 0
  try {
    for (const q of await queued(uid)) {
      const { error } = await supabase.functions.invoke('assistant-process', { body: { text: q.text, image: q.image, sent_at: q.sent_at } })
      // Erro de rede: para e tenta depois. Outro erro (ex.: limite do plano): a mensagem sai da fila
      // para não travar as próximas; a pessoa vê o aviso na Caixa de entrada.
      if (error && ((error as Error).name === 'FunctionsFetchError' || /Failed to (fetch|send)|NetworkError|Load failed/i.test(String((error as Error).message)))) break
      await tx('readwrite', (s) => s.delete(q.id))
      if (!error) sent++
    }
  } finally { flushing = false; notify() }
  return sent
}

export function useQueue(uid: string | undefined) {
  const [items, setItems] = useState<Queued[]>([])
  useEffect(() => {
    if (!uid) return
    const load = () => { void queued(uid).then(setItems) }
    load(); listeners.add(load)
    return () => { listeners.delete(load) }
  }, [uid])
  return items
}
