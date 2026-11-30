import { X } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../../lib/supabase'
import type { Account, Asset, AssetEntry, Bank, Category, Debt, DebtPayment, Payer, Project } from './lib'

/** Cadastros de Finanças carregados uma vez e compartilhados pelas abas. */
export interface FinData {
  owner: string; readOnly: boolean
  accounts: Account[]; categories: Category[]; projects: Project[]; assets: Asset[]; entries: AssetEntry[]; debts: Debt[]; payments: DebtPayment[]; payers: Payer[]; banks: Bank[]
  /** Saldo atual de cada conta: saldo inicial + lançamentos realizados depois da data do saldo inicial. */
  balances: Map<string, number>
  loaded: boolean; reload: () => Promise<void>
}
const Ctx = createContext<FinData | null>(null)
export const useFin = () => useContext(Ctx)!

export function FinProvider({ owner, readOnly, children }: { owner: string; readOnly: boolean; children: ReactNode }) {
  const [s, setS] = useState<Omit<FinData, 'owner' | 'readOnly' | 'reload'>>({ accounts: [], categories: [], projects: [], assets: [], entries: [], debts: [], payments: [], payers: [], banks: [], balances: new Map(), loaded: false })
  const reload = useCallback(async () => {
    if (!readOnly) {
      await supabase.rpc('fin_seed_categories')
      // Liga contas novas (ex.: vindas do IR) ao cadastro de bancos.
      const { count } = await supabase.from('fin_accounts').select('id', { count: 'exact', head: true }).eq('owner_id', owner).is('bank_id', null)
      const { count: nb } = await supabase.from('fin_banks').select('id', { count: 'exact', head: true }).eq('owner_id', owner)
      if ((count ?? 0) > 0 || !nb) await supabase.rpc('fin_match_banks')
    }
    const q = <T,>(t: string, order = 'created_at') => supabase.from(t).select('*').eq('owner_id', owner).order(order).then(({ data }) => (data ?? []) as T[])
    const [accounts, categories, projects, assets, entries, debts, payments, payers, banks, txs] = await Promise.all([
      q<Account>('fin_accounts'), q<Category>('fin_categories', 'name'), q<Project>('fin_projects'), q<Asset>('fin_assets', 'name'),
      q<AssetEntry>('fin_asset_entries', 'entry_on'), q<Debt>('fin_debts'), q<DebtPayment>('fin_debt_payments', 'paid_on'), q<Payer>('fin_payers', 'name'), q<Bank>('fin_banks', 'name'),
      supabase.from('finance_transactions').select('account_id, kind, amount_cents, occurred_on, category_id').eq('owner_id', owner).eq('status', 'realizado').not('account_id', 'is', null).limit(50000)
        .then(({ data }) => (data ?? []) as { account_id: string; kind: string; amount_cents: number; occurred_on: string; category_id: string | null }[]),
    ])
    const balances = new Map<string, number>(accounts.map((a) => [a.id, a.opening_balance_cents]))
    const opening = new Map(accounts.map((a) => [a.id, a.opening_on]))
    // Aplicação automática da própria conta (ex.: Rende Fácil) não mexe no saldo.
    const neutral = new Set(categories.filter((c) => c.affects_balance === false).map((c) => c.id))
    for (const t of txs) {
      if (t.category_id && neutral.has(t.category_id)) continue
      const o = opening.get(t.account_id)
      if (o && t.occurred_on <= o) continue
      balances.set(t.account_id, (balances.get(t.account_id) ?? 0) + (t.kind === 'receita' ? t.amount_cents : -t.amount_cents))
    }
    setS({ accounts, categories, projects, assets, entries, debts, payments, payers, banks, balances, loaded: true })
  }, [owner, readOnly])
  useEffect(() => { void reload() }, [reload])
  return <Ctx.Provider value={{ ...s, owner, readOnly, reload }}>{children}</Ctx.Provider>
}

/** Janela simples (fundo escuro, rola no celular). */
export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className={`max-h-[92dvh] w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-3xl dark:bg-stone-900`}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="font-display text-xl font-semibold">{title}</h2>
          <button type="button" className="btn-ghost !p-2" onClick={onClose} aria-label="Fechar"><X className="size-5" /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

/** Mesma regra do banco (public.fin_norm): minúsculas, sem acento, sem números e pontuação. */
export const finNorm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
