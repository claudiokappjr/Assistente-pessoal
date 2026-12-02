import { Download, MoreVertical, Share, SquarePlus, Smartphone, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { markInstalled, useInstall } from '../lib/install'

/** Explicação passo a passo (iPhone e Android sem o aviso automático). */
export function HowTo({ platform }: { platform: 'ios' | 'android' | 'desktop' }) {
  const steps = platform === 'ios'
    ? [
        { icon: <Share className="size-4" />, text: /CriOS/.test(navigator.userAgent)
          ? <>Toque em <b>Compartilhar</b> (o quadrado com a seta, ao lado do endereço no Chrome)</>
          : <>Toque em <b>Compartilhar</b> (o quadrado com a seta, embaixo no Safari)</> },
        { icon: <SquarePlus className="size-4" />, text: <>Role e toque em <b>Adicionar à Tela de Início</b></> },
        { icon: <Smartphone className="size-4" />, text: <>Toque em <b>Adicionar</b>. O ícone roxo aparece na sua tela</> },
      ]
    : [
        { icon: <MoreVertical className="size-4" />, text: <>Toque nos <b>três pontinhos</b> do navegador (canto de cima)</> },
        { icon: <Download className="size-4" />, text: <>Toque em <b>Instalar app</b> ou <b>Adicionar à tela inicial</b></> },
        { icon: <Smartphone className="size-4" />, text: <>Confirme. O ícone roxo aparece na sua tela</> },
      ]
  return (
    <ol className="space-y-2">
      {steps.map((s, i) => (
        <li key={i} className="flex items-center gap-3 rounded-2xl border-2 border-stone-200 px-3 py-2 text-sm dark:border-stone-700">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-100 font-bold text-brand-800">{i + 1}</span>
          <span className="flex-1">{s.text}</span>
          <span className="text-stone-500">{s.icon}</span>
        </li>
      ))}
      {platform === 'ios' && <li className="text-xs text-stone-500">No iPhone funciona pelo <b>Safari</b> ou pelo <b>Chrome</b>. Se abriu por outro app (WhatsApp, Instagram), toque em "Abrir no navegador" antes.</li>}
    </ol>
  )
}

/** Botão "Instalar o app": instala direto quando o celular permite; senão mostra o passo a passo. */
export function InstallButton({ className = 'btn-outline w-full', label = 'Instalar o app no celular' }: { className?: string; label?: string }) {
  const ins = useInstall()
  const [how, setHow] = useState(false)
  if (ins.standalone) return null
  async function go() { if (ins.canPrompt) { if (!(await ins.prompt())) setHow(false) } else setHow(true) }
  return (
    <>
      <button type="button" className={className} onClick={() => void go()}><Smartphone className="size-4" /> {label}</button>
      {how && <InstallSheet onClose={() => setHow(false)} />}
    </>
  )
}

/** Janela com o botão de instalar (ou o passo a passo do iPhone). */
export function InstallSheet({ onClose, first = false }: { onClose: () => void; first?: boolean }) {
  const ins = useInstall()
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 p-2 sm:items-center" onClick={onClose}>
      <div className="card w-full max-w-md !p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start gap-3">
          <img src="/icon-192.png?v=2" alt="" className="size-14 rounded-2xl" />
          <div className="flex-1">
            <h2 className="text-lg font-bold">{first ? 'Tenha o app na sua tela' : 'Instalar o app'}</h2>
            <p className="text-sm text-stone-500">Abre com um toque, em tela cheia, sem precisar digitar o endereço nem baixar da loja.</p>
          </div>
          <button className="btn-ghost !p-1.5" onClick={onClose} aria-label="Fechar"><X className="size-5" /></button>
        </div>
        {ins.canPrompt ? (
          <button className="btn-primary w-full !py-3 text-base" onClick={() => void ins.prompt().then((ok) => ok && onClose())}><Download className="size-5" /> Instalar agora</button>
        ) : <HowTo platform={ins.platform} />}
        <div className="mt-3 flex justify-between gap-2">
          <button className="btn-ghost text-xs" onClick={() => { markInstalled(); onClose() }}>Já instalei</button>
          <button className="btn-ghost text-xs" onClick={onClose}>{first ? 'Agora não' : 'Fechar'}</button>
        </div>
      </div>
    </div>
  )
}

/**
 * Depois do login, no celular: convida a instalar (uma vez; se fechar, volta a lembrar em 7 dias).
 * Também abre por ?instalar=1 (usado pelo Passo a passo).
 */
export function InstallPrompt() {
  const ins = useInstall()
  const loc = useLocation()
  const nav = useNavigate()
  const [open, setOpen] = useState(false)
  const asked = new URLSearchParams(loc.search).get('instalar') === '1'
  useEffect(() => {
    if (asked) { setOpen(true); return }
    if (ins.installed || ins.platform === 'desktop' || loc.pathname !== '/app') return
    let last = 0
    try { last = Number(localStorage.getItem('instalar-adiado') ?? 0) } catch { /* ok */ }
    if (Date.now() - last < 7 * 86400000) return
    const t = setTimeout(() => setOpen(true), 1500)
    return () => clearTimeout(t)
  }, [asked, ins.installed, ins.platform, loc.pathname])
  if (!open || ins.standalone) return null
  function close() {
    setOpen(false)
    try { localStorage.setItem('instalar-adiado', String(Date.now())) } catch { /* ok */ }
    if (asked) { const p = new URLSearchParams(loc.search); p.delete('instalar'); nav({ search: p.toString() }, { replace: true }) }
  }
  return <InstallSheet first={!asked} onClose={close} />
}
