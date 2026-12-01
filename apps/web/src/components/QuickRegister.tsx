import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Composer } from '../pages/app/Inbox'

/** Botão "Registrar" sempre visível em todas as telas: abre o assistente (texto, voz ou foto). */
export function QuickRegister() {
  const [open, setOpen] = useState(false)
  const loc = useLocation()
  if (loc.pathname === '/app/assistente') return null
  return (
    <>
      <button onClick={() => setOpen(true)} aria-label="Registrar"
        className="fixed bottom-20 right-3 z-30 flex items-center gap-1.5 rounded-full border-2 border-ink bg-brand-500 px-4 py-3 text-sm font-bold text-white shadow-[3px_3px_0_0_var(--color-ink)] active:translate-y-0.5 lg:bottom-6 lg:right-6">
        <Plus className="size-5" /> Registrar
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-2 sm:items-center" onClick={() => setOpen(false)}>
          <div className="card w-full max-w-lg !p-3" onClick={(e) => e.stopPropagation()}>
            <div className="mb-1 flex items-center"><h2 className="flex-1 text-base font-bold">O que você quer registrar?</h2><button onClick={() => setOpen(false)} aria-label="Fechar"><X className="size-5" /></button></div>
            <p className="mb-2 text-xs text-stone-500">Gasto, refeição, treino, compromisso, peso, sintoma… Fale, escreva ou mande foto (prato, nota fiscal, print do treino).</p>
            <Composer autoFocus compact />
          </div>
        </div>
      )}
    </>
  )
}
