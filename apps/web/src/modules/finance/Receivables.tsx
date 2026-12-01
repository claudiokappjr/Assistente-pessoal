import { CalendarClock, Check, HandCoins, Pencil, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert, EmptyState, Spinner } from '../../components/ui'
import { errorMessage, supabase } from '../../lib/supabase'
import { money, todayISO } from '../config'
import { SearchSelect } from '../../components/SearchSelect'
import { AccountPicker } from './AccountPicker'
import { Modal, useFin } from './data'
import { br, centsToInput, parseMoney, type StatementLine, type Tx } from './lib'

export type OpenKind = 'receita' | 'despesa'
const word = (k: OpenKind) => (k === 'receita' ? 'a receber' : 'a pagar')
function addMonths(iso: string, n: number) { const d = new Date(`${iso}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10) }

/** Nova conta a receber (ou a pagar), com parcelas mensais. Pode já dar baixa com a linha do extrato. */
export function OpenItemForm({ kind, initial, line, onClose, onSaved }: { kind: OpenKind; initial?: Tx | null; line?: StatementLine; onClose: () => void; onSaved: (msg: string) => void }) {
  const { categories, payers, projects } = useFin()
  const [f, setF] = useState({
    description: initial?.description ?? '', amount: centsToInput(initial?.amount_cents ?? (line ? Math.abs(line.amount_cents) : undefined)),
    due_on: initial?.due_on ?? initial?.occurred_on ?? todayISO(), installments: '1', category_id: initial?.category_id ?? '',
    payer_id: initial?.payer_id ?? '', project_id: initial?.project_id ?? '', notes: initial?.notes ?? '',
  })
  const lineMatches = !!line && (line.amount_cents > 0 ? 'receita' : 'despesa') === kind
  const [settleNow, setSettleNow] = useState(lineMatches)
  // Saída que vira valor a receber (empréstimo, adiantamento): concilia a saída como transferência, não como despesa.
  const lentOut = !!line && line.amount_cents < 0 && kind === 'receita'
  const [lendNow, setLendNow] = useState(lentOut)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const cats = categories.filter((c) => !c.archived && c.kind === kind)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))
  const n = Math.max(1, Math.min(120, Number(f.installments) || 1))
  const total = parseMoney(f.amount) ?? 0
  const per = Math.floor(total / n)

  async function save(e: FormEvent) {
    e.preventDefault(); setError('')
    if (!f.description.trim()) return setError('Informe a descrição.')
    if (!total) return setError('Informe o valor.')
    setBusy(true)
    let lendCat = ''
    if (lentOut && lendNow) {
      const name = 'Empréstimos e adiantamentos a receber'
      const { data: ex } = await supabase.from('fin_categories').select('id').eq('kind', 'transferencia').eq('name', name).maybeSingle()
      lendCat = ex?.id ?? ''
      if (!lendCat) {
        const { data: nc, error: ce } = await supabase.from('fin_categories').insert({ name, kind: 'transferencia' }).select('id').single()
        if (ce) { setBusy(false); return setError(errorMessage(ce)) }
        lendCat = nc.id
      }
    }
    const catId = f.category_id || lendCat
    const base = {
      kind, status: 'previsto', category_id: catId || null, category: categories.find((c) => c.id === catId)?.name ?? (catId === lendCat && lendCat ? 'Empréstimos e adiantamentos a receber' : null),
      payer_id: kind === 'receita' ? (f.payer_id || null) : null, project_id: f.project_id || null, notes: f.notes.trim() || null,
    }
    if (initial) {
      const { error } = await supabase.from('finance_transactions').update({ ...base, description: f.description.trim(), amount_cents: total, due_on: f.due_on, occurred_on: f.due_on }).eq('id', initial.id)
      setBusy(false)
      if (error) return setError(errorMessage(error))
      return onSaved('Conta atualizada.')
    }
    // Parcelas: a última leva os centavos que sobram.
    const rows = Array.from({ length: n }, (_, i) => ({
      ...base, description: n > 1 ? `${f.description.trim()} (${i + 1}/${n})` : f.description.trim(),
      amount_cents: i === n - 1 ? total - per * (n - 1) : per, due_on: addMonths(f.due_on, i), occurred_on: addMonths(f.due_on, i), installments: n > 1 ? n : null,
    }))
    const { data, error } = await supabase.from('finance_transactions').insert(rows).select('id, due_on').order('due_on')
    if (error) { setBusy(false); return setError(errorMessage(error)) }
    let msg = `${n > 1 ? `${n} parcelas criadas` : 'Conta criada'} em Contas ${word(kind)}.`
    if (lentOut && lendNow && line) {
      const { error: e3 } = await supabase.rpc('fin_reconcile', { _line: line.id, _category: lendCat, _description: f.description.trim(), _learn: false })
      msg += e3 ? ` Não consegui conciliar a saída: ${errorMessage(e3)}` : ' A saída do extrato já foi conciliada (não conta como despesa).'
    }
    if (settleNow && line && data?.[0]) {
      const { error: e2 } = await supabase.rpc('fin_link_forecast', { _line: line.id, _forecast: data[0].id })
      msg += e2 ? ` Não consegui dar baixa com o extrato: ${errorMessage(e2)}` : ' A 1ª já foi baixada com este lançamento do extrato.'
    }
    setBusy(false)
    onSaved(msg)
  }

  return (
    <Modal title={initial ? `Editar conta ${word(kind)}` : `Nova conta ${word(kind)}`} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <input className="input" autoFocus placeholder={kind === 'receita' ? 'Descrição (ex.: Venda do trator para João)' : 'Descrição (ex.: Parcela do consórcio)'} value={f.description} onChange={set('description')} />
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="label">Valor total (R$)</span><input inputMode="decimal" className="input" value={f.amount} onChange={set('amount')} /></label>
          <label className="block"><span className="label">{n > 1 ? '1º vencimento' : 'Vencimento'}</span><input type="date" className="input" value={f.due_on} onChange={set('due_on')} /></label>
        </div>
        {!initial && (
          <label className="block"><span className="label">Parcelas mensais</span>
            <input type="number" min={1} max={120} className="input" value={f.installments} onChange={set('installments')} />
            {n > 1 && total > 0 && <span className="mt-1 block text-xs text-stone-500">{n}× de {money(per)}{total - per * n ? ` (última ${money(total - per * (n - 1))})` : ''}</span>}
          </label>
        )}
        <div className="grid grid-cols-2 gap-2">
          <SearchSelect value={f.category_id} onChange={(v) => setF((x) => ({ ...x, category_id: v }))} placeholder="Categoria…" options={cats.map((c) => ({ value: c.id, label: c.name }))} />
          {kind === 'receita'
            ? <SearchSelect value={f.payer_id} onChange={(v) => setF((x) => ({ ...x, payer_id: v }))} placeholder="Quem vai pagar…" options={payers.filter((p) => !p.archived).map((p) => ({ value: p.id, label: p.name }))} />
            : <SearchSelect value={f.project_id} onChange={(v) => setF((x) => ({ ...x, project_id: v }))} placeholder="Projeto…" options={projects.map((p) => ({ value: p.id, label: p.name }))} />}
        </div>
        <textarea className="input min-h-14" placeholder="Observações" value={f.notes} onChange={set('notes')} />
        {lentOut && !initial && (
          <label className="flex items-start gap-2 rounded-xl bg-sky-50 p-2.5 text-sm dark:bg-sky-950/30">
            <input type="checkbox" className="mt-0.5" checked={lendNow} onChange={(e) => setLendNow(e.target.checked)} />
            <span>Conciliar agora esta saída de {money(Math.abs(line!.amount_cents))} como <b>dinheiro a receber</b> (empréstimo/adiantamento). Ela não conta como despesa, e quando o dinheiro voltar não conta como receita.</span>
          </label>
        )}
        {lineMatches && !initial && (
          <label className="flex items-start gap-2 rounded-xl bg-emerald-50 p-2.5 text-sm dark:bg-emerald-950/30">
            <input type="checkbox" className="mt-0.5" checked={settleNow} onChange={(e) => setSettleNow(e.target.checked)} />
            <span>Este lançamento do extrato ({money(Math.abs(line!.amount_cents))} em {br(line!.posted_on)}) já é o {n > 1 ? '1º ' : ''}{kind === 'receita' ? 'recebimento' : 'pagamento'}: dar baixa agora</span>
          </label>
        )}
        {error && <Alert>{error}</Alert>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? <Spinner /> : <Check className="size-4" />} Salvar</button>
      </form>
    </Modal>
  )
}

/** Na conciliação: mostra contas em aberto que batem com a linha e permite dar baixa ou criar uma nova. */
export function OpenItemsBox({ l, open, onDone }: { l: StatementLine; open: Tx[]; onDone: () => void }) {
  const kind: OpenKind = l.amount_cents < 0 ? 'despesa' : 'receita'
  const amt = Math.abs(l.amount_cents)
  const mine = open.filter((o) => o.kind === kind && o.amount_cents >= amt)
  const exact = mine.filter((o) => o.amount_cents === amt).slice(0, 3)
  const [other, setOther] = useState('')
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function link(id: string) {
    setBusy(true); setError('')
    const { error } = await supabase.rpc('fin_link_forecast', { _line: l.id, _forecast: id })
    setBusy(false)
    if (error) return setError(errorMessage(error))
    onDone()
  }
  return (
    <div className="mt-2">
      {mine.length > 0 && (
        <div className="rounded-xl bg-sky-50 p-2.5 text-sm dark:bg-sky-950/30">
          <div className="mb-1.5 text-xs font-medium text-sky-800 dark:text-sky-300">É {kind === 'receita' ? 'recebimento' : 'pagamento'} de uma conta {word(kind)}? Um toque dá baixa:</div>
          <div className="flex flex-wrap gap-1.5">
            {exact.map((o) => <button key={o.id} disabled={busy} onClick={() => void link(o.id)} className="rounded-full border border-sky-300 bg-white px-2.5 py-1 text-xs font-medium text-sky-800 dark:border-sky-800 dark:bg-stone-900 dark:text-sky-300">{o.description} · {br(o.due_on)} · {money(o.amount_cents)}</button>)}
            <select className="input !w-auto !py-1 text-xs" value={other} disabled={busy} onChange={(e) => { setOther(e.target.value); if (e.target.value) void link(e.target.value) }}>
              <option value="">{exact.length ? 'Outra…' : `Escolher conta ${word(kind)}…`}</option>
              {mine.map((o) => <option key={o.id} value={o.id}>{o.description} · venc. {br(o.due_on)} · {money(o.amount_cents)}{o.amount_cents > amt ? ' (baixa parcial)' : ''}</option>)}
            </select>
          </div>
          {error && <div className="mt-2"><Alert>{error}</Alert></div>}
        </div>
      )}
      <button className="mt-1.5 flex items-center gap-1 text-xs text-sky-700 underline dark:text-sky-300" onClick={() => setCreating(true)}><HandCoins className="size-3.5" /> Criar conta {kind === 'receita' ? 'a receber' : 'a receber ou a pagar'} a partir deste lançamento</button>
      {creating && <CreateFromLine l={l} onClose={() => setCreating(false)} onDone={onDone} />}
    </div>
  )
}

function CreateFromLine({ l, onClose, onDone }: { l: StatementLine; onClose: () => void; onDone: () => void }) {
  // Despesa pode virar conta a receber (ex.: emprestei, vou receber de volta) ou a pagar (parcelas futuras).
  const [kind, setKind] = useState<OpenKind | null>(l.amount_cents > 0 ? 'receita' : null)
  if (!kind) return (
    <Modal title="Criar conta a partir do lançamento" onClose={onClose}>
      <div className="grid gap-2">
        <button className="btn-outline justify-start" onClick={() => setKind('receita')}>A receber <span className="text-xs text-stone-500">(ex.: emprestei e vou receber de volta)</span></button>
        <button className="btn-outline justify-start" onClick={() => setKind('despesa')}>A pagar <span className="text-xs text-stone-500">(ex.: restante parcelado desta compra)</span></button>
      </div>
    </Modal>
  )
  return <OpenItemForm kind={kind} line={l} onClose={onClose} onSaved={() => { onClose(); onDone() }} />
}

/** Aba Contas a receber / a pagar. */
export function OpenItemsTab() {
  const { owner, readOnly, payers, reload } = useFin()
  const [kind, setKind] = useState<OpenKind>('receita')
  const [rows, setRows] = useState<Tx[] | null>(null)
  const [received, setReceived] = useState<Tx[]>([])
  const [payer, setPayer] = useState('')
  const [edit, setEdit] = useState<Tx | 'novo' | null>(null)
  const [sp, setSp] = useSearchParams()
  useEffect(() => {
    if (sp.get('novo') === '1' && !readOnly) { setEdit('novo'); const p = new URLSearchParams(sp); p.delete('novo'); setSp(p, { replace: true }) }
  }, [sp, setSp, readOnly])
  const [settle, setSettle] = useState<Tx | null>(null)
  const [msg, setMsg] = useState('')
  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      supabase.from('finance_transactions').select('*').eq('owner_id', owner).eq('kind', kind).eq('status', 'previsto').order('due_on', { ascending: true, nullsFirst: false }).limit(1000),
      supabase.from('finance_transactions').select('*').eq('owner_id', owner).eq('kind', kind).eq('status', 'realizado').or('was_forecast.eq.true,forecast_id.not.is.null').order('occurred_on', { ascending: false }).limit(30),
    ])
    setRows((a.data ?? []) as Tx[]); setReceived((b.data ?? []) as Tx[])
  }, [owner, kind])
  useEffect(() => { setRows(null); void load() }, [load])
  const today = todayISO()
  const list = (rows ?? []).filter((r) => !payer || r.payer_id === payer)
  const overdue = list.filter((r) => (r.due_on ?? r.occurred_on) < today)
  const next30 = list.filter((r) => { const d = r.due_on ?? r.occurred_on; return d >= today && d <= addMonths(today, 1) })
  const sum = (xs: Tx[]) => xs.reduce((s, x) => s + x.amount_cents, 0)
  const groups = useMemo(() => {
    const m = new Map<string, Tx[]>()
    for (const r of list) { const k = (r.due_on ?? r.occurred_on).slice(0, 7); m.set(k, [...(m.get(k) ?? []), r]) }
    return [...m.entries()]
  }, [list])
  const monthLabel = (ym: string) => new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ym}-15T12:00:00Z`))
  const payerName = (id: string | null) => payers.find((p) => p.id === id)?.name

  async function remove(t: Tx) {
    if (!confirm(`Apagar "${t.description}"?`)) return
    await supabase.from('finance_transactions').delete().eq('id', t.id); void load()
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-xl bg-stone-100 p-1 text-sm dark:bg-stone-800">
          {(['receita', 'despesa'] as const).map((k) => <button key={k} onClick={() => setKind(k)} className={`rounded-lg px-3 py-1.5 font-medium ${kind === k ? 'bg-white shadow-sm dark:bg-stone-900' : 'text-stone-500'}`}>{k === 'receita' ? 'A receber' : 'A pagar'}</button>)}
        </div>
        {kind === 'receita' && payers.length > 0 && <select className="input !w-auto !py-1.5" value={payer} onChange={(e) => setPayer(e.target.value)}><option value="">Todos os pagadores</option>{payers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
        {!readOnly && <button className="btn-primary ml-auto !py-1.5" onClick={() => setEdit('novo')}><Plus className="size-4" /> Nova conta {word(kind)}</button>}
      </div>
      {msg && <Alert kind="success">{msg}</Alert>}
      <div className="grid grid-cols-3 gap-2">
        <div className="card !p-3"><div className="text-xs text-stone-500">Total em aberto</div><div className="font-display text-lg font-semibold tabular-nums">{money(sum(list))}</div></div>
        <div className="card !p-3"><div className="text-xs text-red-600">Vencidas</div><div className="font-display text-lg font-semibold tabular-nums text-red-600">{money(sum(overdue))}</div><div className="text-[11px] text-stone-500">{overdue.length} conta(s)</div></div>
        <div className="card !p-3"><div className="text-xs text-stone-500">Próximos 30 dias</div><div className="font-display text-lg font-semibold tabular-nums">{money(sum(next30))}</div></div>
      </div>
      {rows === null ? <Spinner className="size-6" /> : list.length === 0 ? (
        <EmptyState icon={CalendarClock} title={`Nada ${word(kind)}`}>Crie aqui ou direto na conciliação. Quando o dinheiro cair no extrato, a conciliação sugere dar baixa.</EmptyState>
      ) : groups.map(([ym, xs]) => (
        <section key={ym}>
          <div className="mb-1 flex items-baseline justify-between text-sm"><h3 className="font-medium capitalize">{monthLabel(ym)}</h3><span className="tabular-nums text-stone-500">{money(sum(xs))}</span></div>
          <ul className="divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white text-sm dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
            {xs.map((t) => {
              const late = (t.due_on ?? t.occurred_on) < today
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <span className={`w-20 shrink-0 tabular-nums ${late ? 'font-medium text-red-600' : 'text-stone-500'}`}>{br(t.due_on ?? t.occurred_on)}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate">{t.description}</span><span className="block truncate text-xs text-stone-500">{[t.category, payerName(t.payer_id), late ? 'vencida' : null].filter(Boolean).join(' · ') || '—'}</span></span>
                  <span className="shrink-0 font-medium tabular-nums">{money(t.amount_cents)}</span>
                  {!readOnly && (
                    <span className="flex basis-full justify-end gap-1 sm:basis-auto">
                      <button className="btn-outline !px-2 !py-1 text-xs" onClick={() => setSettle(t)}><Check className="size-3.5" /> {kind === 'receita' ? 'Recebi' : 'Paguei'}</button>
                      <button className="btn-ghost !p-1" onClick={() => setEdit(t)} aria-label="Editar"><Pencil className="size-4" /></button>
                      <button className="btn-ghost !p-1" onClick={() => void remove(t)} aria-label="Apagar"><Trash2 className="size-4" /></button>
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      {received.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-stone-500">Últimas {kind === 'receita' ? 'recebidas' : 'pagas'} ({received.length})</summary>
          <ul className="mt-2 divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
            {received.map((t) => <li key={t.id} className="flex gap-2 px-3 py-1.5"><span className="w-20 tabular-nums text-stone-500">{br(t.occurred_on)}</span><span className="flex-1 truncate">{t.description}</span><span className="tabular-nums text-emerald-700">{money(t.amount_cents)}</span></li>)}
          </ul>
        </details>
      )}
      <p className="text-xs text-stone-500">Dica: ao importar o extrato, a conciliação mostra as contas em aberto do mesmo valor para dar baixa com um toque (aceita baixa parcial).</p>
      {edit && <OpenItemForm kind={kind} initial={edit === 'novo' ? null : edit} onClose={() => setEdit(null)} onSaved={(m) => { setEdit(null); setMsg(m); void load() }} />}
      {settle && <SettleForm t={settle} onClose={() => setSettle(null)} onDone={(m) => { setSettle(null); setMsg(m); void load(); void reload() }} />}
    </div>
  )
}

/** Baixa manual (sem extrato): recebido/pago em qual conta e quando. */
function SettleForm({ t, onClose, onDone }: { t: Tx; onClose: () => void; onDone: (msg: string) => void }) {
  const [account, setAccount] = useState(t.account_id ?? '')
  const [date, setDate] = useState(todayISO())
  const [amount, setAmount] = useState(centsToInput(t.amount_cents))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function save() {
    const v = parseMoney(amount)
    if (!v || v > t.amount_cents) return setError(`Valor entre R$ 0,01 e ${money(t.amount_cents)}.`)
    setBusy(true); setError('')
    let error
    if (v === t.amount_cents) {
      ({ error } = await supabase.from('finance_transactions').update({ status: 'realizado', occurred_on: date, account_id: account || null, was_forecast: true }).eq('id', t.id))
    } else {
      ({ error } = await supabase.from('finance_transactions').insert({ kind: t.kind, status: 'realizado', amount_cents: v, occurred_on: date, description: t.description, category: t.category, category_id: t.category_id, payer_id: t.payer_id, project_id: t.project_id, account_id: account || null, forecast_id: t.id, notes: 'Recebimento parcial' }))
      if (!error) ({ error } = await supabase.from('finance_transactions').update({ amount_cents: t.amount_cents - v }).eq('id', t.id))
    }
    setBusy(false)
    if (error) return setError(errorMessage(error))
    onDone(v === t.amount_cents ? 'Baixa feita.' : `Baixa parcial de ${money(v)}; continua em aberto ${money(t.amount_cents - v)}.`)
  }
  return (
    <Modal title={t.kind === 'receita' ? 'Registrar recebimento' : 'Registrar pagamento'} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm"><b>{t.description}</b> · em aberto {money(t.amount_cents)}</p>
        <p className="text-xs text-stone-500">Se o dinheiro passou por uma conta que você concilia, prefira dar baixa pela Conciliação (evita lançar em dobro).</p>
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="label">Valor (R$)</span><input inputMode="decimal" className="input" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          <label className="block"><span className="label">Data</span><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        </div>
        <div><span className="label">Em qual conta (opcional)</span><AccountPicker value={account} onChange={setAccount} /></div>
        {error && <Alert>{error}</Alert>}
        <button className="btn-primary w-full" disabled={busy} onClick={() => void save()}>{busy ? <Spinner /> : <Check className="size-4" />} Confirmar</button>
      </div>
    </Modal>
  )
}
