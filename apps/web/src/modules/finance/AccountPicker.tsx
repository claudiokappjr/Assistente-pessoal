import { ChevronDown, ChevronRight, Landmark, Plus, Search, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useMemo, useState } from 'react'
import { money } from '../config'
import { finNorm, useFin } from './data'
import { ACCOUNT_KINDS, type Account } from './lib'

/**
 * Escolha de conta com busca e contas agrupadas por banco (expande o banco e escolhe a conta).
 * Mostra o saldo de cada conta no sistema.
 */
export function AccountPicker({ value, onChange, exclude, placeholder = 'Escolher conta…', big = false, includeArchived = false }: {
  value: string; onChange: (id: string) => void; exclude?: string; placeholder?: string; big?: boolean; includeArchived?: boolean
}) {
  const { accounts, balances, banks, reload, readOnly } = useFin()
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState<{ kind: string; bank_id: string; bank: string; agency: string; account_number: string } | null>(null)
  const [addErr, setAddErr] = useState('')
  async function addAccount() {
    if (!adding) return
    if (!adding.bank_id) return setAddErr('Escolha o banco.')
    const { data, error } = await supabase.from('fin_accounts').insert({ name: '', kind: adding.kind, bank_id: adding.bank_id, bank: adding.bank,
      agency: adding.agency.trim() || null, account_number: adding.account_number.trim() || null }).select('id').single()
    if (error) return setAddErr(error.message)
    await reload(); onChange(data.id); setAdding(null); setOpen(false)
  }
  const [q, setQ] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const list = accounts.filter((a) => a.id !== exclude && (includeArchived || !a.archived))
  const bankOf = (a: Account) => banks.find((b) => b.id === a.bank_id)?.name ?? (a.bank?.trim() || 'Sem banco informado')
  const groups = useMemo(() => {
    const t = finNorm(q)
    const m = new Map<string, Account[]>()
    for (const a of list) {
      if (t && !finNorm(`${a.name} ${a.bank ?? ''} ${a.account_ref ?? ''}`).includes(t)) continue
      const b = bankOf(a)
      m.set(b, [...(m.get(b) ?? []), a])
    }
    return [...m.entries()].sort((x, y) => x[0].localeCompare(y[0]))
  }, [list, q])
  const cur = accounts.find((a) => a.id === value)
  const pick = (id: string) => { onChange(id); setOpen(false); setQ('') }
  const toggle = (b: string) => setExpanded((s) => { const n = new Set(s); if (n.has(b)) n.delete(b); else n.add(b); return n })

  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen(!open)} className={`input flex w-full items-center gap-2 text-left ${big ? '!py-2.5' : '!py-1.5'}`}>
        <Landmark className="size-4 shrink-0 text-stone-500" />
        <span className={`min-w-0 flex-1 truncate ${cur ? '' : 'text-stone-400'}`}>{cur ? `${cur.name}${cur.archived ? ' (arquivada)' : ''}` : placeholder}</span>
        <ChevronDown className="size-4 shrink-0 text-stone-400" />
      </button>
      {open && (
        <div className="absolute inset-x-0 top-full z-40 mt-1 max-h-[60dvh] overflow-y-auto rounded-2xl border border-stone-200 bg-white p-2 shadow-xl dark:border-stone-700 dark:bg-stone-900">
          <div className="sticky top-0 z-10 mb-1 flex items-center gap-1 bg-white pb-1 dark:bg-stone-900">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
              <input autoFocus className="input !py-1.5 pl-8" placeholder="Buscar banco ou conta…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <button type="button" className="btn-ghost !p-1.5" onClick={() => setOpen(false)} aria-label="Fechar"><X className="size-4" /></button>
          </div>
          {groups.length === 0 && <p className="px-2 py-3 text-sm text-stone-500">Nenhuma conta encontrada.</p>}
          {!readOnly && (adding ? (
            <div className="mb-2 space-y-2 rounded-2xl border-2 border-brand-300 bg-brand-50/60 p-2.5 dark:border-brand-800 dark:bg-brand-900/20">
              <div className="text-sm font-bold">Nova conta</div>
              <div className="grid grid-cols-2 gap-2">
                <select className="input !py-1.5" value={adding.kind} onChange={(e) => setAdding({ ...adding, kind: e.target.value })}>{Object.entries(ACCOUNT_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                <BankSelect value={adding.bank_id} onChange={(id, name) => setAdding({ ...adding, bank_id: id, bank: name })} />
                <input className="input !py-1.5" placeholder="Agência" value={adding.agency} onChange={(e) => setAdding({ ...adding, agency: e.target.value })} />
                <input className="input !py-1.5" placeholder={adding.kind === 'cartao' ? 'Final do cartão' : 'Conta'} value={adding.account_number} onChange={(e) => setAdding({ ...adding, account_number: e.target.value })} />
              </div>
              {addErr && <p className="text-xs text-red-600">{addErr}</p>}
              <div className="flex gap-2"><button type="button" className="btn-ghost !py-1.5" onClick={() => setAdding(null)}>Cancelar</button><button type="button" className="btn-primary ml-auto !py-1.5" onClick={() => void addAccount()}>Criar e escolher</button></div>
            </div>
          ) : (
            <button type="button" className="mb-1 flex w-full items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-bold text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-white/10" onClick={() => { setAddErr(''); setAdding({ kind: 'corrente', bank_id: '', bank: '', agency: '', account_number: '' }) }}><Plus className="size-4" /> Nova conta (não está na lista)</button>
          ))}
          {groups.map(([bank, accs]) => {
            const isOpen = !!q || expanded.has(bank) || groups.length === 1 || accs.some((a) => a.id === value)
            const total = accs.reduce((s, a) => s + (balances.get(a.id) ?? a.opening_balance_cents), 0)
            return (
              <div key={bank} className="border-b border-stone-100 last:border-0 dark:border-stone-800">
                <button type="button" onClick={() => toggle(bank)} className="flex w-full items-center gap-2 px-2 py-2 text-left text-sm font-semibold">
                  {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                  <span className="flex-1 truncate">{bank}</span>
                  <span className="text-xs font-normal text-stone-500">{accs.length} · {money(total)}</span>
                </button>
                {isOpen && (
                  <ul className="mb-1 ml-6 space-y-0.5">
                    {accs.map((a) => (
                      <li key={a.id}>
                        <button type="button" onClick={() => pick(a.id)} className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${a.id === value ? 'bg-brand-100 font-medium text-brand-900 dark:bg-brand-900/40 dark:text-brand-100' : 'hover:bg-stone-100 dark:hover:bg-stone-800'}`}>
                          <span className="min-w-0 flex-1"><span className="block truncate">{a.name}{a.archived ? ' (arquivada)' : ''}</span><span className="block truncate text-[11px] text-stone-500">{ACCOUNT_KINDS[a.kind] ?? a.kind}{a.account_ref ? ` · ${a.account_ref}` : ''}</span></span>
                          <span className="shrink-0 text-xs tabular-nums text-stone-500">{money(balances.get(a.id) ?? a.opening_balance_cents)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Escolha do banco da conta: lista com busca e "+ Adicionar banco" se não encontrar. */
export function BankSelect({ value, onChange }: { value: string | null | undefined; onChange: (id: string, name: string) => void }) {
  const { banks, reload } = useFin()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState<{ name: string; code: string } | null>(null)
  const [error, setError] = useState('')
  const cur = banks.find((b) => b.id === value)
  const t = finNorm(q)
  const list = banks.filter((b) => !t || finNorm(`${b.name} ${b.code ?? ''}`).includes(t))
  async function add() {
    if (!adding?.name.trim()) return
    const { data, error } = await supabase.from('fin_banks').insert({ name: adding.name.trim(), code: adding.code.trim() || null }).select('id, name').single()
    if (error) return setError(error.message.includes('duplicate') ? 'Esse banco já está cadastrado.' : error.message)
    await reload(); onChange(data.id, data.name); setAdding(null); setOpen(false); setQ('')
  }
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen(!open)} className="input flex w-full items-center gap-2 text-left">
        <Landmark className="size-4 shrink-0 text-stone-500" />
        <span className={`flex-1 truncate ${cur ? '' : 'text-stone-400'}`}>{cur ? `${cur.name}${cur.code ? ` (${cur.code})` : ''}` : 'Banco…'}</span>
        <ChevronDown className="size-4 text-stone-400" />
      </button>
      {open && (
        <div className="absolute inset-x-0 top-full z-50 mt-1 max-h-72 overflow-y-auto rounded-2xl border border-stone-200 bg-white p-2 shadow-xl dark:border-stone-700 dark:bg-stone-900">
          {adding ? (
            <div className="space-y-2 p-1">
              <input autoFocus className="input !py-1.5" placeholder="Nome do banco" value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} />
              <input className="input !py-1.5" placeholder="Código (opcional, ex.: 001)" value={adding.code} onChange={(e) => setAdding({ ...adding, code: e.target.value })} maxLength={5} />
              {error && <p className="text-xs text-red-600">{error}</p>}
              <div className="flex gap-2"><button type="button" className="btn-ghost !py-1.5" onClick={() => setAdding(null)}>Voltar</button><button type="button" className="btn-primary ml-auto !py-1.5" onClick={() => void add()}>Adicionar</button></div>
            </div>
          ) : (
            <>
              <div className="relative mb-1"><Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-stone-400" /><input autoFocus className="input !py-1.5 pl-8" placeholder="Buscar banco…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
              {list.map((b) => <button type="button" key={b.id} onClick={() => { onChange(b.id, b.name); setOpen(false); setQ('') }} className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-sm ${b.id === value ? 'bg-brand-100 font-medium dark:bg-brand-900/40' : 'hover:bg-stone-100 dark:hover:bg-stone-800'}`}><span>{b.name}</span><span className="text-xs text-stone-500">{b.code}</span></button>)}
              {list.length === 0 && <p className="px-2 py-2 text-sm text-stone-500">Não encontrei "{q}".</p>}
              <button type="button" className="mt-1 flex w-full items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium text-brand-700 hover:bg-stone-100 dark:text-brand-300 dark:hover:bg-stone-800" onClick={() => { setAdding({ name: q, code: '' }); setError('') }}><Plus className="size-4" /> Adicionar banco{q ? ` "${q}"` : ''}</button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
