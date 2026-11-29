import { RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'

declare const __BUILD_ID__: string

/** Confere se o site tem versão mais nova que a aberta (ao abrir, ao voltar ao app e a cada 5 min). */
function useUpdateAvailable() {
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    let alive = true
    const check = async () => {
      try {
        const r = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' })
        if (!r.ok) return
        const { id } = (await r.json()) as { id?: string }
        if (alive && id && id !== __BUILD_ID__) setAvailable(true)
      } catch { /* sem internet: tenta depois */ }
    }
    void check()
    const t = window.setInterval(check, 5 * 60 * 1000)
    const onVisible = () => { if (document.visibilityState === 'visible') void check() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { alive = false; window.clearInterval(t); document.removeEventListener('visibilitychange', onVisible) }
  }, [])
  return available
}

/** Recarrega o app buscando a versão nova (no app da tela inicial não há botão de recarregar). */
export function reloadApp() {
  const u = new URL(window.location.href)
  u.searchParams.set('v', String(Date.now()))
  window.location.replace(u.toString())
}

/** Botão pequeno de atualizar; fica em destaque quando há versão nova. */
export function UpdateButton() {
  const available = useUpdateAvailable()
  const [spinning, setSpinning] = useState(false)
  // Tira o "?v=" da barra depois de atualizar.
  useEffect(() => {
    const u = new URL(window.location.href)
    if (u.searchParams.has('v')) { u.searchParams.delete('v'); window.history.replaceState(window.history.state, '', u.toString()) }
  }, [])
  const go = () => { setSpinning(true); reloadApp() }
  return available ? (
    <button onClick={go} className="flex items-center gap-1 rounded-full bg-brand-600 px-2.5 py-1 text-xs font-semibold text-white shadow-sm animate-pulse" title="Nova versão disponível">
      <RefreshCw className={`size-3.5 ${spinning ? 'animate-spin' : ''}`} /> Atualizar
    </button>
  ) : (
    <button onClick={go} className="btn-ghost !p-2" aria-label="Atualizar o app" title="Atualizar o app">
      <RefreshCw className={`size-4 text-stone-500 ${spinning ? 'animate-spin' : ''}`} />
    </button>
  )
}
