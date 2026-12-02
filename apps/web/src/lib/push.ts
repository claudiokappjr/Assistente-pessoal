// Avisos no celular (Web Push). A chave pública abaixo é pública mesmo (a privada fica no servidor).
import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { isStandalone, platform } from './install'

const VAPID_PUBLIC = 'BME5aXgh0YTegoLHEZX4yse6Cae7Qol-1nyusrGRcgAcsXSNKjkg0gTVcCLN1mvYlYr2UPWm3yU4mL2pS3dYO08'

function urlB64ToUint8(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4)
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

export type PushState = 'carregando' | 'sem-suporte' | 'precisa-instalar' | 'bloqueado' | 'desligado' | 'ligado'

export function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

async function currentSub() {
  const reg = await navigator.serviceWorker.ready
  return reg.pushManager.getSubscription()
}

export async function getPushState(): Promise<PushState> {
  if (platform() === 'ios' && !isStandalone()) return 'precisa-instalar'
  if (!pushSupported()) return 'sem-suporte'
  if (Notification.permission === 'denied') return 'bloqueado'
  const sub = await currentSub().catch(() => null)
  return sub && Notification.permission === 'granted' ? 'ligado' : 'desligado'
}

/** Pede permissão e cadastra este aparelho para receber avisos. */
export async function enablePush(): Promise<PushState> {
  if (platform() === 'ios' && !isStandalone()) return 'precisa-instalar'
  if (!pushSupported()) return 'sem-suporte'
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') return perm === 'denied' ? 'bloqueado' : 'desligado'
  const reg = await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8(VAPID_PUBLIC) })
  const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } }
  // Mesmo aparelho já cadastrado (ex.: por outra conta): passa para a conta atual.
  const { error } = await supabase.rpc('push_register', { _endpoint: j.endpoint, _p256dh: j.keys.p256dh, _auth: j.keys.auth, _ua: navigator.userAgent.slice(0, 200) })
  if (error) throw error
  return 'ligado'
}

export async function disablePush() {
  const sub = await currentSub().catch(() => null)
  if (sub) { await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe().catch(() => {}) }
}

export function usePushState() {
  const [state, setState] = useState<PushState>('carregando')
  useEffect(() => { void getPushState().then(setState) }, [])
  return [state, setState] as const
}
