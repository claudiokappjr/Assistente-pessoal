import { ArrowLeft, ArrowRight, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react'

export interface TourStep {
  /** Elemento destacado: data-tour="…" (sem alvo = cartão no meio da tela). */
  target?: string
  emoji?: string
  title: string
  body: ReactNode
  /** Botão "Fazer agora" que fecha o tour e abre a tela certa. */
  action?: { label: string; run: () => void }
}

/** Tour guiado: destaca uma parte da tela por vez com um balão explicando. */
export function Tour({ steps, onClose }: { steps: TourStep[]; onClose: (finished: boolean) => void }) {
  const [i, setI] = useState(0)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const step = steps[i]
  useLayoutEffect(() => {
    const el = step.target ? document.querySelector(`[data-tour="${step.target}"]`) : null
    if (!el) { setRect(null); return }
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' })
    const t = setTimeout(() => setRect(el.getBoundingClientRect()), 350)
    return () => clearTimeout(t)
  }, [step])
  useEffect(() => {
    const onResize = () => { const el = step.target ? document.querySelector(`[data-tour="${step.target}"]`) : null; setRect(el ? el.getBoundingClientRect() : null) }
    window.addEventListener('resize', onResize); window.addEventListener('scroll', onResize, true)
    return () => { window.removeEventListener('resize', onResize); window.removeEventListener('scroll', onResize, true) }
  }, [step])
  const last = i === steps.length - 1
  const pad = 8
  // Balão abaixo do destaque (ou acima, se não couber).
  const below = rect ? rect.bottom + 220 < window.innerHeight : true
  const bubbleTop = rect ? (below ? rect.bottom + pad + 10 : Math.max(12, rect.top - pad - 10 - 230)) : undefined
  return (
    <div className="fixed inset-0 z-[70]">
      {rect ? (
        <div className="pointer-events-none fixed rounded-2xl ring-[4px] ring-sun transition-all duration-300"
          style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2, boxShadow: '0 0 0 9999px rgba(29,20,66,0.62)' }} />
      ) : <div className="fixed inset-0 bg-[rgba(29,20,66,0.62)]" />}
      <div className={`fixed inset-x-3 z-[71] mx-auto max-w-md ${rect ? '' : 'top-1/2 -translate-y-1/2'}`} style={rect ? { top: bubbleTop } : undefined}>
        <div className="animate-pop rounded-3xl border-[2.5px] border-ink bg-white p-4 text-stone-800 shadow-[5px_5px_0_0_var(--color-ink)] dark:bg-[#211a3d] dark:text-stone-100">
          <div className="flex items-start gap-3">
            {step.emoji && <span className="text-4xl leading-none">{step.emoji}</span>}
            <div className="min-w-0 flex-1">
              <div className="font-display text-lg font-bold text-ink dark:text-white">{step.title}</div>
              <div className="mt-1 text-sm leading-relaxed">{step.body}</div>
            </div>
            <button className="rounded-full p-1 text-stone-500 hover:bg-stone-100 dark:hover:bg-white/10" onClick={() => onClose(false)} aria-label="Fechar"><X className="size-4" /></button>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <div className="flex gap-1">{steps.map((_, k) => <span key={k} className={`h-2 rounded-full transition-all ${k === i ? 'w-5 bg-brand-500' : 'w-2 bg-stone-300'}`} />)}</div>
            <div className="ml-auto flex gap-2">
              {i > 0 && <button className="btn-ghost !px-2.5 !py-1.5" onClick={() => setI(i - 1)}><ArrowLeft className="size-4" /></button>}
              {step.action && <button className="btn-outline !px-3 !py-1.5" onClick={() => { onClose(last); step.action!.run() }}>{step.action.label}</button>}
              <button className="btn-primary !px-3 !py-1.5" onClick={() => (last ? onClose(true) : setI(i + 1))}>{last ? 'Entendi! 🎉' : <>Próximo <ArrowRight className="size-4" /></>}</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
