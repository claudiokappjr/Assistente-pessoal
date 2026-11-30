import { Check, ChevronDown, ChevronRight, Plus, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

export interface SearchOption { value: string; label: string; group?: string; hint?: string }

const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

/**
 * Lista de escolha com busca (padrão do app para qualquer lista que possa crescer).
 * Opcional: "+ criar" com o texto digitado.
 */
export function SearchSelect({ value, onChange, options, placeholder = 'Escolher…', createLabel, onCreate, small = false, clearable = true, className = '', collapsible = false }: {
  value: string; onChange: (v: string) => void; options: SearchOption[]; placeholder?: string
  createLabel?: string; onCreate?: (text: string) => Promise<string | void> | void; small?: boolean; clearable?: boolean; className?: string
  /** Grupos fechados (só o nome e a quantidade); toque para abrir. Com busca, abrem sozinhos. */
  collapsible?: boolean
}) {
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set())
  const toggleGroup = (g: string) => setOpenGroups((s) => { const n = new Set(s); if (n.has(g)) n.delete(g); else n.add(g); return n })
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  const cur = options.find((o) => o.value === value)
  const list = useMemo(() => {
    const t = norm(q.trim())
    return t ? options.filter((o) => norm(`${o.label} ${o.group ?? ''} ${o.hint ?? ''}`).includes(t)) : options
  }, [options, q])
  const groups = useMemo(() => {
    const m = new Map<string, SearchOption[]>()
    for (const o of list) m.set(o.group ?? '', [...(m.get(o.group ?? '') ?? []), o])
    return [...m.entries()]
  }, [list])
  const pick = (v: string) => { onChange(v); setOpen(false); setQ('') }
  async function create() {
    if (!onCreate || !q.trim()) return
    const id = await onCreate(q.trim())
    if (id) pick(id)
  }
  return (
    <div ref={box} className={`relative ${className}`}>
      <button type="button" onClick={() => setOpen(!open)} className={`input flex w-full items-center gap-2 text-left ${small ? '!py-1.5' : ''}`}>
        <span className={`min-w-0 flex-1 truncate ${cur ? '' : 'text-stone-400'}`}>{cur?.label ?? placeholder}</span>
        {clearable && cur && <span role="button" tabIndex={-1} className="text-stone-400 hover:text-stone-600" onClick={(e) => { e.stopPropagation(); onChange('') }} aria-label="Limpar"><X className="size-4" /></span>}
        <ChevronDown className="size-4 shrink-0 text-stone-400" />
      </button>
      {open && (
        <div className="absolute inset-x-0 top-full z-50 mt-1 max-h-[55dvh] min-w-[16rem] overflow-y-auto rounded-2xl border border-stone-200 bg-white p-2 shadow-xl dark:border-stone-700 dark:bg-stone-900">
          <div className="sticky top-0 z-10 bg-white pb-1 dark:bg-stone-900">
            <div className="relative"><Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
              <input autoFocus className="input !py-1.5 pl-8" placeholder="Buscar…" value={q} onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (list.length === 1) pick(list[0].value); else if (!list.length && onCreate) void create() } if (e.key === 'Escape') setOpen(false) }} />
            </div>
          </div>
          {groups.map(([g, os]) => {
            const isOpen = !collapsible || !g || !!q.trim() || openGroups.has(g) || groups.length === 1 || os.some((o) => o.value === value)
            return (
            <div key={g} className={collapsible && g ? 'border-b border-stone-100 last:border-0 dark:border-stone-800' : ''}>
              {g && (collapsible
                ? <button type="button" onClick={() => toggleGroup(g)} className="flex w-full items-center gap-2 px-2 py-2 text-left text-sm font-semibold">{isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}<span className="flex-1">{g}</span><span className="text-xs font-normal text-stone-500">{os.length}</span></button>
                : <div className="px-2 pb-0.5 pt-2 text-[11px] font-semibold uppercase tracking-wide text-stone-500">{g}</div>)}
              {isOpen && os.map((o) => (
                <button type="button" key={o.value} onClick={() => pick(o.value)} className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${o.value === value ? 'bg-brand-100 font-medium dark:bg-brand-900/40' : 'hover:bg-stone-100 dark:hover:bg-stone-800'}`}>
                  <span className="min-w-0 flex-1"><span className="block truncate">{o.label}</span>{o.hint && <span className="block truncate text-[11px] text-stone-500">{o.hint}</span>}</span>
                  {o.value === value && <Check className="size-4 text-brand-700" />}
                </button>
              ))}
            </div>
            )
          })}
          {list.length === 0 && <p className="px-2 py-2 text-sm text-stone-500">Nada encontrado{q ? ` para "${q}"` : ''}.</p>}
          {onCreate && (
            <button type="button" onClick={() => void create()} disabled={!q.trim()} className="mt-1 flex w-full items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium text-brand-700 enabled:hover:bg-stone-100 disabled:opacity-50 dark:text-brand-300 dark:enabled:hover:bg-stone-800">
              <Plus className="size-4" /> {createLabel ?? 'Criar'}{q.trim() ? ` "${q.trim()}"` : ' (digite o nome na busca)'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
