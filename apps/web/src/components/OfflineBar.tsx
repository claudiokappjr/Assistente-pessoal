import { CloudOff, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { flushQueue, useOnline, useQueue } from '../lib/offline'

/** Aviso de "sem internet" e envio automático da fila de registros quando a conexão volta. */
export function OfflineBar() {
  const { session } = useAuth()
  const uid = session?.user.id
  const online = useOnline()
  const fila = useQueue(uid)
  const [done, setDone] = useState(0)

  useEffect(() => {
    if (!online || !uid) return
    let alive = true
    const t = setTimeout(() => { void flushQueue(uid).then((n) => { if (alive && n) { setDone(n); setTimeout(() => alive && setDone(0), 6000) } }) }, 1200)
    return () => { alive = false; clearTimeout(t) }
  }, [online, uid, fila.length])

  if (!online) return (
    <div className="mb-4 flex items-start gap-2 rounded-2xl border-2 border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
      <CloudOff className="mt-0.5 size-4 shrink-0" />
      <span><b>Sem internet.</b> Você está vendo os últimos dados salvos neste aparelho. Para registrar, use o botão <b>Registrar</b>: eu guardo e envio quando a conexão voltar{fila.length ? ` (${fila.length} na fila)` : ''}.</span>
    </div>
  )
  if (fila.length) return (
    <div className="mb-4 flex items-center gap-2 rounded-2xl border-2 border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
      <RefreshCw className="size-4 shrink-0 animate-spin" /> Enviando {fila.length} registro(s) feito(s) sem internet…
    </div>
  )
  if (done) return (
    <div className="mb-4 rounded-2xl border-2 border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
      ✅ {done} registro(s) feito(s) sem internet foram enviados. Confira na Caixa de entrada.
    </div>
  )
  return null
}
