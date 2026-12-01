import { ArrowLeftRight, Building2, CalendarClock, Search, FolderKanban, Landmark, LayoutDashboard, List, Pencil, Plus, Settings2, Sparkles, Trash2, WalletCards } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { PendingDrafts } from '../../components/PendingDrafts'
import { Alert, EmptyState, PageHeader, Spinner } from '../../components/ui'
import { errorMessage, supabase } from '../../lib/supabase'
import { money, todayISO } from '../config'
import { BarChart, useCountUp, useShown } from '../wellness/charts'
import { SearchSelect } from '../../components/SearchSelect'
import { FinProvider, finNorm, Modal, useFin } from './data'
import { AssetsTab, DebtsTab, debtBalance, ProjectsTab } from './Patrimony'
import { ReconcileTab } from './Reconcile'
import { FinanceJourney } from './Journey'
import { BankSelect } from './AccountPicker'
import { createAsset, createDebt, createProject } from './quickAdd'
import { OpenItemsTab } from './Receivables'
import { assetOptions, ACCOUNT_KINDS, br, centsToInput, groupOf, parseMoney, PAYER_KINDS, position, type Account, type Category, type Payer, type PayerKind, type Rule, type Tx } from './lib'

const TABS = [
  { key: 'resumo', label: 'Resumo', icon: LayoutDashboard },
  { key: 'extrato', label: 'Extrato', icon: List },
  { key: 'conciliacao', label: 'Conciliação', icon: ArrowLeftRight },
  { key: 'receber', label: 'A receber / pagar', icon: CalendarClock },
  { key: 'patrimonio', label: 'Patrimônio', icon: Building2 },
  { key: 'projetos', label: 'Projetos', icon: FolderKanban },
  { key: 'dividas', label: 'Dívidas', icon: Landmark },
  { key: 'cadastros', label: 'Contas e categorias', icon: Settings2 },
] as const
type TabKey = typeof TABS[number]['key']

const monthStart = (d = todayISO()) => `${d.slice(0, 7)}-01`
const Money = ({ cents, className = '' }: { cents: number; className?: string }) => <span className={`tabular-nums ${className}`}>{money(useCountUp(cents))}</span>

// ------------------------------------------------------------------ lançamento (criar/editar)
function TxForm({ initial, onClose, onSaved }: { initial: Tx | null; onClose: () => void; onSaved: () => void }) {
  const { accounts, categories, assets, projects, debts, payers, reload } = useFin()
  const [f, setF] = useState({
    kind: initial?.kind ?? 'despesa', status: initial?.status ?? 'realizado', description: initial?.description ?? '', amount: centsToInput(initial?.amount_cents),
    occurred_on: initial?.occurred_on ?? todayISO(), due_on: initial?.due_on ?? '', account_id: initial?.account_id ?? '', category_id: initial?.category_id ?? '',
    asset_id: initial?.asset_id ?? '', project_id: initial?.project_id ?? '', debt_id: initial?.debt_id ?? '', payment_method: initial?.payment_method ?? '', notes: initial?.notes ?? '', payer_id: initial?.payer_id ?? '',
  })
  const [error, setError] = useState('')
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))
  const cats = categories.filter((c) => !c.archived && (c.kind === f.kind || c.kind === 'transferencia'))
  async function save(e: FormEvent) {
    e.preventDefault(); setError('')
    const amount = parseMoney(f.amount)
    if (!amount) return setError('Informe o valor.')
    const row = {
      kind: f.kind, status: f.status, description: f.description.trim(), amount_cents: amount, occurred_on: f.occurred_on, due_on: f.status === 'previsto' ? (f.due_on || null) : null,
      account_id: f.account_id || null, category_id: f.category_id || null, category: categories.find((c) => c.id === f.category_id)?.name ?? null,
      asset_id: f.asset_id || null, project_id: f.project_id || null, debt_id: f.debt_id || null, payment_method: f.payment_method.trim() || null, notes: f.notes.trim() || null,
      payer_id: f.kind === 'receita' ? (f.payer_id || null) : null,
    }
    const { error } = initial ? await supabase.from('finance_transactions').update(row).eq('id', initial.id) : await supabase.from('finance_transactions').insert(row)
    if (error) return setError(errorMessage(error))
    onSaved()
  }
  async function remove() {
    if (!initial || !confirm('Apagar este lançamento?')) return
    await supabase.from('fin_statement_lines').update({ status: 'pendente', transaction_id: null }).eq('transaction_id', initial.id)
    await supabase.from('finance_transactions').delete().eq('id', initial.id); onSaved()
  }
  return (
    <Modal title={initial ? 'Editar lançamento' : 'Novo lançamento'} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as Tx['kind'], category_id: '' })}><option value="despesa">Despesa</option><option value="receita">Receita</option></select>
          <select className="input" value={f.status} onChange={set('status')}><option value="realizado">Realizado</option><option value="previsto">Previsto (a pagar/receber)</option></select>
        </div>
        <input className="input" required placeholder="Descrição" value={f.description} onChange={set('description')} />
        <div className="grid grid-cols-2 gap-2">
          <input inputMode="decimal" className="input" required placeholder="Valor R$" value={f.amount} onChange={set('amount')} />
          <input type="date" className="input" value={f.occurred_on} onChange={set('occurred_on')} />
        </div>
        {f.status === 'previsto' && <label className="block"><span className="label">Vencimento</span><input type="date" className="input" value={f.due_on} onChange={set('due_on')} /></label>}
        <div className="grid grid-cols-2 gap-2">
          <SearchSelect value={f.category_id} onChange={(v) => setF((x) => ({ ...x, category_id: v }))} placeholder="Categoria…" options={cats.map((c) => ({ value: c.id, label: c.name, group: c.kind === 'transferencia' ? 'Transferências' : undefined }))} />
          <select className="input" value={f.account_id} onChange={set('account_id')}><option value="">Conta…</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <SearchSelect collapsible value={f.asset_id} onChange={(v) => setF((x) => ({ ...x, asset_id: v }))} placeholder="Bem…" options={assetOptions(assets)} createLabel="Novo bem" onCreate={(n) => createAsset(n, reload, setError, (id) => setF((x) => ({ ...x, asset_id: id })))} />
          <SearchSelect value={f.project_id} onChange={(v) => setF((x) => ({ ...x, project_id: v }))} placeholder="Projeto…" options={projects.map((p) => ({ value: p.id, label: p.name }))} createLabel="Novo projeto" onCreate={(n) => createProject(n, reload, setError, (id) => setF((x) => ({ ...x, project_id: id })))} />
          <SearchSelect value={f.debt_id} onChange={(v) => setF((x) => ({ ...x, debt_id: v }))} placeholder="Dívida…" options={debts.map((d) => ({ value: d.id, label: d.name }))} createLabel="Nova dívida" onCreate={(n) => createDebt(n, reload, setError, (id) => setF((x) => ({ ...x, debt_id: id })))} />
        </div>
        {f.kind === 'receita' && <select className="input" value={f.payer_id} onChange={set('payer_id')}><option value="">Recebido de… (empregador, cliente — opcional)</option>{payers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
        <input className="input" placeholder="Forma de pagamento (opcional)" value={f.payment_method} onChange={set('payment_method')} />
        <textarea className="input min-h-14" placeholder="Observações" value={f.notes} onChange={set('notes')} />
        {error && <Alert>{error}</Alert>}
        <div className="flex gap-2">{initial && <button type="button" className="btn-danger" onClick={() => void remove()}><Trash2 className="size-4" /> Apagar</button>}<button className="btn-primary ml-auto">Salvar</button></div>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ extrato (lista geral ou filtrada)
function StatementTab() {
  const { accounts, categories, payers, readOnly, owner } = useFin()
  const [flt, setFlt] = useState({ account: '', from: monthStart(), to: todayISO(), category: '', text: '', status: '', payer: '' })
  const [rows, setRows] = useState<Tx[] | null>(null)
  const [edit, setEdit] = useState<Tx | 'novo' | null>(null)
  const load = useCallback(async () => {
    let q = supabase.from('finance_transactions').select('*').eq('owner_id', owner).gte('occurred_on', flt.from).lte('occurred_on', flt.to).order('occurred_on', { ascending: false }).limit(1000)
    if (flt.account) q = flt.account === 'sem' ? q.is('account_id', null) : q.eq('account_id', flt.account)
    if (flt.category) q = flt.category === 'sem' ? q.is('category_id', null) : q.eq('category_id', flt.category)
    if (flt.status) q = q.eq('status', flt.status)
    if (flt.payer) q = q.eq('payer_id', flt.payer)
    if (flt.text.trim()) q = q.ilike('description', `%${flt.text.trim()}%`)
    const { data } = await q
    setRows((data ?? []) as Tx[])
  }, [flt, owner])
  useEffect(() => { setRows(null); void load() }, [load])
  // Saldo da conta no fim do período (como no extrato do banco): só quando uma conta está filtrada.
  const [closing, setClosing] = useState<{ at: string; cents: number } | null>(null)
  useEffect(() => {
    setClosing(null)
    const a = accounts.find((x) => x.id === flt.account)
    if (!a) return
    let q = supabase.from('finance_transactions').select('kind, amount_cents, category_id').eq('account_id', a.id).eq('status', 'realizado').lte('occurred_on', flt.to).limit(50000)
    if (a.opening_on) q = q.gt('occurred_on', a.opening_on)
    void q.then(({ data }) => {
      const neutral = new Set(categories.filter((c) => c.affects_balance === false).map((c) => c.id))
      const cents = (data ?? []).reduce((s, t) => (t.category_id && neutral.has(t.category_id) ? s : s + (t.kind === 'receita' ? t.amount_cents : -t.amount_cents)), a.opening_balance_cents)
      setClosing({ at: flt.to, cents })
    })
  }, [flt.account, flt.to, accounts, categories])
  const transfer = new Set(categories.filter((c) => c.kind === 'transferencia').map((c) => c.id))
  const counted = (rows ?? []).filter((t) => !t.category_id || !transfer.has(t.category_id))
  const inc = counted.filter((t) => t.kind === 'receita').reduce((s, t) => s + t.amount_cents, 0)
  const out = counted.filter((t) => t.kind === 'despesa').reduce((s, t) => s + t.amount_cents, 0)
  const acc = (id: string | null) => accounts.find((a) => a.id === id)?.name
  const set = (k: keyof typeof flt) => (e: { target: { value: string } }) => setFlt((x) => ({ ...x, [k]: e.target.value }))
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-7">
        <select className="input !py-1.5" value={flt.account} onChange={set('account')}><option value="">Todas as contas</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}<option value="sem">Sem conta</option></select>
        <input type="date" className="input !py-1.5" value={flt.from} onChange={set('from')} />
        <input type="date" className="input !py-1.5" value={flt.to} onChange={set('to')} />
        <SearchSelect small value={flt.category} onChange={(v) => setFlt((x) => ({ ...x, category: v }))} placeholder="Todas as categorias" options={[{ value: 'sem', label: 'Sem categoria' }, ...categories.filter((c) => !c.merged_into).map((c) => ({ value: c.id, label: c.name, group: c.kind === 'despesa' ? 'Despesas' : c.kind === 'receita' ? 'Receitas' : 'Transferências' }))]} />
        <select className="input !py-1.5" value={flt.status} onChange={set('status')}><option value="">Realizados e previstos</option><option value="realizado">Realizados</option><option value="previsto">Previstos</option></select>
        <SearchSelect small value={flt.payer} onChange={(v) => setFlt((x) => ({ ...x, payer: v }))} placeholder="Todos os pagadores" options={payers.map((p) => ({ value: p.id, label: p.name }))} />
        <input className="input !py-1.5" placeholder="Buscar…" value={flt.text} onChange={set('text')} />
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span>Entradas <b className="text-emerald-600">{money(inc)}</b></span><span>Saídas <b className="text-red-600">{money(out)}</b></span><span>Resultado do período <b>{money(inc - out)}</b></span>
        <span className="text-xs text-stone-500">(entradas − saídas; transferências não contam)</span>
        {closing && <span className="basis-full rounded-xl bg-stone-100 px-3 py-2 dark:bg-stone-800">Saldo da conta em {br(closing.at)}: <b className="tabular-nums">{money(closing.cents)}</b> <span className="text-xs text-stone-500">— compare com o saldo do extrato do banco nesse dia</span></span>}
        {!flt.account && <span className="basis-full text-xs text-stone-500">Para ver o saldo de uma conta numa data, escolha a conta e a data final.</span>}
        {!readOnly && <button className="btn-primary ml-auto !py-1.5" onClick={() => setEdit('novo')}><Plus className="size-4" /> Lançamento</button>}
      </div>
      {rows === null ? <Spinner className="size-6" /> : rows.length === 0 ? <p className="text-sm text-stone-500">Nenhum lançamento nesse filtro.</p> : (
        <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white text-sm dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
          {rows.map((t) => (
            <li key={t.id}>
              <button disabled={readOnly} onClick={() => setEdit(t)} className="flex w-full items-center gap-3 px-3 py-2 text-left enabled:hover:bg-stone-50 dark:enabled:hover:bg-stone-800/50">
                <span className="w-20 shrink-0 tabular-nums text-stone-500">{br(t.occurred_on)}</span>
                <span className="min-w-0 flex-1"><span className="block truncate">{t.description}</span><span className="block truncate text-xs text-stone-500">{[t.category ?? 'sem categoria', t.category_id && categories.find((c) => c.id === t.category_id)?.affects_balance === false ? 'não altera o saldo' : null, acc(t.account_id), t.payer_id ? `de ${payers.find((p) => p.id === t.payer_id)?.name ?? '—'}` : null, t.status === 'previsto' ? 'previsto' : null, t.auto_reconciled ? 'conciliado sozinho' : null].filter(Boolean).join(' · ')}</span></span>
                <span className={`shrink-0 tabular-nums ${t.category_id && transfer.has(t.category_id) ? 'text-stone-500' : t.kind === 'despesa' ? 'text-red-600' : 'text-emerald-600'}`}>{t.kind === 'despesa' ? '−' : '+'}{money(t.amount_cents)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {edit && <TxForm initial={edit === 'novo' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void load() }} />}
    </div>
  )
}

// ------------------------------------------------------------------ resumo
function SummaryTab({ go }: { go: (t: TabKey) => void }) {
  const { accounts, categories, assets, entries, debts, payments, owner, balances } = useFin()
  const shown = useShown(80)
  const [tx, setTx] = useState<Tx[] | null>(null)
  const [pending, setPending] = useState(0)
  useEffect(() => {
    const from = new Date(); from.setMonth(from.getMonth() - 5); from.setDate(1)
    void Promise.all([
      supabase.from('finance_transactions').select('kind, status, amount_cents, occurred_on, category_id, category, account_id').eq('owner_id', owner).gte('occurred_on', from.toISOString().slice(0, 10)).limit(5000),
      supabase.from('fin_statement_lines').select('id', { count: 'exact', head: true }).eq('owner_id', owner).eq('status', 'pendente'),
    ]).then(([t, p]) => { setTx((t.data ?? []) as Tx[]); setPending(p.count ?? 0) })
  }, [owner])
  const transfer = new Set(categories.filter((c) => c.kind === 'transferencia').map((c) => c.id))
  const real = (tx ?? []).filter((t) => t.status === 'realizado' && !(t.category_id && transfer.has(t.category_id)))
  const ym = todayISO().slice(0, 7)
  const month = real.filter((t) => t.occurred_on.startsWith(ym))
  const inc = month.filter((t) => t.kind === 'receita').reduce((s, t) => s + t.amount_cents, 0)
  const out = month.filter((t) => t.kind === 'despesa').reduce((s, t) => s + t.amount_cents, 0)
  const byCat = useMemo(() => {
    const m = new Map<string, number>()
    month.filter((t) => t.kind === 'despesa').forEach((t) => m.set(t.category ?? 'Sem categoria', (m.get(t.category ?? 'Sem categoria') ?? 0) + t.amount_cents))
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
  }, [month])
  const chart = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(); d.setDate(15); d.setMonth(d.getMonth() - 5 + i)
    const k = d.toISOString().slice(0, 7)
    const xs = real.filter((t) => t.occurred_on.startsWith(k))
    return { key: k, label: new Intl.DateTimeFormat('pt-BR', { month: 'short' }).format(d).replace('.', ''), a: xs.filter((t) => t.kind === 'receita').reduce((s, t) => s + t.amount_cents, 0) / 100, b: xs.filter((t) => t.kind === 'despesa').reduce((s, t) => s + t.amount_cents, 0) / 100 }
  })
  const assetsValue = assets.filter((a) => a.status === 'ativo' && a.kind !== 'conta_saldo').reduce((s, a) => s + position(a, entries.filter((e) => e.asset_id === a.id)).value, 0)
  const debtValue = debts.filter((d) => d.status === 'ativa').reduce((s, d) => s + debtBalance(d, payments.filter((p) => p.debt_id === d.id)), 0)
  const cash = accounts.filter((a) => !a.archived).reduce((s, a) => s + (balances.get(a.id) ?? 0), 0)
  const maxCat = Math.max(1, ...byCat.map(([, v]) => v))
  if (tx === null) return <Spinner className="size-6" />
  return (
    <div className="space-y-4">
      {pending > 0 && <button onClick={() => go('conciliacao')} className="flex w-full items-center gap-2 rounded-2xl bg-amber-50 p-3 text-left text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"><ArrowLeftRight className="size-4" /><span className="flex-1"><b>{pending}</b> lançamento(s) do extrato esperando conciliação.</span><span className="underline">Conciliar</span></button>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card !p-4"><div className="text-xs text-stone-500">Entradas do mês</div><Money cents={inc} className="font-display text-2xl font-semibold text-emerald-600" /></div>
        <div className="card !p-4"><div className="text-xs text-stone-500">Saídas do mês</div><Money cents={out} className="font-display text-2xl font-semibold text-red-600" /></div>
        <div className="card !p-4"><div className="text-xs text-stone-500">Saldo em contas</div><Money cents={cash} className="font-display text-2xl font-semibold" /><div className="text-[10px] text-stone-400">saldo inicial + lançamentos depois dele</div></div>
        <button onClick={() => go('patrimonio')} className="card !p-4 text-left"><div className="text-xs text-stone-500">Patrimônio líquido</div><Money cents={assetsValue + cash - debtValue} className="font-display text-2xl font-semibold" /><div className="text-[10px] text-stone-400">bens + contas − dívidas</div></button>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card"><h3 className="mb-1 text-sm font-semibold">Entradas × saídas (6 meses)</h3>
          <div className="mb-2 flex gap-3 text-xs text-stone-500"><span className="flex items-center gap-1"><span className="size-2.5 rounded-sm bg-emerald-500" /> Entradas</span><span className="flex items-center gap-1"><span className="size-2.5 rounded-sm bg-red-400" /> Saídas</span></div>
          <BarChart data={chart} aLabel="Entradas" bLabel="Saídas" unit="R$" aClass="fill-emerald-500" bClass="fill-red-400" height={170} /></section>
        <section className="card"><h3 className="mb-2 text-sm font-semibold">Para onde foi o dinheiro este mês</h3>
          {byCat.length === 0 ? <p className="text-sm text-stone-500">Sem despesas no mês.</p> : (
            <ul className="space-y-1.5">{byCat.map(([c, v], i) => (
              <li key={c}><div className="mb-0.5 flex justify-between text-sm"><span className="truncate">{c}</span><span className="tabular-nums text-stone-500">{money(v)}</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800"><div className="h-full rounded-full bg-red-400 transition-[width] duration-700 ease-out" style={{ width: shown ? `${(v / maxCat) * 100}%` : '0%', transitionDelay: `${i * 60}ms` }} /></div></li>
            ))}</ul>
          )}</section>
      </div>
      {accounts.length > 0 && (
        <section className="card"><h3 className="mb-2 text-sm font-semibold">Contas</h3>
          <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">{accounts.filter((a) => !a.archived).map((a) => <li key={a.id} className="flex justify-between py-1.5"><span>{a.name} <span className="text-xs text-stone-500">· {ACCOUNT_KINDS[a.kind]}</span></span><span className="tabular-nums">{money(balances.get(a.id) ?? a.opening_balance_cents)}</span></li>)}</ul></section>
      )}
      {assets.length > 0 && <p className="text-xs text-stone-500">Maior grupo do patrimônio: {groupOf([...assets].sort((x, y) => position(y, entries.filter((e) => e.asset_id === y.id)).value - position(x, entries.filter((e) => e.asset_id === x.id)).value)[0].kind).label}.</p>}
    </div>
  )
}

// ------------------------------------------------------------------ contas, categorias e regras
function SetupTab() {
  const { accounts, categories, assets, projects, debts, payers, banks, readOnly, reload, owner } = useFin()
  const [acc, setAcc] = useState<Partial<Account> | null>(null)
  const [payer, setPayer] = useState<Partial<Payer> | null>(null)
  const [newCat, setNewCat] = useState({ name: '', kind: 'despesa' as Category['kind'] })
  const [rules, setRules] = useState<Rule[]>([])
  const [error, setError] = useState('')
  const loadRules = useCallback(async () => { const { data } = await supabase.from('fin_rules').select('*').eq('owner_id', owner).order('hits', { ascending: false }); setRules((data ?? []) as Rule[]) }, [owner])
  useEffect(() => { void loadRules() }, [loadRules])
  async function saveAcc(e: FormEvent) {
    e.preventDefault(); setError('')
    if (!acc) return
    if (!acc.bank_id && !acc.name?.trim()) return setError('Escolha o banco (ou dê um apelido, para carteira/dinheiro).')
    // Sem apelido, o nome é montado sozinho: tipo, banco, agência e conta.
    const nick = acc.name_is_auto ? '' : (acc.name?.trim() ?? '')
    const row = { name: nick, kind: acc.kind ?? 'corrente', bank: acc.bank?.trim() || null, bank_id: acc.bank_id || null,
      agency: acc.agency?.trim() || null, account_number: acc.account_number?.trim() || null,
      account_ref: [acc.agency?.trim() && `Ag ${acc.agency.trim()}`, acc.account_number?.trim() && `Conta ${acc.account_number.trim()}`].filter(Boolean).join(' ') || acc.account_ref || null, opening_balance_cents: acc.opening_balance_cents ?? 0, opening_on: acc.opening_on || null, archived: acc.archived ?? false }
    const { error } = acc.id ? await supabase.from('fin_accounts').update(row).eq('id', acc.id) : await supabase.from('fin_accounts').insert(row)
    if (error) return setError(errorMessage(error))
    setAcc(null); await reload()
  }
  async function savePayer(e: FormEvent) {
    e.preventDefault(); setError('')
    if (!payer?.name?.trim()) return
    const row = { name: payer.name.trim(), kind: payer.kind ?? 'empregador', document: payer.document?.trim() || null, notes: payer.notes?.trim() || null, archived: payer.archived ?? false }
    const { error } = payer.id ? await supabase.from('fin_payers').update(row).eq('id', payer.id) : await supabase.from('fin_payers').insert(row)
    if (error) return setError(errorMessage(error).includes('duplicate') ? 'Já existe um pagador com esse nome.' : errorMessage(error))
    setPayer(null); await reload()
  }
  async function addCat() { if (!newCat.name.trim()) return; const { error } = await supabase.from('fin_categories').insert({ name: newCat.name.trim(), kind: newCat.kind }); if (error) setError(errorMessage(error)); else { setNewCat({ ...newCat, name: '' }); await reload() } }
  async function renameCat(c: Category) { const n = prompt('Novo nome da categoria', c.name); if (n?.trim()) { await supabase.from('fin_categories').update({ name: n.trim() }).eq('id', c.id); await reload() } }
  const [managing, setManaging] = useState<Category | null>(null)
  const [catQ, setCatQ] = useState('')
  const visibleCats = categories.filter((c) => !c.merged_into)
  const listedCats = visibleCats.filter((c) => !catQ.trim() || finNorm(c.name).includes(finNorm(catQ)))
  // Duplicadas: mesmo nome (sem acento/maiúscula) e mesmo tipo.
  const dupGroups = useMemo(() => {
    const m = new Map<string, Category[]>()
    for (const c of visibleCats) { const k = `${c.kind}|${finNorm(c.name)}`; m.set(k, [...(m.get(k) ?? []), c]) }
    return [...m.values()].filter((g) => g.length > 1)
  }, [visibleCats])
  async function mergeGroup(g: Category[]) {
    const [keep, ...rest] = [...g].sort((a, b) => Number(a.archived) - Number(b.archived))
    for (const c of rest) { const { error } = await supabase.rpc('fin_merge_categories', { _from: c.id, _to: keep.id }); if (error) return setError(errorMessage(error)) }
    await reload()
  }
  async function archiveCat(c: Category) { await supabase.from('fin_categories').update({ archived: !c.archived }).eq('id', c.id); await reload() }
  const name = (list: { id: string; name: string }[], id: string | null) => list.find((x) => x.id === id)?.name
  return (
    <div className="space-y-6">
      {error && <Alert>{error}</Alert>}
      <section>
        <div className="mb-2 flex items-center justify-between"><h3 className="font-medium">Contas e cartões</h3>{!readOnly && <button className="btn-primary !py-1.5" onClick={() => setAcc({ kind: 'corrente', name_is_auto: true })}><Plus className="size-4" /> Conta</button>}</div>
        {accounts.length === 0 ? <EmptyState icon={WalletCards} title="Nenhuma conta">Cadastre cada conta bancária ou cartão que você vai conciliar.</EmptyState> : (
          <ul className="divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white text-sm dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
            {[...accounts].sort((x, y) => (banks.find((b) => b.id === x.bank_id)?.name ?? x.bank ?? '~').localeCompare(banks.find((b) => b.id === y.bank_id)?.name ?? y.bank ?? '~') || x.name.localeCompare(y.name)).map((a) => <li key={a.id} className="flex items-center gap-2 px-3 py-2"><span className="flex-1">{a.name} <span className="text-xs text-stone-500">· {ACCOUNT_KINDS[a.kind]}{a.bank_id || a.bank ? ` · ${banks.find((b) => b.id === a.bank_id)?.name ?? a.bank}` : ''}{a.account_ref ? ` · ${a.account_ref}` : ''}{a.archived ? ' · arquivada' : ''}</span></span>{!readOnly && <button className="btn-ghost !p-1" onClick={() => setAcc(a)} aria-label="Editar"><Pencil className="size-4" /></button>}</li>)}
          </ul>
        )}
      </section>
      <section>
        <div className="mb-1 flex items-center justify-between"><h3 className="font-medium">Empregadores e pagadores</h3>{!readOnly && <button className="btn-primary !py-1.5" onClick={() => setPayer({ kind: 'empregador' })}><Plus className="size-4" /> Pagador</button>}</div>
        <p className="mb-2 text-xs text-stone-500">Quem te paga: empregador, clientes, inquilino… Na conciliação, escolha em "Recebido de" e o extrato mostra a renda separada por fonte (ajuda no imposto de renda).</p>
        {payers.length === 0 ? <p className="text-sm text-stone-500">Nenhum cadastrado.</p> : (
          <ul className="divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white text-sm dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
            {payers.map((p) => <li key={p.id} className={`flex items-center gap-2 px-3 py-2 ${p.archived ? 'opacity-50' : ''}`}><span className="flex-1">{p.name} <span className="text-xs text-stone-500">· {PAYER_KINDS[p.kind]}{p.document ? ` · ${p.document}` : ''}{p.archived ? ' · arquivado' : ''}</span></span>{!readOnly && <button className="btn-ghost !p-1" onClick={() => setPayer(p)} aria-label="Editar"><Pencil className="size-4" /></button>}</li>)}
          </ul>
        )}
      </section>
      <section>
        <h3 className="mb-2 font-medium">Categorias</h3>
        {!readOnly && <div className="mb-2 flex gap-2"><select className="input max-w-[9rem] !py-1.5" value={newCat.kind} onChange={(e) => setNewCat({ ...newCat, kind: e.target.value as Category['kind'] })}><option value="despesa">Despesa</option><option value="receita">Receita</option><option value="transferencia">Transferência</option></select><input className="input !py-1.5" placeholder="Nova categoria" value={newCat.name} onChange={(e) => setNewCat({ ...newCat, name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && void addCat()} /><button className="btn-primary !py-1.5" onClick={() => void addCat()}><Plus className="size-4" /></button></div>}
        <div className="relative mb-2"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" /><input className="input !py-1.5 pl-9" placeholder="Buscar categoria…" value={catQ} onChange={(e) => setCatQ(e.target.value)} /></div>
        {!readOnly && dupGroups.length > 0 && (
          <div className="mb-3 space-y-1.5 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-900 dark:bg-amber-950/30">
            <div className="font-medium text-amber-900 dark:text-amber-200">Categorias repetidas</div>
            {dupGroups.map((g) => (
              <div key={g[0].id} className="flex flex-wrap items-center gap-2"><span className="flex-1">{g.map((c) => c.name).join(' = ')} <span className="text-xs text-stone-500">({g[0].kind})</span></span><button className="btn-primary !px-2.5 !py-1 text-xs" onClick={() => void mergeGroup(g)}>Juntar em uma</button></div>
            ))}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          {(['despesa', 'receita', 'transferencia'] as const).map((k) => (
            <div key={k}><div className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">{k === 'despesa' ? 'Despesas' : k === 'receita' ? 'Receitas' : 'Transferências'}</div>
              <ul className="space-y-1 text-sm">{listedCats.filter((c) => c.kind === k).map((c) => (
                <li key={c.id} className={`flex items-center gap-1 rounded-lg px-2 py-1 ${c.archived ? 'opacity-50' : 'bg-stone-50 dark:bg-stone-800/50'}`}><span className="flex-1 truncate">{c.name}{!c.affects_balance && <span className="block text-[10px] text-sky-700 dark:text-sky-300">não altera o saldo</span>}</span>{!readOnly && k === 'transferencia' && <button className="text-[11px] text-stone-500 underline" title="Para aplicação automática que continua dentro da conta (ex.: BB Rende Fácil)" onClick={async () => { await supabase.from('fin_categories').update({ affects_balance: !c.affects_balance }).eq('id', c.id); await reload() }}>{c.affects_balance ? 'neutra?' : 'mexe no saldo?'}</button>}{!readOnly && <><button className="btn-ghost !p-0.5" onClick={() => void renameCat(c)} aria-label="Renomear"><Pencil className="size-3.5" /></button><button className="btn-ghost !p-0.5" onClick={() => setManaging(c)} aria-label="Juntar ou excluir" title="Juntar ou excluir"><Trash2 className="size-3.5" /></button><button className="text-[11px] text-stone-500 underline" onClick={() => void archiveCat(c)}>{c.archived ? 'reativar' : 'ocultar'}</button></>}</li>
              ))}</ul></div>
          ))}
        </div>
      </section>
      <section>
        <h3 className="mb-1 flex items-center gap-1.5 font-medium"><Sparkles className="size-4 text-violet-600" /> Regras aprendidas</h3>
        <p className="mb-2 text-xs text-stone-500">Criadas quando você concilia com "Lembrar para os próximos". Com "automática" ligada, lançamentos iguais no próximo extrato são conciliados sozinhos.</p>
        {rules.length === 0 ? <p className="text-sm text-stone-500">Nenhuma ainda.</p> : (
          <ul className="divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white text-sm dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
            {rules.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className="min-w-0 flex-1"><code className="text-xs">{r.pattern}</code><br /><span className="text-xs text-stone-500">→ {name(categories, r.category_id) ?? '—'}{r.description ? ` · "${r.description}"` : ''}{r.asset_id ? ` · bem: ${name(assets, r.asset_id)}` : ''}{r.project_id ? ` · projeto: ${name(projects, r.project_id)}` : ''}{r.debt_id ? ` · dívida: ${name(debts, r.debt_id)}` : ''}{r.payer_id ? ` · de: ${name(payers, r.payer_id)}` : ''} · usada {r.hits}×</span></span>
                {!readOnly && <><label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={r.auto} onChange={async (e) => { await supabase.from('fin_rules').update({ auto: e.target.checked }).eq('id', r.id); void loadRules() }} /> automática</label>
                  <button className="btn-ghost !p-1" onClick={async () => { await supabase.from('fin_rules').delete().eq('id', r.id); void loadRules() }} aria-label="Apagar regra"><Trash2 className="size-3.5" /></button></>}
              </li>
            ))}
          </ul>
        )}
      </section>
      {managing && <CategoryManager c={managing} onClose={() => setManaging(null)} onDone={async () => { setManaging(null); await reload() }} />}
      {payer && (
        <Modal title={payer.id ? 'Editar pagador' : 'Novo empregador / pagador'} onClose={() => setPayer(null)}>
          <form onSubmit={savePayer} className="space-y-3">
            <input className="input" required autoFocus placeholder="Nome (ex.: Empresa Alfa Ltda)" value={payer.name ?? ''} onChange={(e) => setPayer({ ...payer, name: e.target.value })} />
            <div className="grid grid-cols-2 gap-2">
              <select className="input" value={payer.kind ?? 'empregador'} onChange={(e) => setPayer({ ...payer, kind: e.target.value as PayerKind })}>{Object.entries(PAYER_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <input className="input" placeholder="CNPJ / CPF (opcional)" maxLength={20} value={payer.document ?? ''} onChange={(e) => setPayer({ ...payer, document: e.target.value })} />
            </div>
            <textarea className="input min-h-14" placeholder="Observações (opcional)" value={payer.notes ?? ''} onChange={(e) => setPayer({ ...payer, notes: e.target.value })} />
            {payer.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={payer.archived ?? false} onChange={(e) => setPayer({ ...payer, archived: e.target.checked })} /> Arquivar (não paga mais)</label>}
            {error && <Alert>{error}</Alert>}
            <div className="flex gap-2">{payer.id && <button type="button" className="btn-danger" onClick={async () => { if (!confirm('Apagar este pagador? Os lançamentos ficam, só sem o pagador.')) return; await supabase.from('fin_payers').delete().eq('id', payer.id!); setPayer(null); await reload() }}><Trash2 className="size-4" /> Apagar</button>}<button className="btn-primary ml-auto">Salvar</button></div>
          </form>
        </Modal>
      )}
      {acc && (
        <Modal title={acc.id ? 'Editar conta' : 'Nova conta'} onClose={() => setAcc(null)}>
          <form onSubmit={saveAcc} className="space-y-3">
            {!acc.id && <p className="rounded-xl bg-sky-50 p-2.5 text-xs text-sky-900 dark:bg-sky-950/30 dark:text-sky-200">Dica: na <b>Conciliação</b>, ao importar o primeiro extrato, o app lê banco, agência, conta e saldo e cadastra a conta sozinho.</p>}
            <div className="grid grid-cols-2 gap-2">
              <label className="block"><span className="label">Tipo</span><select className="input" value={acc.kind ?? 'corrente'} onChange={(e) => setAcc({ ...acc, kind: e.target.value })}>{Object.entries(ACCOUNT_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
              <label className="block"><span className="label">Banco</span><BankSelect value={acc.bank_id} onChange={(id, name) => setAcc({ ...acc, bank_id: id, bank: name })} /></label>
              <label className="block"><span className="label">Agência</span><input className="input" placeholder="0957" value={acc.agency ?? ''} onChange={(e) => setAcc({ ...acc, agency: e.target.value })} /></label>
              <label className="block"><span className="label">{acc.kind === 'cartao' ? 'Final do cartão' : 'Conta'}</span><input className="input" placeholder={acc.kind === 'cartao' ? '1234' : '6236-7'} value={acc.account_number ?? ''} onChange={(e) => setAcc({ ...acc, account_number: e.target.value })} /></label>
            </div>
            <div className="rounded-xl bg-stone-50 px-3 py-2 text-sm dark:bg-stone-800/50"><span className="text-xs text-stone-500">Vai aparecer como: </span><b>{acc.name_is_auto === false && acc.name ? acc.name : [`${ACCOUNT_KINDS[acc.kind ?? 'corrente']} ${acc.bank ?? ''}`.trim(), acc.agency && `Ag ${acc.agency}`, acc.account_number && `${acc.kind === 'cartao' ? 'final' : 'Conta'} ${acc.account_number}`].filter(Boolean).join(' · ')}</b></div>
            <details className="text-sm" open={acc.name_is_auto === false && !!acc.name}>
              <summary className="cursor-pointer text-stone-500">Dar um apelido (opcional)</summary>
              <input className="input mt-2" placeholder="Ex.: Conta da fazenda" value={acc.name_is_auto === false ? acc.name ?? '' : ''} onChange={(e) => setAcc({ ...acc, name: e.target.value, name_is_auto: !e.target.value.trim() })} />
            </details>
            <div className="grid grid-cols-2 gap-2">
              <label className="block"><span className="label">Saldo inicial (R$)</span><input inputMode="decimal" className="input" key={acc.id ?? 'nova'} defaultValue={centsToInput(acc.opening_balance_cents ?? 0)} onChange={(e) => setAcc({ ...acc, opening_balance_cents: parseMoney(e.target.value) ?? 0 })} /></label>
              <label className="block"><span className="label">Na data</span><input type="date" className="input" value={acc.opening_on ?? ''} onChange={(e) => setAcc({ ...acc, opening_on: e.target.value })} /></label>
            </div>
            {acc.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={acc.archived ?? false} onChange={(e) => setAcc({ ...acc, archived: e.target.checked })} /> Arquivar (conta encerrada)</label>}
            <button className="btn-primary w-full">Salvar</button>
          </form>
        </Modal>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ página
function Inner({ embedded }: { embedded: boolean }) {
  const { loaded, readOnly } = useFin()
  const [params, setParams] = useSearchParams()
  const tab = (TABS.some((t) => t.key === params.get('aba')) ? params.get('aba') : 'resumo') as TabKey
  const go = (t: TabKey) => { const p = new URLSearchParams(params); p.set('aba', t); setParams(p, { replace: true }) }
  // Ir para uma aba já com uma ação (ex.: importar=1 abre a importação).
  const goWith = useCallback((t: string, extra?: Record<string, string>) => {
    const p = new URLSearchParams(); p.set('aba', t); for (const [k, v] of Object.entries(extra ?? {})) p.set(k, v)
    setParams(p, { replace: true }); window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [setParams])
  const [rk, setRk] = useState(0)
  return (
    <div>
      {!embedded && <PageHeader title="Finanças" subtitle="Contas, conciliação do extrato, patrimônio, projetos e dívidas." actions={!readOnly && <div className="flex flex-wrap gap-2"><FinanceJourney go={goWith} /><Link to="/app/assistente" className="btn-outline"><Sparkles className="size-4" /> Pelo assistente</Link></div>} />}
      {!embedded && !readOnly && <PendingDrafts moduleKey="financas" moduleName="Finanças" onDecided={() => setRk((k) => k + 1)} />}
      <div data-tour="fin-tabs" className="-mx-1 mb-5 flex gap-1.5 overflow-x-auto px-1 pb-2 pt-0.5">
        {TABS.map((t) => (
          <button key={t.key} data-tour={`fin-tab-${t.key}`} onClick={() => go(t.key)} className={`flex shrink-0 items-center gap-1.5 rounded-2xl border-2 px-3 py-2 text-sm font-bold transition ${tab === t.key ? 'border-ink bg-brand-500 text-white shadow-[2px_2px_0_0_var(--color-ink)]' : 'border-stone-200 bg-white text-stone-600 hover:border-brand-300 dark:border-stone-700 dark:bg-[#211a3d] dark:text-stone-300'}`}><t.icon className="size-4" />{t.label}</button>
        ))}
      </div>
      {!loaded ? <Spinner className="size-6" /> : (
        <div key={rk}>
          {tab === 'resumo' && <SummaryTab go={go} />}
          {tab === 'extrato' && <StatementTab />}
          {tab === 'conciliacao' && <ReconcileTab />}
          {tab === 'receber' && <OpenItemsTab />}
          {tab === 'patrimonio' && <AssetsTab />}
          {tab === 'projetos' && <ProjectsTab />}
          {tab === 'dividas' && <DebtsTab />}
          {tab === 'cadastros' && <SetupTab />}
        </div>
      )}
    </div>
  )
}

export function FinancePage({ ownerId, embedded = false }: { ownerId?: string; embedded?: boolean }) {
  const { session } = useAuth()
  const owner = ownerId ?? session!.user.id
  return <FinProvider owner={owner} readOnly={owner !== session?.user.id}><Inner embedded={embedded} /></FinProvider>
}

/** Juntar com outra categoria (move os lançamentos) ou excluir se não estiver em uso. */
function CategoryManager({ c, onClose, onDone }: { c: Category; onClose: () => void; onDone: () => void }) {
  const { categories, owner } = useFin()
  const [uses, setUses] = useState<number | null>(null)
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    void Promise.all([
      supabase.from('finance_transactions').select('id', { count: 'exact', head: true }).eq('owner_id', owner).eq('category_id', c.id),
      supabase.from('fin_rules').select('id', { count: 'exact', head: true }).eq('owner_id', owner).eq('category_id', c.id),
    ]).then(([a, b]) => setUses((a.count ?? 0) + (b.count ?? 0)))
  }, [c.id, owner])
  const targets = categories.filter((x) => x.id !== c.id && x.kind === c.kind && !x.merged_into && !x.archived)
  async function merge() {
    if (!to) return
    setBusy(true); setError('')
    const { error } = await supabase.rpc('fin_merge_categories', { _from: c.id, _to: to })
    setBusy(false)
    if (error) return setError(errorMessage(error))
    onDone()
  }
  async function remove() {
    if (!confirm(`Excluir a categoria "${c.name}"?`)) return
    setBusy(true); setError('')
    const { error } = await supabase.from('fin_categories').delete().eq('id', c.id)
    setBusy(false)
    if (error) return setError(errorMessage(error))
    onDone()
  }
  return (
    <Modal title={`Categoria "${c.name}"`} onClose={onClose}>
      <div className="space-y-4 text-sm">
        {uses === null ? <Spinner /> : <p className="text-stone-600 dark:text-stone-400">{uses ? `Usada em ${uses} lançamento(s)/regra(s).` : 'Não está sendo usada.'}</p>}
        <div className="space-y-2 rounded-2xl border border-stone-200 p-3 dark:border-stone-800">
          <div className="font-medium">Juntar com outra categoria</div>
          <p className="text-xs text-stone-500">Tudo que usa "{c.name}" passa para a categoria escolhida, e esta some da lista.</p>
          <div className="flex gap-2">
            <select className="input !py-1.5" value={to} onChange={(e) => setTo(e.target.value)}><option value="">Juntar em…</option>{targets.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
            <button className="btn-primary !py-1.5" disabled={!to || busy} onClick={() => void merge()}>Juntar</button>
          </div>
        </div>
        <div className="space-y-2 rounded-2xl border border-stone-200 p-3 dark:border-stone-800">
          <div className="font-medium">Excluir</div>
          {uses ? <p className="text-xs text-stone-500">Para excluir, primeiro junte com outra categoria (assim nenhum lançamento fica sem categoria).</p> : null}
          <button className="btn-danger !py-1.5" disabled={busy || uses === null || uses > 0} onClick={() => void remove()}><Trash2 className="size-4" /> Excluir categoria</button>
        </div>
        {error && <Alert>{error}</Alert>}
      </div>
    </Modal>
  )
}
