import { Building2, ChevronRight, FileText, FolderKanban, Landmark, Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Alert, EmptyState, Spinner } from '../../components/ui'
import { errorMessage, supabase } from '../../lib/supabase'
import { money, todayISO } from '../config'
import { useCountUp, useShown } from '../wellness/charts'
import { Modal, useFin } from './data'
import {
  ASSET_GROUPS, ASSET_KIND_LABEL, br, centsToInput, DEBT_KINDS, ENTRY_KINDS, groupOf, parseMoney, position, QTY_KINDS,
  type Asset, type AssetEntry, type Debt, type Project, type Tx,
} from './lib'

const Money = ({ cents, className = '' }: { cents: number; className?: string }) => <span className={`tabular-nums ${className}`}>{money(useCountUp(cents))}</span>
const tone = (c: number) => (c > 0 ? 'text-emerald-600' : c < 0 ? 'text-red-600' : 'text-stone-500')

// ------------------------------------------------------------------ formulário de bem
function AssetForm({ initial, onClose }: { initial: Asset | null; onClose: () => void }) {
  const { projects, reload } = useFin()
  const [f, setF] = useState({
    name: initial?.name ?? '', kind: initial?.kind ?? 'imovel_urbano', subtype: initial?.subtype ?? '', ticker: initial?.ticker ?? '', project_id: initial?.project_id ?? '',
    acquired_on: initial?.acquired_on ?? '', current_value: centsToInput(initial?.current_value_cents), valued_on: initial?.valued_on ?? '',
    status: initial?.status ?? 'ativo', identifier: initial?.details?.identificador ?? '', notes: initial?.notes ?? '',
    first_cost: '', first_qty: '',
  })
  const [error, setError] = useState('')
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))
  async function save(e: FormEvent) {
    e.preventDefault(); setError('')
    const row = {
      name: f.name.trim(), kind: f.kind, subtype: f.subtype.trim() || null, ticker: f.ticker.trim().toUpperCase() || null, project_id: f.project_id || null,
      acquired_on: f.acquired_on || null, current_value_cents: parseMoney(f.current_value), valued_on: f.valued_on || (f.current_value ? todayISO() : null),
      status: f.status, details: { ...(initial?.details ?? {}), ...(f.identifier ? { identificador: f.identifier.trim() } : {}) }, notes: f.notes.trim() || null,
    }
    const res = initial ? await supabase.from('fin_assets').update(row).eq('id', initial.id).select('id').single() : await supabase.from('fin_assets').insert(row).select('id').single()
    if (res.error) return setError(errorMessage(res.error))
    const cost = parseMoney(f.first_cost)
    if (!initial && cost) await supabase.from('fin_asset_entries').insert({ asset_id: res.data.id, kind: 'compra', entry_on: f.acquired_on || todayISO(), amount_cents: cost, quantity: Number(f.first_qty.replace(',', '.')) || null, notes: 'Custo de aquisição' })
    await reload(); onClose()
  }
  async function remove() {
    if (!initial || !confirm('Apagar este bem e todo o histórico dele? Lançamentos do extrato continuam, só perdem a ligação.')) return
    await supabase.from('fin_assets').delete().eq('id', initial.id); await reload(); onClose()
  }
  return (
    <Modal title={initial ? 'Editar bem' : 'Novo bem'} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <label className="block"><span className="label">Tipo</span>
          <select className="input" value={f.kind} onChange={set('kind')}>{ASSET_GROUPS.map((g) => <optgroup key={g.key} label={g.label}>{g.kinds.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup>)}</select></label>
        <label className="block"><span className="label">Nome</span><input className="input" required value={f.name} onChange={set('name')} placeholder="Ex.: Apartamento Centro, CDB Banco X, Hilux 2020, Fazenda Boa Vista" /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="label">Detalhe</span><input className="input" value={f.subtype} onChange={set('subtype')} placeholder={QTY_KINDS.has(f.kind) ? 'Ex.: PN, FII' : 'Ex.: casa, CDB, trator'} /></label>
          {QTY_KINDS.has(f.kind) ? <label className="block"><span className="label">Código (ticker)</span><input className="input uppercase" value={f.ticker} onChange={set('ticker')} placeholder="PETR4" /></label>
            : <label className="block"><span className="label">Identificação</span><input className="input" value={f.identifier} onChange={set('identifier')} placeholder="Matrícula, placa, CNPJ…" /></label>}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="label">Data de aquisição</span><input type="date" className="input" value={f.acquired_on} onChange={set('acquired_on')} /></label>
          <label className="block"><span className="label">Projeto</span><select className="input" value={f.project_id} onChange={set('project_id')}><option value="">—</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        </div>
        {!initial && (
          <div className="grid grid-cols-2 gap-2 rounded-2xl bg-stone-50 p-3 dark:bg-stone-800/50">
            <label className="block"><span className="label">Quanto custou (R$)</span><input inputMode="decimal" className="input" value={f.first_cost} onChange={set('first_cost')} placeholder="0,00" /></label>
            {QTY_KINDS.has(f.kind) && <label className="block"><span className="label">Quantidade</span><input inputMode="decimal" className="input" value={f.first_qty} onChange={set('first_qty')} /></label>}
            <p className="col-span-2 text-[11px] text-stone-500">Vira a primeira compra do bem. Outras compras, vendas e despesas você lança depois, ou ligando pelo extrato.</p>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="label">Valor de mercado hoje (R$)</span><input inputMode="decimal" className="input" value={f.current_value} onChange={set('current_value')} placeholder="opcional" /></label>
          <label className="block"><span className="label">Situação</span><select className="input" value={f.status} onChange={set('status')}><option value="ativo">Tenho</option><option value="vendido">Vendido</option></select></label>
        </div>
        <label className="block"><span className="label">Observações</span><textarea className="input min-h-14" value={f.notes} onChange={set('notes')} /></label>
        {error && <Alert>{error}</Alert>}
        <div className="flex gap-2">{initial && <button type="button" className="btn-danger" onClick={() => void remove()}><Trash2 className="size-4" /> Apagar</button>}<button className="btn-primary ml-auto">Salvar</button></div>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ detalhe do bem
function AssetDetail({ asset, onClose, onEdit }: { asset: Asset; onClose: () => void; onEdit: () => void }) {
  const { entries, readOnly, reload } = useFin()
  const list = entries.filter((e) => e.asset_id === asset.id)
  const p = position(asset, list)
  const qty = QTY_KINDS.has(asset.kind)
  const [f, setF] = useState({ kind: 'compra' as AssetEntry['kind'], entry_on: todayISO(), amount: '', quantity: '', fees: '', notes: '' })
  const [error, setError] = useState('')
  async function add(e: FormEvent) {
    e.preventDefault(); setError('')
    const amount = parseMoney(f.amount)
    if (amount == null) return setError('Informe o valor.')
    const { error } = await supabase.from('fin_asset_entries').insert({ asset_id: asset.id, kind: f.kind, entry_on: f.entry_on, amount_cents: amount, quantity: Number(f.quantity.replace(',', '.')) || null, fees_cents: parseMoney(f.fees) ?? 0, notes: f.notes.trim() || null })
    if (error) return setError(errorMessage(error))
    if (f.kind === 'venda' && qty && p.qty - (Number(f.quantity.replace(',', '.')) || 0) <= 0) await supabase.from('fin_assets').update({ status: 'vendido' }).eq('id', asset.id)
    setF({ ...f, amount: '', quantity: '', fees: '', notes: '' }); await reload()
  }
  async function del(id: string) { if (confirm('Apagar este movimento?')) { await supabase.from('fin_asset_entries').delete().eq('id', id); await reload() } }
  return (
    <Modal title={asset.name} onClose={onClose} wide>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-stone-500">
        <span className={`badge text-white ${groupOf(asset.kind).color}`}>{ASSET_KIND_LABEL[asset.kind]}</span>
        {asset.ticker && <span className="badge bg-stone-100 dark:bg-stone-800">{asset.ticker}</span>}
        {asset.status === 'vendido' && <span className="badge bg-stone-200 dark:bg-stone-700">Vendido</span>}
        {asset.irpf_code && <span className="text-xs">IRPF {asset.irpf_code}</span>}
        {!readOnly && <button className="btn-ghost ml-auto !px-2 !py-1 text-xs" onClick={onEdit}><Pencil className="size-3.5" /> Editar bem</button>}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl bg-stone-50 p-3 dark:bg-stone-800/50"><div className="text-[11px] text-stone-500">Custo (investido)</div><Money cents={p.cost} className="font-display text-lg font-semibold" /></div>
        <div className="rounded-xl bg-stone-50 p-3 dark:bg-stone-800/50"><div className="text-[11px] text-stone-500">Valor atual</div><Money cents={p.value} className="font-display text-lg font-semibold" />{p.market == null && asset.status === 'ativo' && <div className="text-[10px] text-stone-400">sem avaliação: usa o custo</div>}</div>
        <div className="rounded-xl bg-stone-50 p-3 dark:bg-stone-800/50"><div className="text-[11px] text-stone-500">Lucro/prejuízo realizado</div><Money cents={p.realized} className={`font-display text-lg font-semibold ${tone(p.realized)}`} /></div>
        <div className="rounded-xl bg-stone-50 p-3 dark:bg-stone-800/50"><div className="text-[11px] text-stone-500">Resultado total</div><Money cents={p.result} className={`font-display text-lg font-semibold ${tone(p.result)}`} /><div className="text-[10px] text-stone-400">vendas + rendimentos − despesas + valorização</div></div>
      </div>
      {qty && <p className="mt-2 text-sm">Quantidade: <b>{p.qty.toLocaleString('pt-BR')}</b>{p.avgPrice != null && <> · Preço médio: <b>{money(p.avgPrice)}</b></>}</p>}
      {(p.income > 0 || p.expenses > 0) && <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">Rendimentos {money(p.income)} · Despesas do bem {money(p.expenses)}</p>}

      <h3 className="mb-2 mt-4 text-sm font-semibold">Movimentos</h3>
      {list.length === 0 ? <p className="text-sm text-stone-500">Nenhum movimento ainda.</p> : (
        <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 text-sm dark:divide-stone-800 dark:border-stone-800">
          {[...list].reverse().map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <span className="w-20 tabular-nums text-stone-500">{br(e.entry_on)}</span>
              <span className="flex-1">{ENTRY_KINDS[e.kind]}{e.quantity ? ` · ${Number(e.quantity).toLocaleString('pt-BR')} un.` : ''}{e.notes ? ` · ${e.notes}` : ''}{e.transaction_id ? ' · do extrato' : ''}</span>
              <span className="tabular-nums">{money(e.amount_cents)}</span>
              {!readOnly && !e.transaction_id && <button className="btn-ghost !p-1" onClick={() => void del(e.id)} aria-label="Apagar"><Trash2 className="size-3.5" /></button>}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <form onSubmit={add} className="mt-3 grid grid-cols-2 gap-2 rounded-2xl bg-stone-50 p-3 sm:grid-cols-6 dark:bg-stone-800/50">
          <select className="input col-span-2 !py-1.5" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as AssetEntry['kind'] })}>{Object.entries(ENTRY_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <input type="date" className="input !py-1.5" value={f.entry_on} onChange={(e) => setF({ ...f, entry_on: e.target.value })} />
          <input inputMode="decimal" className="input !py-1.5" placeholder="Valor R$" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          {qty && (f.kind === 'compra' || f.kind === 'venda') ? <input inputMode="decimal" className="input !py-1.5" placeholder="Qtd." value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} /> : <input className="input !py-1.5" placeholder="Obs." value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />}
          <button className="btn-primary !py-1.5"><Plus className="size-4" /> Lançar</button>
          {(f.kind === 'compra' || f.kind === 'venda') && <input inputMode="decimal" className="input col-span-2 !py-1.5" placeholder="Taxas/corretagem R$ (opcional)" value={f.fees} onChange={(e) => setF({ ...f, fees: e.target.value })} />}
        </form>
      )}
      {error && <div className="mt-2"><Alert>{error}</Alert></div>}
      {qty && <p className="mt-3 text-[11px] text-stone-500">Ações, fundos e cripto usam <b>preço médio</b> (regra da Receita): cada compra entra com data, quantidade e valor; na venda, o lucro é o valor vendido menos o preço médio × quantidade. Não precisa controlar compra por compra.</p>}
    </Modal>
  )
}

// ------------------------------------------------------------------ importar IRPF
interface IrpfAsset { group_code: string | null; item_code: string | null; kind: string; name: string; description: string | null; value_prev_cents: number; value_cents: number; identifier: string | null }
interface IrpfDebt { code: string | null; kind: string; name: string; creditor: string | null; description: string | null; value_prev_cents: number; value_cents: number }
function IrpfImport({ onClose }: { onClose: () => void }) {
  const { owner, reload } = useFin()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [data, setData] = useState<{ calendar_year: string | null; assets: IrpfAsset[]; debts: IrpfDebt[] } | null>(null)
  const [pick, setPick] = useState<Set<string>>(new Set())
  async function read(file: File) {
    setError(''); setBusy('Lendo a declaração com a IA… (pode levar 1 a 2 minutos)')
    try {
      const path = `${owner}/irpf/${crypto.randomUUID()}.pdf`
      const up = await supabase.storage.from('finance-files').upload(path, file, { contentType: 'application/pdf' })
      if (up.error) throw new Error(up.error.message)
      const { data: d, error } = await supabase.functions.invoke('finance-doc-parse', { body: { path, kind: 'irpf' } })
      if (error) { let m = 'Não consegui ler a declaração.'; try { m = (await (error as { context?: Response }).context?.json())?.error ?? m } catch { /* */ } throw new Error(m) }
      setData(d)
      setPick(new Set([...d.assets.map((_: unknown, i: number) => `a${i}`), ...d.debts.map((_: unknown, i: number) => `d${i}`)]))
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy('') }
  }
  async function save() {
    if (!data) return
    setBusy('Salvando…')
    const year = data.calendar_year && /^\d{4}$/.test(data.calendar_year) ? data.calendar_year : String(new Date().getFullYear() - 1)
    const date = `${year}-12-31`
    for (const [i, a] of data.assets.entries()) {
      if (!pick.has(`a${i}`)) continue
      const { data: row, error } = await supabase.from('fin_assets').insert({
        name: a.name.slice(0, 160), kind: a.kind, irpf_code: [a.group_code, a.item_code].filter(Boolean).join('-') || null,
        irpf_value_prev_cents: a.value_prev_cents, irpf_value_cents: a.value_cents, notes: a.description,
        details: a.identifier ? { identificador: a.identifier } : {}, status: a.value_cents > 0 ? 'ativo' : 'vendido',
      }).select('id').single()
      if (error) { setBusy(''); return setError(errorMessage(error)) }
      const cost = a.value_cents || a.value_prev_cents
      if (cost > 0) await supabase.from('fin_asset_entries').insert({ asset_id: row.id, kind: 'compra', entry_on: date, amount_cents: cost, notes: `Saldo da declaração ${Number(year) + 1} (custo pelo IR)` })
    }
    for (const [i, d] of data.debts.entries()) {
      if (!pick.has(`d${i}`) || d.value_cents <= 0) continue
      await supabase.from('fin_debts').insert({ name: d.name.slice(0, 120), kind: d.kind, creditor: d.creditor, principal_cents: d.value_cents, started_on: date, notes: `Saldo devedor em 31/12/${year} pela declaração. ${d.description ?? ''}`.trim() })
    }
    await reload(); setBusy(''); onClose()
  }
  const toggle = (k: string) => setPick((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })
  return (
    <Modal title="Importar da declaração do IR" onClose={onClose} wide>
      <input ref={input} type="file" accept=".pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = '' }} />
      {!data ? (
        <div className="space-y-3">
          <button className="flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-stone-300 p-6 text-center hover:border-brand-400 dark:border-stone-700" disabled={!!busy} onClick={() => input.current?.click()}>
            {busy ? <Spinner className="size-6" /> : <FileText className="size-7 text-brand-600" />}
            <span className="font-medium">{busy || 'Escolher o PDF da declaração'}</span>
            <span className="text-xs text-stone-500">O PDF completo que o programa do IR gera (ou o recibo + declaração)</span>
          </button>
          <p className="text-xs text-stone-500">A IA lê as fichas <b>Bens e Direitos</b> e <b>Dívidas e Ônus</b>. Você confere tudo antes de salvar. O arquivo é apagado logo depois da leitura.</p>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm">Ano-calendário <b>{data.calendar_year ?? '?'}</b>. Desmarque o que não quiser trazer. O valor em 31/12 entra como <b>custo</b> do bem (é o custo pelo IR).</p>
          <div>
            <h3 className="mb-1 text-sm font-semibold">Bens e direitos ({data.assets.length})</h3>
            <ul className="max-h-72 divide-y divide-stone-100 overflow-y-auto rounded-xl border border-stone-200 text-sm dark:divide-stone-800 dark:border-stone-800">
              {data.assets.map((a, i) => (
                <li key={i} className="flex items-start gap-2 px-3 py-2">
                  <input type="checkbox" className="mt-1" checked={pick.has(`a${i}`)} onChange={() => toggle(`a${i}`)} />
                  <span className="min-w-0 flex-1"><b>{a.name}</b> <span className="text-xs text-stone-500">· {ASSET_KIND_LABEL[a.kind] ?? a.kind} · {[a.group_code, a.item_code].filter(Boolean).join('-')}</span><br /><span className="line-clamp-2 text-xs text-stone-500">{a.description}</span></span>
                  <span className="shrink-0 text-right tabular-nums">{money(a.value_cents)}<br /><span className="text-[10px] text-stone-400">antes {money(a.value_prev_cents)}</span></span>
                </li>
              ))}
            </ul>
          </div>
          {data.debts.length > 0 && (
            <div>
              <h3 className="mb-1 text-sm font-semibold">Dívidas ({data.debts.length})</h3>
              <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 text-sm dark:divide-stone-800 dark:border-stone-800">
                {data.debts.map((d, i) => (
                  <li key={i} className="flex items-center gap-2 px-3 py-2"><input type="checkbox" checked={pick.has(`d${i}`)} onChange={() => toggle(`d${i}`)} /><span className="flex-1">{d.name} <span className="text-xs text-stone-500">· {DEBT_KINDS[d.kind]}</span></span><span className="tabular-nums">{money(d.value_cents)}</span></li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-amber-700 dark:text-amber-300">Lido por IA: confira os valores com a declaração.</p>
          <div className="flex gap-2"><button className="btn-ghost" onClick={() => setData(null)}>Outro arquivo</button><button className="btn-primary ml-auto" disabled={!!busy || pick.size === 0} onClick={() => void save()}>{busy ? <Spinner /> : null} Trazer {pick.size} item(ns)</button></div>
        </div>
      )}
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
    </Modal>
  )
}

// ------------------------------------------------------------------ aba Patrimônio
export function AssetsTab() {
  const { assets, entries, debts, payments, readOnly } = useFin()
  const shown = useShown(80)
  const [form, setForm] = useState<Asset | 'novo' | null>(null)
  const [detail, setDetail] = useState<Asset | null>(null)
  const [irpf, setIrpf] = useState(false)
  const [showSold, setShowSold] = useState(false)
  const pos = useMemo(() => new Map(assets.map((a) => [a.id, position(a, entries.filter((e) => e.asset_id === a.id))])), [assets, entries])
  const groups = ASSET_GROUPS.map((g) => {
    const list = assets.filter((a) => groupOf(a.kind).key === g.key && (showSold || a.status === 'ativo'))
    return { ...g, list, value: list.reduce((s, a) => s + (pos.get(a.id)?.value ?? 0), 0), cost: list.reduce((s, a) => s + (pos.get(a.id)?.cost ?? 0), 0) }
  })
  const total = groups.reduce((s, g) => s + g.value, 0)
  const debtTotal = debts.filter((d) => d.status === 'ativa').reduce((s, d) => s + debtBalance(d, payments.filter((p) => p.debt_id === d.id)), 0)
  const fresh = detail ? assets.find((a) => a.id === detail.id) ?? null : null
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="card !p-4"><div className="text-xs text-stone-500">Bens</div><Money cents={total} className="font-display text-2xl font-semibold" /></div>
        <div className="card !p-4"><div className="text-xs text-stone-500">Dívidas</div><Money cents={debtTotal} className="font-display text-2xl font-semibold text-red-600" /></div>
        <div className="card !p-4"><div className="text-xs text-stone-500">Patrimônio líquido</div><Money cents={total - debtTotal} className={`font-display text-2xl font-semibold ${tone(total - debtTotal)}`} /></div>
      </div>
      {total > 0 && (
        <div className="card">
          <div className="flex h-4 overflow-hidden rounded-full">{groups.filter((g) => g.value > 0).map((g) => <div key={g.key} className={`${g.color} transition-[width] duration-700 ease-out`} style={{ width: shown ? `${(g.value / total) * 100}%` : '0%' }} title={g.label} />)}</div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">{groups.filter((g) => g.value > 0).map((g) => <span key={g.key} className="flex items-center gap-1.5"><span className={`size-2.5 rounded-full ${g.color}`} />{g.label} {Math.round((g.value / total) * 100)}%</span>)}</div>
        </div>
      )}
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" onClick={() => setForm('novo')}><Plus className="size-4" /> Novo bem</button>
          <button className="btn-outline" onClick={() => setIrpf(true)}><FileText className="size-4" /> Importar da declaração do IR (PDF)</button>
          <label className="ml-auto flex items-center gap-1.5 text-sm text-stone-500"><input type="checkbox" checked={showSold} onChange={(e) => setShowSold(e.target.checked)} /> Mostrar vendidos</label>
        </div>
      )}
      {assets.length === 0 ? <EmptyState icon={Building2} title="Nenhum bem cadastrado">Cadastre imóveis, investimentos, empresas, veículos e bens rurais, ou traga tudo de uma vez da sua declaração do IR.</EmptyState> : groups.filter((g) => g.list.length).map((g) => (
        <section key={g.key}>
          <div className="mb-2 flex items-baseline justify-between"><h3 className="flex items-center gap-2 font-medium"><span className={`size-2.5 rounded-full ${g.color}`} />{g.label}</h3><span className="text-sm tabular-nums text-stone-500">{money(g.value)}</span></div>
          <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
            {g.list.map((a) => {
              const p = pos.get(a.id)!
              return (
                <li key={a.id}>
                  <button className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-stone-50 dark:hover:bg-stone-800/50" onClick={() => setDetail(a)}>
                    <span className="min-w-0 flex-1"><span className="font-medium">{a.name}</span>{a.status === 'vendido' && <span className="badge ml-1 bg-stone-200 dark:bg-stone-700">vendido</span>}<br /><span className="text-xs text-stone-500">{ASSET_KIND_LABEL[a.kind]}{a.ticker ? ` · ${a.ticker}` : ''}{QTY_KINDS.has(a.kind) && p.qty ? ` · ${p.qty.toLocaleString('pt-BR')} un.` : ''}</span></span>
                    <span className="text-right"><span className="tabular-nums">{money(a.status === 'ativo' ? p.value : p.realized)}</span><br /><span className={`text-xs tabular-nums ${tone(p.result)}`}>{p.result ? `${p.result > 0 ? '+' : ''}${money(p.result)}` : `custo ${money(p.cost)}`}</span></span>
                    <ChevronRight className="size-4 text-stone-400" />
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      {form && <AssetForm initial={form === 'novo' ? null : form} onClose={() => setForm(null)} />}
      {fresh && <AssetDetail asset={fresh} onClose={() => setDetail(null)} onEdit={() => { setForm(fresh); setDetail(null) }} />}
      {irpf && <IrpfImport onClose={() => setIrpf(false)} />}
    </div>
  )
}

// ------------------------------------------------------------------ projetos
function useProjectTx(projectId: string | null) {
  const [rows, setRows] = useState<Tx[] | null>(null)
  useEffect(() => {
    if (!projectId) return
    void supabase.from('finance_transactions').select('*').eq('project_id', projectId).order('occurred_on', { ascending: false }).limit(500).then(({ data }) => setRows((data ?? []) as Tx[]))
  }, [projectId])
  return rows
}
function ProjectDetail({ project, onClose }: { project: Project; onClose: () => void }) {
  const { assets, entries, readOnly, reload } = useFin()
  const tx = useProjectTx(project.id)
  const [f, setF] = useState({ name: project.name, description: project.description ?? '', budget: centsToInput(project.budget_cents), started_on: project.started_on ?? '', status: project.status })
  const own = assets.filter((a) => a.project_id === project.id)
  const pos = own.map((a) => ({ a, p: position(a, entries.filter((e) => e.asset_id === a.id)) }))
  const spent = (tx ?? []).filter((t) => t.kind === 'despesa').reduce((s, t) => s + t.amount_cents, 0)
  const income = (tx ?? []).filter((t) => t.kind === 'receita').reduce((s, t) => s + t.amount_cents, 0)
  const value = pos.reduce((s, x) => s + x.p.value, 0)
  async function save() {
    await supabase.from('fin_projects').update({ name: f.name, description: f.description || null, budget_cents: parseMoney(f.budget), started_on: f.started_on || null, status: f.status }).eq('id', project.id)
    await reload(); onClose()
  }
  async function remove() { if (confirm('Apagar o projeto? Bens e lançamentos continuam, só perdem a ligação.')) { await supabase.from('fin_projects').delete().eq('id', project.id); await reload(); onClose() } }
  return (
    <Modal title={project.name} onClose={onClose} wide>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl bg-stone-50 p-3 dark:bg-stone-800/50"><div className="text-[11px] text-stone-500">Investido / gasto</div><Money cents={spent} className="font-display text-lg font-semibold text-red-600" /></div>
        <div className="rounded-xl bg-stone-50 p-3 dark:bg-stone-800/50"><div className="text-[11px] text-stone-500">Receitas</div><Money cents={income} className="font-display text-lg font-semibold text-emerald-600" /></div>
        <div className="rounded-xl bg-stone-50 p-3 dark:bg-stone-800/50"><div className="text-[11px] text-stone-500">Bens do projeto</div><Money cents={value} className="font-display text-lg font-semibold" /></div>
        <div className="rounded-xl bg-stone-50 p-3 dark:bg-stone-800/50"><div className="text-[11px] text-stone-500">Resultado (receitas + bens − gastos)</div><Money cents={income + value - spent} className={`font-display text-lg font-semibold ${tone(income + value - spent)}`} /></div>
      </div>
      {project.budget_cents ? (
        <div className="mt-3"><div className="mb-1 flex justify-between text-xs"><span>Orçamento</span><span>{Math.round((spent / project.budget_cents) * 100)}% de {money(project.budget_cents)}</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800"><div className={`h-full rounded-full ${spent > project.budget_cents ? 'bg-red-500' : 'bg-brand-500'}`} style={{ width: `${Math.min(100, (spent / project.budget_cents) * 100)}%` }} /></div></div>
      ) : null}
      {own.length > 0 && <><h3 className="mb-1 mt-4 text-sm font-semibold">Bens</h3><ul className="text-sm">{pos.map(({ a, p }) => <li key={a.id} className="flex justify-between py-1"><span>{a.name}</span><span className="tabular-nums">{money(p.value)}</span></li>)}</ul></>}
      <h3 className="mb-1 mt-4 text-sm font-semibold">Lançamentos</h3>
      {tx === null ? <Spinner /> : tx.length === 0 ? <p className="text-sm text-stone-500">Ligue lançamentos ao projeto na conciliação ou no extrato. Lançamentos ligados a um bem do projeto entram aqui sozinhos.</p> : (
        <ul className="max-h-64 divide-y divide-stone-100 overflow-y-auto text-sm dark:divide-stone-800">{tx.map((t) => <li key={t.id} className="flex gap-2 py-1.5"><span className="w-20 tabular-nums text-stone-500">{br(t.occurred_on)}</span><span className="min-w-0 flex-1 truncate">{t.description}</span><span className={`tabular-nums ${t.kind === 'despesa' ? 'text-red-600' : 'text-emerald-600'}`}>{t.kind === 'despesa' ? '−' : '+'}{money(t.amount_cents)}</span></li>)}</ul>
      )}
      {!readOnly && (
        <div className="mt-4 space-y-2 rounded-2xl bg-stone-50 p-3 dark:bg-stone-800/50">
          <div className="grid grid-cols-2 gap-2"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /><input inputMode="decimal" className="input" placeholder="Orçamento R$" value={f.budget} onChange={(e) => setF({ ...f, budget: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-2"><input type="date" className="input" value={f.started_on} onChange={(e) => setF({ ...f, started_on: e.target.value })} /><select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="ativo">Ativo</option><option value="pausado">Pausado</option><option value="concluido">Concluído</option><option value="cancelado">Cancelado</option></select></div>
          <textarea className="input min-h-14" placeholder="Descrição" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          <div className="flex gap-2"><button className="btn-danger" onClick={() => void remove()}><Trash2 className="size-4" /> Apagar</button><button className="btn-primary ml-auto" onClick={() => void save()}>Salvar</button></div>
        </div>
      )}
    </Modal>
  )
}

export function ProjectsTab() {
  const { projects, assets, readOnly, reload } = useFin()
  const [sel, setSel] = useState<Project | null>(null)
  const [name, setName] = useState('')
  const [totals, setTotals] = useState<Map<string, { spent: number; income: number }>>(new Map())
  useEffect(() => {
    const ids = projects.map((p) => p.id)
    if (!ids.length) return
    void supabase.from('finance_transactions').select('project_id, kind, amount_cents').in('project_id', ids).then(({ data }) => {
      const m = new Map<string, { spent: number; income: number }>()
      for (const t of data ?? []) { const c = m.get(t.project_id) ?? { spent: 0, income: 0 }; if (t.kind === 'despesa') c.spent += t.amount_cents; else c.income += t.amount_cents; m.set(t.project_id, c) }
      setTotals(m)
    })
  }, [projects])
  async function add() { if (!name.trim()) return; await supabase.from('fin_projects').insert({ name: name.trim(), started_on: todayISO() }); setName(''); await reload() }
  return (
    <div className="space-y-4">
      <p className="text-sm text-stone-600 dark:text-stone-400">Um projeto junta tudo o que você investe numa ideia (ex.: reforma, sítio, novo negócio). Bens ligados ao projeto e lançamentos ligados a esses bens entram nele sozinhos.</p>
      {!readOnly && <div className="flex gap-2"><input className="input max-w-sm" placeholder="Nome do novo projeto" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void add()} /><button className="btn-primary" onClick={() => void add()}><Plus className="size-4" /> Criar</button></div>}
      {projects.length === 0 ? <EmptyState icon={FolderKanban} title="Nenhum projeto ainda" /> : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {projects.map((p) => {
            const t = totals.get(p.id) ?? { spent: 0, income: 0 }
            return (
              <li key={p.id}><button onClick={() => setSel(p)} className="card w-full !p-4 text-left hover:border-brand-300">
                <div className="flex items-center justify-between"><span className="font-medium">{p.name}</span><span className="badge bg-stone-100 text-xs dark:bg-stone-800">{p.status}</span></div>
                <div className="mt-2 text-sm">Investido <b className="text-red-600">{money(t.spent)}</b> · Receitas <b className="text-emerald-600">{money(t.income)}</b></div>
                <div className="text-xs text-stone-500">{assets.filter((a) => a.project_id === p.id).length} bem(ns){p.budget_cents ? ` · orçamento ${money(p.budget_cents)}` : ''}</div>
              </button></li>
            )
          })}
        </ul>
      )}
      {sel && <ProjectDetail project={sel} onClose={() => setSel(null)} />}
    </div>
  )
}

// ------------------------------------------------------------------ dívidas
/** Saldo devedor estimado: principal menos a amortização paga (ou o total pago, se a divisão não foi informada). */
export function debtBalance(d: Debt, pays: { amount_cents: number; principal_cents: number | null; interest_cents: number | null }[]) {
  const amort = pays.reduce((s, p) => s + (p.principal_cents ?? (p.interest_cents != null ? p.amount_cents - p.interest_cents : p.amount_cents)), 0)
  return d.status === 'quitada' ? 0 : Math.max(0, d.principal_cents - amort)
}
function addMonths(iso: string, n: number) { const d = new Date(`${iso}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10) }

function DebtForm({ initial, onClose }: { initial: Debt | null; onClose: () => void }) {
  const { assets, projects, reload } = useFin()
  const [f, setF] = useState({
    name: initial?.name ?? '', kind: initial?.kind ?? 'emprestimo', creditor: initial?.creditor ?? '', principal: centsToInput(initial?.principal_cents),
    rate: initial?.rate_percent != null ? String(initial.rate_percent).replace('.', ',') : '', rate_period: initial?.rate_period ?? 'mes', amortization: initial?.amortization ?? '',
    installments_total: initial?.installments_total ? String(initial.installments_total) : '', installment: centsToInput(initial?.installment_cents),
    first_due_on: initial?.first_due_on ?? '', asset_id: initial?.asset_id ?? '', project_id: initial?.project_id ?? '', status: initial?.status ?? 'ativa', notes: initial?.notes ?? '',
  })
  const [error, setError] = useState('')
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))
  async function save(e: FormEvent) {
    e.preventDefault(); setError('')
    const row = {
      name: f.name.trim(), kind: f.kind, creditor: f.creditor.trim() || null, principal_cents: parseMoney(f.principal) ?? 0,
      rate_percent: f.rate ? Number(f.rate.replace(',', '.')) : null, rate_period: f.rate_period, amortization: f.amortization || null,
      installments_total: Number(f.installments_total) || null, installment_cents: parseMoney(f.installment), first_due_on: f.first_due_on || null,
      asset_id: f.asset_id || null, project_id: f.project_id || null, status: f.status, notes: f.notes.trim() || null,
    }
    const { error } = initial ? await supabase.from('fin_debts').update(row).eq('id', initial.id) : await supabase.from('fin_debts').insert(row)
    if (error) return setError(errorMessage(error))
    await reload(); onClose()
  }
  async function remove() { if (initial && confirm('Apagar esta dívida e os pagamentos lançados nela?')) { await supabase.from('fin_debts').delete().eq('id', initial.id); await reload(); onClose() } }
  return (
    <Modal title={initial ? 'Editar dívida' : 'Nova dívida ou financiamento'} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="label">Tipo</span><select className="input" value={f.kind} onChange={set('kind')}>{Object.entries(DEBT_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="block"><span className="label">Credor</span><input className="input" value={f.creditor} onChange={set('creditor')} placeholder="Banco, cooperativa…" /></label>
        </div>
        <label className="block"><span className="label">Nome</span><input className="input" required value={f.name} onChange={set('name')} placeholder="Ex.: Financiamento apartamento" /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="label">Saldo devedor / valor financiado (R$)</span><input inputMode="decimal" className="input" value={f.principal} onChange={set('principal')} /></label>
          <label className="block"><span className="label">Valor da parcela (R$)</span><input inputMode="decimal" className="input" value={f.installment} onChange={set('installment')} /></label>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <label className="block"><span className="label">Juros %</span><input inputMode="decimal" className="input" value={f.rate} onChange={set('rate')} /></label>
          <label className="block"><span className="label">ao</span><select className="input" value={f.rate_period} onChange={set('rate_period')}><option value="mes">mês</option><option value="ano">ano</option></select></label>
          <label className="block"><span className="label">Sistema</span><select className="input" value={f.amortization} onChange={set('amortization')}><option value="">—</option><option value="price">Price</option><option value="sac">SAC</option><option value="outro">Outro</option></select></label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="label">Nº de parcelas</span><input inputMode="numeric" className="input" value={f.installments_total} onChange={set('installments_total')} /></label>
          <label className="block"><span className="label">1º vencimento</span><input type="date" className="input" value={f.first_due_on} onChange={set('first_due_on')} /></label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="label">Bem financiado / garantia</span><select className="input" value={f.asset_id} onChange={set('asset_id')}><option value="">—</option>{assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
          <label className="block"><span className="label">Projeto</span><select className="input" value={f.project_id} onChange={set('project_id')}><option value="">—</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        </div>
        {initial && <label className="block"><span className="label">Situação</span><select className="input" value={f.status} onChange={set('status')}><option value="ativa">Ativa</option><option value="quitada">Quitada</option><option value="renegociada">Renegociada</option></select></label>}
        {error && <Alert>{error}</Alert>}
        <div className="flex gap-2">{initial && <button type="button" className="btn-danger" onClick={() => void remove()}><Trash2 className="size-4" /> Apagar</button>}<button className="btn-primary ml-auto">Salvar</button></div>
      </form>
    </Modal>
  )
}

function DebtCard({ d, onEdit }: { d: Debt; onEdit: () => void }) {
  const { payments, readOnly, reload } = useFin()
  const shown = useShown(80)
  const pays = payments.filter((p) => p.debt_id === d.id)
  const balance = debtBalance(d, pays)
  const paidTotal = pays.reduce((s, p) => s + p.amount_cents, 0)
  const interest = pays.reduce((s, p) => s + (p.interest_cents ?? 0), 0)
  const next = d.first_due_on && d.installments_total && pays.length < d.installments_total ? addMonths(d.first_due_on, pays.length) : null
  const [pf, setPf] = useState<{ paid_on: string; amount: string; interest: string } | null>(null)
  async function pay() {
    if (!pf) return
    const amount = parseMoney(pf.amount); if (!amount) return
    const interestC = parseMoney(pf.interest)
    await supabase.from('fin_debt_payments').insert({ debt_id: d.id, paid_on: pf.paid_on, amount_cents: amount, interest_cents: interestC, principal_cents: interestC != null ? Math.max(0, amount - interestC) : null, installment_no: pays.length + 1 })
    setPf(null); await reload()
  }
  return (
    <li className="card !p-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1"><div className="font-medium">{d.name}</div><div className="text-xs text-stone-500">{DEBT_KINDS[d.kind]}{d.creditor ? ` · ${d.creditor}` : ''}{d.rate_percent != null ? ` · ${String(d.rate_percent).replace('.', ',')}% a.${d.rate_period === 'mes' ? 'm.' : 'a.'}` : ''}{d.amortization ? ` · ${d.amortization.toUpperCase()}` : ''}</div></div>
        <div className="text-right"><div className="text-[11px] text-stone-500">Saldo devedor</div><Money cents={balance} className="font-display text-lg font-semibold text-red-600" /></div>
        {!readOnly && <button className="btn-ghost !p-1.5" onClick={onEdit} aria-label="Editar"><Pencil className="size-4" /></button>}
      </div>
      {d.installments_total ? (
        <div className="mt-3"><div className="mb-1 flex justify-between text-xs"><span>{pays.length} de {d.installments_total} parcelas pagas</span>{next && <span>próxima {br(next)}{d.installment_cents ? ` · ${money(d.installment_cents)}` : ''}</span>}</div>
          <div className="h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800"><div className="h-full rounded-full bg-brand-500 transition-[width] duration-700" style={{ width: shown ? `${Math.min(100, (pays.length / d.installments_total) * 100)}%` : '0%' }} /></div></div>
      ) : null}
      <div className="mt-2 text-xs text-stone-500">Pago até agora {money(paidTotal)}{interest ? ` · dos quais juros ${money(interest)}` : ''}</div>
      {!readOnly && d.status === 'ativa' && (pf ? (
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <input type="date" className="input !py-1.5" value={pf.paid_on} onChange={(e) => setPf({ ...pf, paid_on: e.target.value })} />
          <input inputMode="decimal" className="input !py-1.5" placeholder="Valor pago" value={pf.amount} onChange={(e) => setPf({ ...pf, amount: e.target.value })} />
          <input inputMode="decimal" className="input !py-1.5" placeholder="Juros (opcional)" value={pf.interest} onChange={(e) => setPf({ ...pf, interest: e.target.value })} />
          <div className="flex gap-1"><button className="btn-primary flex-1 !py-1.5" onClick={() => void pay()}>Lançar</button><button className="btn-ghost !px-2" onClick={() => setPf(null)}>✕</button></div>
        </div>
      ) : <button className="mt-2 text-xs text-brand-700 underline dark:text-brand-300" onClick={() => setPf({ paid_on: todayISO(), amount: centsToInput(d.installment_cents), interest: '' })}>+ Lançar pagamento</button>)}
    </li>
  )
}

export function DebtsTab() {
  const { debts, payments, readOnly } = useFin()
  const [form, setForm] = useState<Debt | 'nova' | null>(null)
  const active = debts.filter((d) => d.status === 'ativa')
  const total = active.reduce((s, d) => s + debtBalance(d, payments.filter((p) => p.debt_id === d.id)), 0)
  const monthly = active.reduce((s, d) => s + (d.installment_cents ?? 0), 0)
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="card !p-4"><div className="text-xs text-stone-500">Total devido</div><Money cents={total} className="font-display text-2xl font-semibold text-red-600" /></div>
        <div className="card !p-4"><div className="text-xs text-stone-500">Parcelas por mês</div><Money cents={monthly} className="font-display text-2xl font-semibold" /></div>
      </div>
      {!readOnly && <button className="btn-primary" onClick={() => setForm('nova')}><Plus className="size-4" /> Nova dívida ou financiamento</button>}
      {debts.length === 0 ? <EmptyState icon={Landmark} title="Nenhuma dívida cadastrada">Cadastre financiamentos, empréstimos e crédito rural para acompanhar saldo, parcelas e juros. Pagamentos podem ser ligados direto na conciliação do extrato.</EmptyState> : (
        <ul className="space-y-3">{debts.map((d) => <DebtCard key={d.id} d={d} onEdit={() => setForm(d)} />)}</ul>
      )}
      {form && <DebtForm initial={form === 'nova' ? null : form} onClose={() => setForm(null)} />}
    </div>
  )
}
