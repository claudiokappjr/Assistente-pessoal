// Instalar o app na tela inicial do celular (PWA).
// Android/Chrome: o navegador avisa que dá para instalar (beforeinstallprompt) e
// mostramos o botão "Instalar". iPhone: a Apple não deixa instalar por botão;
// mostramos o passo a passo (Compartilhar → Adicionar à Tela de Início).
import { useEffect, useState } from 'react'

interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let deferred: InstallEvent | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())
const KEY = 'app-instalado'

export function setupInstall() {
  if (typeof window === 'undefined') return
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as InstallEvent; notify() })
  window.addEventListener('appinstalled', () => { deferred = null; markInstalled() })
  if ('serviceWorker' in navigator && location.hostname !== 'localhost') {
    window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => { /* sem instalação offline */ }) })
  }
}

export function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true
}
export function markInstalled() { try { localStorage.setItem(KEY, '1') } catch { /* ok */ } notify() }
export function isInstalled() {
  if (isStandalone()) return true
  try { return localStorage.getItem(KEY) === '1' } catch { return false }
}

export type Platform = 'ios' | 'android' | 'desktop'
export function platform(): Platform {
  const ua = navigator.userAgent
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios'
  if (/Android/i.test(ua)) return 'android'
  return 'desktop'
}

export function useInstall() {
  const [, force] = useState(0)
  useEffect(() => { const l = () => force((x) => x + 1); listeners.add(l); return () => { listeners.delete(l) } }, [])
  return {
    platform: platform(),
    standalone: isStandalone(),
    installed: isInstalled(),
    canPrompt: !!deferred,
    async prompt() {
      if (!deferred) return false
      await deferred.prompt()
      const { outcome } = await deferred.userChoice
      deferred = null
      if (outcome === 'accepted') markInstalled(); else notify()
      return outcome === 'accepted'
    },
  }
}
