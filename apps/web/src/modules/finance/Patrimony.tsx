import { Building2, ChevronDown, FileText, FolderKanban, Landmark, Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Alert, EmptyState, Spinner } from '../../components/ui'
import { errorMessage, supabase } from '../../lib/supabase'
import { money, todayISO } from '../config'
import { useCountUp, useShown } from '../wellness/charts'
import { Modal, useFin } from './data'
import {
  ACCOUNT_KINDS, ASSET_GROUPS, ASSET_KIND_LABEL, br, centsToInput, DEBT_KINDS, ENTRY_KINDS, groupOf, parseMoney, position, QTY_KINDS,
  type Asset, type AssetEntry, type Debt, type Project, type Tx,
} from './lib'

const Money = ({ cents, className = '' }: { cents: number; className?: string }) => <span className={`tabular-nums ${className}`}>{money(useCountUp(cents))}</span>
const tone = (c: number) => (c > 0 ? 'text-emerald-600' : c < 0 ? 'text-red-600' : 'text-stone-500')

// ------------------------------------------------------------------ formulário de bem
function AssetForm({ initial, defaultKind, onClose }: { initial: Asset | null; defaultKind?: string; onClose: () => void }) {
  const { projects, reload } = useFin()
  const [f, setF] = useState({
    name: initial?.name ?? '', kind: initial?.kind ?? defaultKind ?? 'imovel_urbano', subtype: initial?.subtype ?? '', ticker: initial?.ticker ?? '', project_id: initial?.project_id ?? '',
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
/** Itens da declaração que viram conta bancária (conta corrente, poupança, CDB/renda fixa ligada ao banco). */
const isAccountKind = (k: string) => k === 'conta_saldo' || k === 'renda_fixa'
const accountKindFor = (a: { kind: string; name: string; description: string | null }) =>
  a.kind === 'renda_fixa' ? 'investimento' : /poupan/i.test(`${a.name} ${a.description ?? ''}`) ? 'poupanca' : 'corrente'
const bankFrom = (t: string) => t.split(/\s[-–]\s/)[0].trim().slice(0, 60) || null

function IrpfImport({ onClose }: { onClose: () => void }) {
  const { owner, reload } = useFin()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [data, setData] = useState<{ calendar_year: string | null; assets: IrpfAsset[]; debts: IrpfDebt[] } | null>(null)
  const [pick, setPick] = useState<Set<string>>(new Set())
  const [openingYear, setOpeningYear] = useState<number | null>(null)
  async function read(file: File) {
    setError(''); setBusy('Lendo a declaração com a IA… (pode levar 1 a 2 minutos)')
    try {
      const path = `${owner}/irpf/${crypto.randomUUID()}.pdf`
      const up = await supabase.storage.from('finance-files').upload(path, file, { contentType: 'application/pdf' })
      if (up.error) throw new Error(up.error.message)
      const { data: d, error } = await supabase.functions.invoke('finance-doc-parse', { body: { path, kind: 'irpf' } })
      if (error) { let m = 'Não consegui ler a declaração.'; try { m = (await (error as { context?: Response }).context?.json())?.error ?? m } catch { /* */ } throw new Error(m) }
      setData(d)
      setOpeningYear(Number(d.calendar_year) || new Date().getFullYear() - 1)
      setPick(new Set([...d.assets.map((_: unknown, i: number) => `a${i}`), ...d.debts.map((_: unknown, i: number) => `d${i}`)]))
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy('') }
  }
  const year = data?.calendar_year && /^\d{4}$/.test(data.calendar_year) ? Number(data.calendar_year) : new Date().getFullYear() - 1
  async function save() {
    if (!data) return
    setBusy('Salvando…'); setError('')
    const oy = openingYear ?? year
    for (const [i, a] of data.assets.entries()) {
      if (!pick.has(`a${i}`)) continue
      const irpf = { irpf_year: year, irpf_value_prev_cents: a.value_prev_cents, irpf_value_cents: a.value_cents, irpf_code: [a.group_code, a.item_code].filter(Boolean).join('-') || null }
      if (isAccountKind(a.kind)) {
        const opening = oy === year ? a.value_cents : a.value_prev_cents
        const { error } = await supabase.from('fin_accounts').insert({
          name: a.name.slice(0, 80), kind: accountKindFor(a), bank: bankFrom(a.name), account_ref: a.identifier?.slice(0, 40) ?? null,
          opening_balance_cents: opening, opening_on: `${oy}-12-31`, archived: a.value_cents === 0 && opening === 0, notes: a.description, ...irpf,
        })
        if (error) { setBusy(''); return setError(errorMessage(error)) }
        continue
      }
      const { data: row, error } = await supabase.from('fin_assets').insert({
        name: a.name.slice(0, 160), kind: a.kind, notes: a.description, details: a.identifier ? { identificador: a.identifier } : {},
        status: a.value_cents > 0 ? 'ativo' : 'vendido', ...irpf,
      }).select('id').single()
      if (error) { setBusy(''); return setError(errorMessage(error)) }
      const cost = a.value_cents || a.value_prev_cents
      if (cost > 0) await supabase.from('fin_asset_entries').insert({ asset_id: row.id, kind: 'compra', entry_on: `${year}-12-31`, amount_cents: cost, notes: `Saldo da declaração ${year + 1} (custo pelo IR)` })
    }
    for (const [i, d] of data.debts.entries()) {
      if (!pick.has(`d${i}`) || (d.value_cents <= 0 && d.value_prev_cents <= 0)) continue
      await supabase.from('fin_debts').insert({
        name: d.name.slice(0, 120), kind: d.kind, creditor: d.creditor, principal_cents: d.value_cents, started_on: `${year}-12-31`,
        status: d.value_cents > 0 ? 'ativa' : 'quitada', irpf_year: year, irpf_value_prev_cents: d.value_prev_cents, irpf_value_cents: d.value_cents,
        notes: `Saldo devedor em 31/12/${year} pela declaração. ${d.description ?? ''}`.trim(),
      })
    }
    await reload(); setBusy(''); onClose()
  }
  const toggle = (k: string) => setPick((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const sections = data ? [
    { title: 'Contas e aplicações → vão para Contas bancárias', items: data.assets.map((a, i) => ({ a, i })).filter(({ a }) => isAccountKind(a.kind)) },
    { title: 'Ações', items: data.assets.map((a, i) => ({ a, i })).filter(({ a }) => a.kind === 'acoes') },
    { title: 'Demais bens', items: data.assets.map((a, i) => ({ a, i })).filter(({ a }) => !isAccountKind(a.kind) && a.kind !== 'acoes') },
  ] : []
  return (
    <Modal title="Importar da declaração do IR" onClose={onClose} wide>
      <input ref={input} type="file" accept=".pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = '' }} />
      {!data ? (
        <div className="space-y-3">
          <button className="flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-stone-300 p-6 text-center hover:border-brand-400 dark:border-stone-700" disabled={!!busy} onClick={() => input.current?.click()}>
            {busy ? <Spinner className="size-6" /> : <FileText className="size-7 text-brand-600" />}
            <span className="font-medium">{busy || 'Escolher o PDF da declaração'}</span>
            <span className="text-xs text-stone-500">O PDF completo que o programa do IR gera</span>
          </button>
          <p className="text-xs text-stone-500">A IA lê <b>Bens e Direitos</b> e <b>Dívidas e Ônus</b>. Contas e aplicações viram contas bancárias; o resto vira bem do patrimônio. Você confere antes de salvar e o arquivo é apagado logo depois.</p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl bg-stone-50 p-3 text-sm dark:bg-stone-800/50">
            <p>Declaração do ano-calendário <b>{year}</b>: traz os valores de <b>31/12/{year - 1}</b> e <b>31/12/{year}</b>.</p>
            <div className="mt-2 flex flex-wrap items-center gap-3"><span>Saldo inicial das contas em:</span>
              {[year - 1, year].map((y) => <label key={y} className="flex items-center gap-1.5"><input type="radio" checked={openingYear === y} onChange={() => setOpeningYear(y)} /> 31/12/{y}</label>)}</div>
            <p className="mt-1 text-xs text-stone-500">Os lançamentos do extrato depois dessa data atualizam o saldo de hoje.</p>
          </div>
          {sections.filter((s) => s.items.length).map((s) => (
            <div key={s.title}>
              <h3 className="mb-1 text-sm font-semibold">{s.title} ({s.items.length})</h3>
              <div className="overflow-x-auto rounded-xl border border-stone-200 dark:border-stone-800">
                <table className="w-full min-w-[520px] text-sm">
                  <thead><tr className="text-left text-xs text-stone-500"><th className="w-8 px-2 py-1.5" /><th className="px-2 py-1.5">Item</th><th className="px-2 py-1.5 text-right">31/12/{year - 1}</th><th className="px-2 py-1.5 text-right">31/12/{year}</th></tr></thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                    {s.items.map(({ a, i }) => (
                      <tr key={i}>
                        <td className="px-2 py-1.5"><input type="checkbox" checked={pick.has(`a${i}`)} onChange={() => toggle(`a${i}`)} /></td>
                        <td className="px-2 py-1.5"><b>{a.name}</b> <span className="text-xs text-stone-500">· {isAccountKind(a.kind) ? (a.kind === 'renda_fixa' ? 'conta investimento' : 'conta') : ASSET_KIND_LABEL[a.kind]}</span></td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-stone-500">{money(a.value_prev_cents)}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{money(a.value_cents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
          {data.debts.length > 0 && (
            <div>
              <h3 className="mb-1 text-sm font-semibold">Dívidas ({data.debts.length})</h3>
              <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 text-sm dark:divide-stone-800 dark:border-stone-800">
                {data.debts.map((d, i) => (
                  <li key={i} className="flex items-center gap-2 px-3 py-2"><input type="checkbox" checked={pick.has(`d${i}`)} onChange={() => toggle(`d${i}`)} /><span className="flex-1">{d.name} <span className="text-xs text-stone-500">· {DEBT_KINDS[d.kind]}</span></span><span className="tabular-nums text-stone-500">{money(d.value_prev_cents)}</span><span className="w-28 text-right tabular-nums">{money(d.value_cents)}</span></li>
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

// ------------------------------------------------------------------ mover contas importadas como bens para "Contas"
function MoveAccountsBanner() {
  const { assets, reload } = useFin()
  const list = assets.filter((a) => a.irpf_code && isAccountKind(a.kind))
  const year = Math.max(0, ...list.map((a) => a.irpf_year ?? 0)) || new Date().getFullYear() - 1
  const [oy, setOy] = useState(year)
  const [busy, setBusy] = useState(false)
  if (!list.length) return null
  async function move() {
    setBusy(true)
    for (const a of list) {
      const y = a.irpf_year ?? year
      const opening = oy === y ? (a.irpf_value_cents ?? 0) : (a.irpf_value_prev_cents ?? 0)
      const { error } = await supabase.from('fin_accounts').insert({
        name: a.name.slice(0, 80), kind: accountKindFor({ kind: a.kind, name: a.name, description: a.notes }), bank: bankFrom(a.name),
        account_ref: a.details?.identificador?.slice(0, 40) ?? null, opening_balance_cents: opening, opening_on: `${oy}-12-31`,
        archived: (a.irpf_value_cents ?? 0) === 0 && opening === 0, notes: a.notes,
        irpf_year: y, irpf_value_prev_cents: a.irpf_value_prev_cents, irpf_value_cents: a.irpf_value_cents, irpf_code: a.irpf_code,
      })
      if (!error) await supabase.from('fin_assets').delete().eq('id', a.id)
    }
    await reload(); setBusy(false)
  }
  return (
    <div className="rounded-2xl border border-sky-200 bg-sky-50 p-3 text-sm dark:border-sky-900 dark:bg-sky-950/30">
      <p><b>{list.length}</b> conta(s) e aplicação(ões) da declaração estão como bens. Mover para <b>Contas bancárias</b> (o extrato passa a atualizar o saldo)?</p>
      <div className="mt-2 flex flex-wrap items-center gap-3"><span>Saldo inicial em:</span>
        {[year - 1, year].map((y) => <label key={y} className="flex items-center gap-1.5"><input type="radio" checked={oy === y} onChange={() => setOy(y)} /> 31/12/{y}</label>)}
        <button className="btn-primary ml-auto !py-1.5" disabled={busy} onClick={() => void move()}>{busy ? <Spinner /> : null} Mover para Contas</button></div>
    </div>
  )
}

// ------------------------------------------------------------------ aporte / venda rápidos
function QuickEntry({ asset, kind, onClose }: { asset: Asset; kind: 'compra' | 'venda'; onClose: () => void }) {
  const { entries, reload } = useFin()
  const p = position(asset, entries.filter((e) => e.asset_id === asset.id))
  const qtyKind = QTY_KINDS.has(asset.kind)
  const [f, setF] = useState({ entry_on: todayISO(), amount: '', quantity: '', fees: '', all: true })
  const [error, setError] = useState('')
  async function save(e: FormEvent) {
    e.preventDefault(); setError('')
    const amount = parseMoney(f.amount)
    if (amount == null) return setError('Informe o valor.')
    const q = Number(f.quantity.replace(',', '.')) || null
    const { error } = await supabase.from('fin_asset_entries').insert({ asset_id: asset.id, kind, entry_on: f.entry_on, amount_cents: amount, quantity: q, fees_cents: parseMoney(f.fees) ?? 0 })
    if (error) return setError(errorMessage(error))
    const soldAll = kind === 'venda' && (qtyKind ? (q ?? 0) >= p.qty : f.all)
    if (soldAll) await supabase.from('fin_assets').update({ status: 'vendido' }).eq('id', asset.id)
    else if (kind === 'compra' && asset.current_value_cents != null) await supabase.from('fin_assets').update({ current_value_cents: asset.current_value_cents + amount, valued_on: todayISO() }).eq('id', asset.id)
    await reload(); onClose()
  }
  const net = (parseMoney(f.amount) ?? 0) - (parseMoney(f.fees) ?? 0)
  const q = Number(f.quantity.replace(',', '.')) || 0
  const preview = kind === 'venda' && f.amount ? (qtyKind && q && p.qty ? net - (p.cost / p.qty) * Math.min(q, p.qty) : f.all || net >= p.cost ? net - p.cost : 0) : null
  return (
    <Modal title={`${kind === 'compra' ? 'Aporte / compra' : 'Venda'} · ${asset.name}`} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="label">Data</span><input type="date" className="input" value={f.entry_on} onChange={(e) => setF({ ...f, entry_on: e.target.value })} /></label>
          <label className="block"><span className="label">{kind === 'compra' ? 'Valor investido (R$)' : 'Valor recebido (R$)'}</span><input inputMode="decimal" autoFocus className="input" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {qtyKind && <label className="block"><span className="label">Quantidade{kind === 'venda' ? ` (tem ${p.qty.toLocaleString('pt-BR')})` : ''}</span><input inputMode="decimal" className="input" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} /></label>}
          <label className="block"><span className="label">Taxas (R$)</span><input inputMode="decimal" className="input" value={f.fees} onChange={(e) => setF({ ...f, fees: e.target.value })} placeholder="opcional" /></label>
        </div>
        {kind === 'venda' && !qtyKind && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.all} onChange={(e) => setF({ ...f, all: e.target.checked })} /> Vendi o bem inteiro</label>}
        {preview != null && <p className={`rounded-xl px-3 py-2 text-sm ${preview >= 0 ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-300'}`}>{preview >= 0 ? 'Lucro' : 'Prejuízo'} estimado: <b>{money(Math.abs(preview))}</b> (custo {qtyKind && p.avgPrice != null ? `médio ${money(p.avgPrice)}/un.` : money(p.cost)})</p>}
        {error && <Alert>{error}</Alert>}
        <button className="btn-primary w-full">Salvar</button>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ aba Patrimônio (tabela por ano)
export function AssetsTab() {
  const { assets, entries, accounts, balances, debts, payments, readOnly } = useFin()
  const shown = useShown(80)
  const [form, setForm] = useState<Asset | 'novo' | null>(null)
  const [newKind, setNewKind] = useState<string | undefined>(undefined)
  // Seções recolhidas por padrão (só o resumo); a escolha fica guardada neste aparelho.
  const [open, setOpen] = useState<Set<string>>(() => { try { return new Set(JSON.parse(localStorage.getItem('patrimonio-abertas') ?? '[]')) } catch { return new Set() } })
  const toggleSec = (k: string | 'todas' | 'nenhuma', all?: string[]) => setOpen((o) => {
    const n = k === 'todas' ? new Set(all) : k === 'nenhuma' ? new Set<string>() : new Set(o)
    if (k !== 'todas' && k !== 'nenhuma') { if (n.has(k)) n.delete(k); else n.add(k) }
    try { localStorage.setItem('patrimonio-abertas', JSON.stringify([...n])) } catch { /* */ }
    return n
  })
  const [detail, setDetail] = useState<Asset | null>(null)
  const [quick, setQuick] = useState<{ asset: Asset; kind: 'compra' | 'venda' } | null>(null)
  const [irpf, setIrpf] = useState(false)
  const [showSold, setShowSold] = useState(false)
  const pos = useMemo(() => new Map(assets.map((a) => [a.id, position(a, entries.filter((e) => e.asset_id === a.id))])), [assets, entries])
  const Y = Math.max(0, ...assets.map((a) => a.irpf_year ?? 0), ...accounts.map((a) => a.irpf_year ?? 0), ...debts.map((d) => d.irpf_year ?? 0))
  const hasYears = Y > 0
  /** Valor de um item em 31/12/Y-1 e 31/12/Y, pelos dados da declaração. */
  const yearCols = (it: { irpf_year: number | null; irpf_value_prev_cents: number | null; irpf_value_cents: number | null }): [number | null, number | null] =>
    it.irpf_year === Y ? [it.irpf_value_prev_cents, it.irpf_value_cents] : it.irpf_year === Y - 1 ? [it.irpf_value_cents, null] : [null, null]

  type Row = { id: string; name: string; sub: string; prev: number | null; year: number | null; now: number; sign: 1 | -1; asset?: Asset; sold?: boolean; result?: number }
  const sections: { key: string; label: string; color: string; rows: Row[] }[] = []
  const accRows = accounts.filter((a) => !a.archived || a.irpf_value_cents || a.irpf_value_prev_cents).map((a): Row => {
    const [prev, year] = yearCols(a)
    return { id: a.id, name: a.name, sub: `${ACCOUNT_KINDS[a.kind]}${a.archived ? ' · encerrada' : ''}`, prev, year, now: a.archived ? 0 : balances.get(a.id) ?? a.opening_balance_cents, sign: 1 }
  })
  if (accRows.length) sections.push({ key: 'contas', label: 'Contas e aplicações', color: 'bg-sky-500', rows: accRows })
  for (const g of ASSET_GROUPS) {
    const rows = assets.filter((a) => groupOf(a.kind).key === g.key && (showSold || a.status === 'ativo' || a.irpf_value_cents || a.irpf_value_prev_cents)).map((a): Row => {
      const p = pos.get(a.id)!
      const [prev, year] = yearCols(a)
      return { id: a.id, name: a.name, sub: `${ASSET_KIND_LABEL[a.kind]}${a.ticker ? ` · ${a.ticker}` : ''}${QTY_KINDS.has(a.kind) && p.qty ? ` · ${p.qty.toLocaleString('pt-BR')} un.` : ''}`, prev, year, now: p.value, sign: 1, asset: a, sold: a.status === 'vendido', result: p.result }
    })
    if (rows.length) sections.push({ key: g.key, label: g.label, color: g.color, rows })
  }
  const debtRows = debts.filter((d) => d.status === 'ativa' || d.irpf_value_cents || d.irpf_value_prev_cents).map((d): Row => {
    const [prev, year] = yearCols(d)
    return { id: d.id, name: d.name, sub: DEBT_KINDS[d.kind], prev, year, now: debtBalance(d, payments.filter((p) => p.debt_id === d.id)), sign: -1 }
  })
  if (debtRows.length) sections.push({ key: 'dividas', label: 'Dívidas', color: 'bg-red-500', rows: debtRows })
  const sum = (rows: Row[], k: 'prev' | 'year' | 'now') => rows.reduce((s, r) => s + (r[k] ?? 0), 0)
  const net = (k: 'prev' | 'year' | 'now') => sections.reduce((s, sec) => s + (sec.key === 'dividas' ? -1 : 1) * sum(sec.rows, k), 0)
  const positive = sections.filter((s) => s.key !== 'dividas').map((s) => ({ ...s, v: sum(s.rows, 'now') })).filter((s) => s.v > 0)
  const totalPos = positive.reduce((s, x) => s + x.v, 0)
  const fresh = detail ? assets.find((a) => a.id === detail.id) ?? null : null
  const cell = (v: number | null, cls = '') => <td className={`px-3 py-2 text-right tabular-nums ${cls}`}>{v == null ? <span className="text-stone-300 dark:text-stone-600">—</span> : money(v)}</td>
  const variation = (a: number, b: number | null) => (b ? Math.round(((a - b) / Math.abs(b)) * 100) : null)
  const nowNet = net('now'), yNet = net('year')
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        {hasYears && <div className="card !p-4"><div className="text-xs text-stone-500">Patrimônio líquido 31/12/{Y - 1}</div><Money cents={net('prev')} className="font-display text-2xl font-semibold text-stone-500" /></div>}
        {hasYears && <div className="card !p-4"><div className="text-xs text-stone-500">Patrimônio líquido 31/12/{Y}</div><Money cents={yNet} className="font-display text-2xl font-semibold" /></div>}
        <div className="card !p-4"><div className="text-xs text-stone-500">Patrimônio líquido hoje</div><Money cents={nowNet} className={`font-display text-2xl font-semibold ${tone(nowNet)}`} />{hasYears && variation(nowNet, yNet) != null && <div className={`text-xs ${tone(nowNet - yNet)}`}>{nowNet >= yNet ? '▲' : '▼'} {Math.abs(variation(nowNet, yNet)!)}% desde 31/12/{Y}</div>}</div>
      </div>
      {totalPos > 0 && (
        <div className="card">
          <div className="flex h-4 overflow-hidden rounded-full">{positive.map((g) => <div key={g.key} className={`${g.color} transition-[width] duration-700 ease-out`} style={{ width: shown ? `${(g.v / totalPos) * 100}%` : '0%' }} title={g.label} />)}</div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">{positive.map((g) => <span key={g.key} className="flex items-center gap-1.5"><span className={`size-2.5 rounded-full ${g.color}`} />{g.label} {Math.round((g.v / totalPos) * 100)}%</span>)}</div>
        </div>
      )}
      {!readOnly && <MoveAccountsBanner />}
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" onClick={() => { setNewKind(undefined); setForm('novo') }}><Plus className="size-4" /> Novo bem</button>
          <button className="btn-outline" onClick={() => setIrpf(true)}><FileText className="size-4" /> Importar da declaração do IR (PDF)</button>
          <span className="ml-auto flex items-center gap-3 text-sm text-stone-500">
            <button className="underline" onClick={() => toggleSec(open.size ? 'nenhuma' : 'todas', sections.map((x) => x.key))}>{open.size ? 'Recolher tudo' : 'Expandir tudo'}</button>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={showSold} onChange={(e) => setShowSold(e.target.checked)} /> Mostrar vendidos</label>
          </span>
        </div>
      )}
      {!sections.length ? <EmptyState icon={Building2} title="Nenhum bem cadastrado">Cadastre imóveis, investimentos, empresas, veículos e bens rurais, ou traga tudo de uma vez da sua declaração do IR.</EmptyState> : (
        <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
          <table className="w-full min-w-[680px] text-sm">
            <thead className="sticky top-0 bg-stone-50 text-xs text-stone-500 dark:bg-stone-800/60">
              <tr><th className="px-3 py-2 text-left font-medium">Bem / conta</th>{hasYears && <><th className="px-3 py-2 text-right font-medium">31/12/{Y - 1}</th><th className="px-3 py-2 text-right font-medium">31/12/{Y}</th></>}<th className="px-3 py-2 text-right font-semibold text-stone-800 dark:text-stone-100">Hoje ({new Date().getFullYear()})</th>{!readOnly && <th className="w-36" />}</tr>
            </thead>
            {sections.map((sec) => (
              <tbody key={sec.key} className="divide-y divide-stone-100 dark:divide-stone-800">
                <tr className="cursor-pointer bg-stone-50/70 hover:bg-stone-100 dark:bg-stone-800/30 dark:hover:bg-stone-800/60" onClick={() => toggleSec(sec.key)}>
                  <td className="px-3 py-2.5 font-medium"><span className="flex items-center gap-2"><ChevronDown className={`size-4 text-stone-400 transition-transform ${open.has(sec.key) ? '' : '-rotate-90'}`} /><span className={`size-2.5 rounded-full ${sec.color}`} />{sec.label}<span className="text-xs font-normal text-stone-500">({sec.rows.length})</span></span></td>
                  {hasYears && <>{cell(sum(sec.rows, 'prev'), 'font-medium text-stone-500')}{cell(sum(sec.rows, 'year'), 'font-medium')}</>}
                  {cell(sum(sec.rows, 'now'), `font-semibold ${sec.key === 'dividas' ? 'text-red-600' : ''}`)}
                  {!readOnly && <td className="px-2 py-2 text-right">{ASSET_GROUPS.some((g) => g.key === sec.key) && <button className="rounded-lg border border-stone-200 px-2 py-1 text-xs hover:bg-white dark:border-stone-700 dark:hover:bg-stone-900" onClick={(e) => { e.stopPropagation(); setNewKind(ASSET_GROUPS.find((g) => g.key === sec.key)!.kinds[0][0]); setForm('novo') }}>+ Novo bem</button>}</td>}
                </tr>
                {open.has(sec.key) && sec.rows.map((r) => (
                  <tr key={r.id} className={r.sold ? 'opacity-60' : ''}>
                    <td className="px-3 py-2">{r.asset ? <button className="text-left hover:underline" onClick={() => setDetail(r.asset!)}>{r.name}</button> : r.name}{r.sold && <span className="badge ml-1 bg-stone-200 dark:bg-stone-700">vendido</span>}<div className="text-xs text-stone-500">{r.sub}{r.result ? <span className={tone(r.result)}> · {r.result > 0 ? '+' : ''}{money(r.result)}</span> : null}</div></td>
                    {hasYears && <>{cell(r.prev, 'text-stone-500')}{cell(r.year)}</>}
                    {cell(r.now, `font-medium ${sec.key === 'dividas' ? 'text-red-600' : ''}`)}
                    {!readOnly && <td className="px-2 py-2 text-right">{r.asset && !r.sold && <span className="inline-flex gap-1"><button className="rounded-lg border border-stone-200 px-2 py-1 text-xs hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800" onClick={() => setQuick({ asset: r.asset!, kind: 'compra' })}>+ Aporte</button><button className="rounded-lg border border-stone-200 px-2 py-1 text-xs hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800" onClick={() => setQuick({ asset: r.asset!, kind: 'venda' })}>Vender</button></span>}</td>}
                  </tr>
                ))}
              </tbody>
            ))}
            <tfoot className="border-t-2 border-stone-300 font-semibold dark:border-stone-600">
              <tr><td className="px-3 py-2.5">Patrimônio líquido</td>{hasYears && <>{cell(net('prev'), 'text-stone-500')}{cell(yNet)}</>}{cell(nowNet, tone(nowNet))}{!readOnly && <td />}</tr>
            </tfoot>
          </table>
        </div>
      )}
      <p className="text-xs text-stone-500">{hasYears ? `As colunas de 31/12 vêm da declaração do IR. ` : ''}"Hoje" é em tempo real: contas pelo saldo inicial + extrato; bens pelo custo (ou valor de mercado informado) com aportes e vendas; dívidas pelo saldo devedor.</p>
      {form && <AssetForm initial={form === 'novo' ? null : form} defaultKind={newKind} onClose={() => setForm(null)} />}
      {fresh && <AssetDetail asset={fresh} onClose={() => setDetail(null)} onEdit={() => { setForm(fresh); setDetail(null) }} />}
      {quick && <QuickEntry asset={quick.asset} kind={quick.kind} onClose={() => setQuick(null)} />}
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
