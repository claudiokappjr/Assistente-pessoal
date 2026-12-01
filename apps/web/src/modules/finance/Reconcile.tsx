import { AlertTriangle, ArrowRightLeft, Search, Plus, Scissors, Trash2, Check, CheckCheck, EyeOff, FileText, FileUp, Landmark, Link2, RotateCcw, Sparkles, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert, EmptyState, Spinner } from '../../components/ui'
import { callFunction, errorMessage, supabase } from '../../lib/supabase'
import { money } from '../config'
import { SearchSelect } from '../../components/SearchSelect'
import { AccountPicker, BankSelect } from './AccountPicker'
import { createAsset, createDebt, createProject } from './quickAdd'
import { OpenItemsBox } from './Receivables'
import { makeSuggester, type Suggestion } from './suggest'
import { finNorm, Modal, useFin } from './data'
import { ACCOUNT_KINDS, assetOptions, br, centsToInput, decodeFile, ENTRY_KINDS, parseMoney, type Tx, parseCSV, parseOFX, withFitids, type Parsed, type Rule, type StatementLine } from './lib'

/** Consulta ou pacote ainda não pago (profissional). */
export interface Receivable { kind: 'consulta' | 'pacote'; id: string; label: string; date: string; amount_cents: number }

interface Choice { category_id: string; description: string; asset_id: string; asset_entry_kind: string; project_id: string; debt_id: string; payer_id: string; transfer_account_id: string; learn: boolean }

/** Concilia a linha e, se houver, liga o recebimento ao pagador (e ensina a regra a repetir o pagador). */
async function reconcileLine(l: StatementLine, c: Partial<Choice>, isTransfer = false) {
  if (isTransfer && c.transfer_account_id) {
    const { error } = await supabase.rpc('fin_reconcile_transfer', { _line: l.id, _category: c.category_id, _to_account: c.transfer_account_id, _description: c.description || null, _learn: c.learn ?? true })
    return error
  }
  const { data, error } = await supabase.rpc('fin_reconcile', {
    _line: l.id, _category: c.category_id, _description: c.description || null, _asset: c.asset_id || null,
    _asset_entry_kind: c.asset_id ? (c.asset_entry_kind || null) : null, _project: c.project_id || null, _debt: c.debt_id || null, _learn: c.learn ?? true,
  })
  if (error) return error
  if (c.payer_id && l.amount_cents > 0) {
    if (data) await supabase.from('finance_transactions').update({ payer_id: c.payer_id }).eq('id', data as string)
    if (c.learn ?? true) await supabase.from('fin_rules').update({ payer_id: c.payer_id }).eq('pattern', finNorm(l.description)).eq('kind', 'receita')
  }
  return null
}

/** Só os números (para comparar agência/conta do arquivo com a cadastrada). */
const digits = (t: string | null | undefined) => (t ?? '').replace(/\D/g, '')

// ------------------------------------------------------------------ importar extrato
/** Dia anterior (para a data do saldo inicial: o saldo antes do primeiro lançamento). */
const dayBefore = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10) }

function ImportDialog({ accountId, onClose, onDone }: { accountId: string; onClose: () => void; onDone: (msg: string, accountId: string) => void }) {
  const { owner, accounts, banks, reload } = useFin()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<(Parsed & { source: 'ofx' | 'csv' | 'pdf'; file: string }) | null>(null)
  const [target, setTarget] = useState<'existente' | 'nova'>('existente')
  const [chosen, setChosen] = useState(accountId)
  const [nova, setNova] = useState({ kind: 'corrente', bank_id: '', bank: '', agency: '', account_number: '', nickname: '', opening: '', opening_on: '' })
  const input = useRef<HTMLInputElement>(null)
  const acct = accounts.find((a) => a.id === chosen)

  /** Depois de ler o arquivo: procura a conta pelos números; se não achar, prepara o cadastro com o que veio no extrato. */
  function prepare(p: Parsed & { source: 'ofx' | 'csv' | 'pdf'; file: string }) {
    setPreview(p)
    const num = digits(p.account_number ?? p.account_ref), ag = digits(p.agency)
    const match = num.length >= 4 ? accounts.find((a) => {
      const an = digits(a.account_number ?? a.account_ref)
      if (!an || !(an.endsWith(num.slice(-5)) || num.endsWith(an.slice(-5)))) return false
      const aag = digits(a.agency)
      return !ag || !aag || aag.replace(/^0+/, '') === ag.replace(/^0+/, '')
    }) : undefined
    const dates = p.lines.map((l) => l.posted_on).sort()
    const bank = banks.find((b) => (p.bank_code && b.code && b.code.replace(/^0+/, '') === p.bank_code.replace(/^0+/, '')))
      ?? banks.find((b) => p.bank && finNorm(p.bank).includes(finNorm(b.name).split(' ')[0]))
    setNova({
      kind: p.account_kind && p.account_kind !== 'outro' ? p.account_kind : 'corrente', bank_id: bank?.id ?? '', bank: bank?.name ?? p.bank ?? '',
      agency: p.agency ?? '', account_number: p.account_number ?? '', nickname: '',
      opening: p.opening_cents != null ? centsToInput(p.opening_cents) : '', opening_on: dates[0] ? dayBefore(dates[0]) : '',
    })
    if (match) { setChosen(match.id); setTarget('existente') }
    else if (!accounts.some((a) => !a.archived) || ((p.account_number || p.agency) && !accountId)) setTarget('nova')
    else if ((p.account_number || p.agency) && accountId) setTarget('existente')
  }

  async function pick(f: File) {
    setError(''); setPreview(null)
    const ext = f.name.split('.').pop()?.toLowerCase() ?? ''
    try {
      if (ext === 'ofx' || ext === 'qfx') return prepare({ ...parseOFX(decodeFile(await f.arrayBuffer())), source: 'ofx', file: f.name })
      if (ext === 'csv' || ext === 'txt') return prepare({ ...parseCSV(decodeFile(await f.arrayBuffer())), source: 'csv', file: f.name })
      if (ext !== 'pdf') return setError('Envie OFX (recomendado), CSV ou PDF.')
      if (f.size > 15 * 1024 * 1024) return setError('PDF muito grande (máx. 15 MB).')
      setBusy('Lendo o PDF com a IA… (pode levar até 1 minuto)')
      const path = `${owner}/extratos/${crypto.randomUUID()}.pdf`
      const up = await supabase.storage.from('finance-files').upload(path, f, { contentType: 'application/pdf' })
      if (up.error) throw new Error(up.error.message)
      const { data, error } = await supabase.functions.invoke('finance-doc-parse', { body: { path, kind: 'extrato' } })
      if (error) {
        let msg = 'Não consegui ler o PDF.'
        try { msg = (await (error as { context?: Response }).context?.json())?.error ?? msg } catch { /* */ }
        throw new Error(msg)
      }
      const lines = withFitids(data.lines.map((l: { date: string; description: string; amount_cents: number }) => ({ posted_on: l.date, description: l.description, amount_cents: l.amount_cents })), 'pdf')
      const sum = lines.reduce((s, l) => s + l.amount_cents, 0)
      // Saldo anterior: o que está escrito no PDF; se não houver, estima pelo saldo final menos os lançamentos.
      const opening = data.opening_cents ?? (data.closing_cents != null ? data.closing_cents - sum : null)
      prepare({ lines, bank: data.bank, account_ref: data.account_ref, bank_code: data.bank_code, agency: data.agency, account_number: data.account_number, account_kind: data.account_kind, opening_cents: opening, closing_cents: data.closing_cents, source: 'pdf', file: f.name })
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy('') }
  }

  async function save() {
    if (!preview?.lines.length) return
    setError('')
    let accId = chosen
    if (target === 'nova') {
      if (!nova.bank_id && !nova.bank.trim()) return setError('Escolha o banco da conta.')
      setBusy('Cadastrando a conta…')
      const { data, error } = await supabase.from('fin_accounts').insert({
        name: nova.nickname.trim(), kind: nova.kind, bank_id: nova.bank_id || null, bank: nova.bank || null, bank_code: preview.bank_code ?? null,
        agency: nova.agency.trim() || null, account_number: nova.account_number.trim() || null,
        account_ref: [nova.agency && `Ag ${nova.agency}`, nova.account_number && `Conta ${nova.account_number}`].filter(Boolean).join(' ') || null,
        opening_balance_cents: parseMoney(nova.opening) ?? 0, opening_on: nova.opening_on || null,
      }).select('id').single()
      if (error) { setBusy(''); return setError(errorMessage(error)) }
      accId = data.id
    }
    if (!accId) return setError('Escolha a conta.')
    setBusy('Salvando…')
    const dates = preview.lines.map((l) => l.posted_on).sort()
    const { data: imp, error: e1 } = await supabase.from('fin_imports').insert({ account_id: accId, source: preview.source, file_name: preview.file, period_start: dates[0], period_end: dates[dates.length - 1], lines_total: preview.lines.length }).select('id').single()
    if (e1) { setBusy(''); return setError(errorMessage(e1)) }
    // Linhas já importadas antes (mesmo identificador) são ignoradas.
    const { data: ins, error: e2 } = await supabase.from('fin_statement_lines')
      .upsert(preview.lines.map((l) => ({ ...l, account_id: accId, import_id: imp.id })), { onConflict: 'owner_id,account_id,fitid', ignoreDuplicates: true }).select('id')
    if (e2) { setBusy(''); return setError(errorMessage(e2)) }
    await supabase.from('fin_imports').update({ lines_new: ins?.length ?? 0 }).eq('id', imp.id)
    const { data: auto } = await supabase.rpc('fin_auto_reconcile', { _account: accId })
    // Profissional: Pix/TED com o nome do cliente e o valor de uma consulta a receber dão baixa sozinhos.
    const { data: fees } = await supabase.rpc('fin_auto_link_receipts', { _account: accId })
    // IA sugere categoria (só quando tem certeza) para o que sobrou sem regra; fica como rascunho para conferir.
    let ai = 0
    if (ins?.length) {
      setBusy('Sugerindo categorias…')
      const { data: s } = await callFunction<{ suggested: number }>('fin-suggest-categories', { line_ids: ins.map((x) => x.id).slice(0, 200) })
      ai = s?.suggested ?? 0
    }
    await reload()
    setBusy('')
    onDone(`${target === 'nova' ? 'Conta cadastrada. ' : ''}${ins?.length ?? 0} lançamento(s) novo(s)${preview.lines.length - (ins?.length ?? 0) > 0 ? `, ${preview.lines.length - (ins?.length ?? 0)} já existiam` : ''}${auto ? `. ${auto} conciliado(s) sozinho(s) pelas regras aprendidas` : ''}${fees ? `. ${fees} pagamento(s) de consulta reconhecido(s)` : ''}${ai ? `. ${ai} com categoria sugerida pela IA (confira)` : ''}.`, accId)
  }

  const total = preview?.lines.reduce((s, l) => s + l.amount_cents, 0) ?? 0
  // O arquivo parece ser de outra conta? (compara os finais da conta e o banco)
  const fileRef = digits(preview?.account_number ?? preview?.account_ref), accRef = digits(acct?.account_number ?? acct?.account_ref)
  const refMismatch = target === 'existente' && fileRef.length >= 4 && accRef.length >= 4 && !fileRef.endsWith(accRef.slice(-4)) && !accRef.endsWith(fileRef.slice(-4))
  const bankMismatch = target === 'existente' && !!preview?.bank && !!acct?.bank && !finNorm(preview.bank).includes(finNorm(acct.bank).split(' ')[0]) && !finNorm(acct.bank).includes(finNorm(preview.bank).split(' ')[0])
  const found = preview && (preview.bank || preview.agency || preview.account_number)
  return (
    <Modal title="Importar extrato" onClose={onClose}>
      <input ref={input} type="file" accept=".ofx,.qfx,.csv,.txt,.pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void pick(f); e.target.value = '' }} />
      {!preview && (
        <div className="space-y-3">
          <button className="flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-stone-300 p-6 text-center hover:border-brand-400 dark:border-stone-700" onClick={() => input.current?.click()} disabled={!!busy}>
            {busy ? <Spinner className="size-6" /> : <FileUp className="size-7 text-brand-600" />}
            <span className="font-medium">{busy || 'Escolher arquivo do banco'}</span>
            <span className="text-xs text-stone-500">OFX (melhor), CSV ou PDF do extrato / fatura</span>
          </button>
          <p className="text-xs text-stone-500">A conta é reconhecida pelo próprio extrato: se ainda não estiver cadastrada, o app cadastra junto (banco, agência, conta e saldo inicial). No app ou site do banco, procure "Exportar extrato" → <b>OFX</b>. Se o banco só der PDF, a IA lê o PDF.</p>
        </div>
      )}
      {preview && (
        <div className="space-y-3">
          {found && (
            <div className="rounded-xl bg-stone-50 p-2.5 text-sm dark:bg-stone-800/50">
              <span className="text-xs text-stone-500">Encontrei no arquivo:</span>{' '}
              <b>{[preview.account_kind && preview.account_kind !== 'outro' ? ACCOUNT_KINDS[preview.account_kind] : null, preview.bank, preview.bank_code && `(${preview.bank_code})`, preview.agency && `Ag ${preview.agency}`, preview.account_number && `Conta ${preview.account_number}`].filter(Boolean).join(' · ')}</b>
              {preview.opening_cents != null && <> · saldo anterior <b>{money(preview.opening_cents)}</b></>}
            </div>
          )}
          <div className="flex gap-1 rounded-xl bg-stone-100 p-1 text-sm dark:bg-stone-800">
            {(['existente', 'nova'] as const).map((t) => <button key={t} onClick={() => setTarget(t)} className={`flex-1 rounded-lg py-1.5 font-medium ${target === t ? 'bg-white shadow-sm dark:bg-stone-900' : 'text-stone-500'}`}>{t === 'existente' ? 'Conta já cadastrada' : 'Cadastrar esta conta'}</button>)}
          </div>
          {target === 'existente' ? (
            <div className="space-y-1">
              <AccountPicker value={chosen} onChange={setChosen} placeholder="Para qual conta?" big />
              {acct && preview.account_number && digits(acct.account_number ?? acct.account_ref).length >= 4 && !refMismatch && <p className="text-xs text-emerald-700 dark:text-emerald-400">✓ A conta do arquivo confere com a cadastrada.</p>}
            </div>
          ) : (
            <div className="space-y-2 rounded-2xl border-2 border-brand-300 p-3 dark:border-brand-800">
              <div className="grid grid-cols-2 gap-2">
                <label className="block"><span className="label">Tipo</span><select className="input" value={nova.kind} onChange={(e) => setNova({ ...nova, kind: e.target.value })}>{Object.entries(ACCOUNT_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                <label className="block"><span className="label">Banco</span><BankSelect value={nova.bank_id} onChange={(id, name) => setNova({ ...nova, bank_id: id, bank: name })} /></label>
                <label className="block"><span className="label">Agência</span><input className="input" value={nova.agency} onChange={(e) => setNova({ ...nova, agency: e.target.value })} placeholder="0957" /></label>
                <label className="block"><span className="label">{nova.kind === 'cartao' ? 'Final do cartão' : 'Conta'}</span><input className="input" value={nova.account_number} onChange={(e) => setNova({ ...nova, account_number: e.target.value })} placeholder="6236-7" /></label>
                <label className="block"><span className="label">Saldo inicial (R$)</span><input inputMode="decimal" className="input" value={nova.opening} onChange={(e) => setNova({ ...nova, opening: e.target.value })} placeholder="0,00" /></label>
                <label className="block"><span className="label">Em</span><input type="date" className="input" value={nova.opening_on} onChange={(e) => setNova({ ...nova, opening_on: e.target.value })} /></label>
              </div>
              <p className="text-xs text-stone-500">{preview.opening_cents != null ? 'Saldo inicial tirado do extrato (saldo antes do primeiro lançamento) — confira.' : 'O extrato não mostra o saldo anterior: confira e digite o saldo do dia anterior ao primeiro lançamento.'}</p>
              <input className="input !py-1.5 text-sm" value={nova.nickname} onChange={(e) => setNova({ ...nova, nickname: e.target.value })} placeholder="Apelido (opcional) — sem apelido, o nome é montado: tipo, banco, agência e conta" />
            </div>
          )}
          <p className="text-sm"><b>{preview.lines.length}</b> lançamento(s) em <b>{preview.file}</b>. Soma: <b className={total < 0 ? 'text-red-600' : 'text-emerald-600'}>{money(total)}</b></p>
          <ul className="max-h-56 divide-y divide-stone-100 overflow-y-auto rounded-xl border border-stone-200 text-sm dark:divide-stone-800 dark:border-stone-800">
            {preview.lines.map((l) => (
              <li key={l.fitid} className="flex items-center gap-2 px-3 py-1.5">
                <span className="w-20 shrink-0 tabular-nums text-stone-500">{br(l.posted_on)}</span>
                <span className="min-w-0 flex-1 truncate">{l.description}</span>
                <span className={`shrink-0 tabular-nums ${l.amount_cents < 0 ? 'text-red-600' : 'text-emerald-600'}`}>{money(l.amount_cents)}</span>
              </li>
            ))}
          </ul>
          {(refMismatch || bankMismatch) && (
            <div className="flex gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="size-5 shrink-0" />
              <span>Atenção: este arquivo parece ser de <b>outra conta</b> ({[preview.bank, preview.account_number ?? preview.account_ref].filter(Boolean).join(' · ')}), e a escolhida é <b>{acct?.name}</b>. Escolha a certa ou use "Cadastrar esta conta".</span>
            </div>
          )}
          {preview.source === 'pdf' && <p className="text-xs text-amber-700 dark:text-amber-300">Lido por IA: confira se as datas e valores batem com o PDF.</p>}
          <div className="flex gap-2"><button className="btn-ghost" onClick={() => setPreview(null)}>Trocar arquivo</button><button className="btn-primary ml-auto" disabled={!!busy || !preview.lines.length || (target === 'existente' && !chosen)} onClick={() => void save()}>{busy ? <Spinner /> : <Check className="size-4" />} {busy || (target === 'nova' ? 'Cadastrar conta e importar' : 'Importar')}</button></div>
        </div>
      )}
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
    </Modal>
  )
}

// ------------------------------------------------------------------ linha pendente
function ReceivableBox({ l, receivables, onDone }: { l: StatementLine; receivables: Receivable[]; onDone: () => void }) {
  const exact = receivables.filter((r) => r.amount_cents === l.amount_cents)
  const [other, setOther] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function link(r: Receivable) {
    setBusy(true); setError('')
    const { error } = await supabase.rpc('fin_link_receipt', { _line: l.id, _appointment: r.kind === 'consulta' ? r.id : null, _credit: r.kind === 'pacote' ? r.id : null })
    setBusy(false)
    if (error) return setError(errorMessage(error))
    onDone()
  }
  if (!receivables.length) return null
  return (
    <div className="mt-2 rounded-xl bg-emerald-50 p-2.5 text-sm dark:bg-emerald-950/30">
      <div className="mb-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300">É pagamento de consulta? Um toque dá baixa e concilia:</div>
      <div className="flex flex-wrap gap-1.5">
        {exact.slice(0, 4).map((r) => <button key={r.id} disabled={busy} onClick={() => void link(r)} className="rounded-full border border-emerald-300 bg-white px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-stone-900 dark:text-emerald-300">{r.label} · {money(r.amount_cents)}</button>)}
        <select className="input !w-auto !py-1 text-xs" value={other} onChange={(e) => { setOther(e.target.value); const r = receivables.find((x) => x.id === e.target.value); if (r) void link(r) }}>
          <option value="">{exact.length ? 'Outra…' : 'Escolher consulta ou pacote…'}</option>
          {receivables.map((r) => <option key={r.id} value={r.id}>{r.label} · {money(r.amount_cents)}</option>)}
        </select>
      </div>
      {error && <div className="mt-2"><Alert>{error}</Alert></div>}
    </div>
  )
}

// ------------------------------------------------------------------ dividir uma linha em várias partes
interface Part { amount: string; category_id: string; description: string; link: string; debt_part: 'capital' | 'juros' }

function SplitEditor({ l, start, onCancel, onDone }: { l: StatementLine; start: Partial<Choice>; onCancel: () => void; onDone: () => void }) {
  const { categories, assets, projects, debts } = useFin()
  const kind = l.amount_cents < 0 ? 'despesa' : 'receita'
  const total = Math.abs(l.amount_cents)
  const cats = categories.filter((x) => !x.archived && (x.kind === kind || x.kind === 'transferencia'))
  const debtLink = start.debt_id ? `d:${start.debt_id}` : ''
  const [parts, setParts] = useState<Part[]>(debtLink
    ? [{ amount: centsToInput(total), category_id: start.category_id ?? '', description: 'Capital (amortização)', link: debtLink, debt_part: 'capital' },
       { amount: '', category_id: '', description: 'Juros', link: debtLink, debt_part: 'juros' }]
    : [{ amount: centsToInput(total), category_id: start.category_id ?? '', description: start.description ?? '', link: '', debt_part: 'capital' },
       { amount: '', category_id: '', description: '', link: '', debt_part: 'capital' }])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sum = parts.reduce((s, p) => s + (parseMoney(p.amount) ?? 0), 0)
  const rest = total - sum
  const upd = (i: number, patch: Partial<Part>) => setParts(parts.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  // Ao digitar o valor de uma parte, a primeira se ajusta para fechar a soma.
  const setAmount = (i: number, v: string) => {
    const next = parts.map((p, j) => (j === i ? { ...p, amount: v } : p))
    if (i > 0) {
      const others = next.slice(1).reduce((s, p) => s + (parseMoney(p.amount) ?? 0), 0)
      if (others <= total) next[0] = { ...next[0], amount: centsToInput(total - others) }
    }
    setParts(next)
  }
  async function save() {
    setError('')
    if (rest !== 0) return setError(`A soma das partes precisa dar ${money(total)} (faltam ${money(rest)}).`)
    if (parts.some((p) => !p.category_id)) return setError('Escolha a categoria de cada parte.')
    setBusy(true)
    const body = parts.map((p) => ({
      amount_cents: parseMoney(p.amount), category_id: p.category_id, description: p.description.trim() || null,
      debt_id: p.link.startsWith('d:') ? p.link.slice(2) : null, debt_part: p.debt_part,
      asset_id: p.link.startsWith('a:') ? p.link.slice(2) : null, project_id: p.link.startsWith('p:') ? p.link.slice(2) : null,
    }))
    const { error } = await supabase.rpc('fin_reconcile_split', { _line: l.id, _parts: body })
    setBusy(false)
    if (error) return setError(errorMessage(error))
    onDone()
  }
  return (
    <div className="mt-2 space-y-2 rounded-xl border border-brand-200 bg-brand-50/50 p-2.5 dark:border-brand-900 dark:bg-brand-900/20">
      <div className="text-xs font-medium text-brand-800 dark:text-brand-300">Dividir {money(total)} em partes (ex.: capital + juros)</div>
      {parts.map((p, i) => (
        <div key={i} className="space-y-1.5 rounded-lg bg-white p-2 dark:bg-stone-900">
          <div className="flex gap-1.5">
            <input inputMode="decimal" className="input !w-28 !py-1.5 tabular-nums" placeholder="Valor R$" value={p.amount} onChange={(e) => setAmount(i, e.target.value)} />
            <SearchSelect small className="min-w-0 flex-1" value={p.category_id} onChange={(v) => upd(i, { category_id: v })} placeholder="Categoria…"
              options={cats.map((x) => ({ value: x.id, label: x.name, group: x.kind === 'transferencia' ? 'Transferências' : kind === 'despesa' ? 'Despesas' : 'Receitas' }))} />
            {parts.length > 2 && <button className="btn-ghost !p-1.5" onClick={() => setParts(parts.filter((_, j) => j !== i))} aria-label="Tirar parte"><Trash2 className="size-4" /></button>}
          </div>
          <input className="input !py-1.5" placeholder="Descrição (ex.: Juros)" value={p.description} onChange={(e) => upd(i, { description: e.target.value })} />
          <div className="flex gap-1.5">
            <SearchSelect small collapsible className="min-w-0 flex-1" value={p.link} onChange={(v) => upd(i, { link: v })} placeholder="Ligar a (opcional)…"
              options={[
                ...(kind === 'despesa' ? debts.filter((d) => d.status === 'ativa').map((d) => ({ value: `d:${d.id}`, label: d.name, group: 'Dívidas' })) : []),
                ...assetOptions(assets, 'a:').map((o) => ({ ...o, group: `Bens · ${o.group}` })),
                ...projects.filter((x) => x.status === 'ativo').map((x) => ({ value: `p:${x.id}`, label: x.name, group: 'Projetos' })),
              ]} />
            {p.link.startsWith('d:') && (
              <select className="input !w-auto !py-1.5" value={p.debt_part} onChange={(e) => upd(i, { debt_part: e.target.value as Part['debt_part'] })}>
                <option value="capital">Capital (abate a dívida)</option><option value="juros">Juros / encargos</option>
              </select>
            )}
          </div>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => setParts([...parts, { amount: '', category_id: '', description: '', link: '', debt_part: 'capital' }])}><Plus className="size-3.5" /> Parte</button>
        <span className={rest === 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-300'}>{rest === 0 ? '✓ soma confere' : rest > 0 ? `faltam ${money(rest)}` : `passou ${money(-rest)}`}</span>
      </div>
      {error && <Alert>{error}</Alert>}
      <div className="flex gap-2"><button className="btn-ghost !py-1.5" onClick={onCancel}>Cancelar</button><button className="btn-primary ml-auto !py-1.5" disabled={busy} onClick={() => void save()}>{busy ? <Spinner /> : <Check className="size-4" />} Conciliar dividido</button></div>
    </div>
  )
}

function LineRow({ l, rule, receivables, open, onDone, onDraft }: { l: StatementLine; rule: Suggestion | undefined; receivables: Receivable[]; open: Tx[]; onDone: () => void; onDraft: (id: string, c: Choice) => void }) {
  const { categories, assets, projects, debts, payers, reload } = useFin()
  const kind = l.amount_cents < 0 ? 'despesa' : 'receita'
  const d = l.draft ?? {}
  // Sugestão da IA (rascunho com ai) perde para regra aprendida; escolha feita pela pessoa ganha de tudo.
  const aiDraft = !!d.ai
  const [c, setCRaw] = useState<Choice>({
    category_id: (aiDraft && rule?.category_id) || d.category_id || rule?.category_id || '', description: d.description ?? rule?.description ?? '', asset_id: d.asset_id ?? rule?.asset_id ?? '',
    asset_entry_kind: d.asset_entry_kind ?? rule?.asset_entry_kind ?? '', project_id: d.project_id ?? rule?.project_id ?? '', debt_id: d.debt_id ?? rule?.debt_id ?? '', payer_id: d.payer_id ?? rule?.payer_id ?? '', transfer_account_id: d.transfer_account_id ?? rule?.transfer_account_id ?? '', learn: d.learn ?? true,
  })
  // Cada escolha é salva sozinha (rascunho), para não perder ao sair da tela.
  const [saved, setSaved] = useState<'' | 'salvando' | 'salvo'>('')
  const timer = useRef<number | undefined>(undefined)
  const setC = (next: Choice) => {
    setCRaw(next)
    setSaved('salvando')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(async () => {
      const draft = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== '' && v !== null))
      const { error } = await supabase.from('fin_statement_lines').update({ draft }).eq('id', l.id)
      setSaved(error ? '' : 'salvo')
      onDraft(l.id, next)
    }, 500)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const [more, setMore] = useState(Boolean(rule?.asset_id || rule?.project_id || rule?.debt_id))
  const [split, setSplit] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const cats = categories.filter((x) => !x.archived && (x.kind === kind || x.kind === 'transferencia'))

  async function addCategory(name: string) {
    const { data, error } = await supabase.from('fin_categories').insert({ name, kind }).select('id').single()
    if (error) { setError(errorMessage(error)); return }
    await reload(); setC({ ...c, category_id: data.id })
    return data.id as string
  }
  const selCat = categories.find((x) => x.id === c.category_id)
  // Transferência que mexe no saldo (não é aplicação automática): escolher a outra conta.
  const isTransfer = selCat?.kind === 'transferencia' && selCat.affects_balance !== false && !selCat.name.startsWith('Empréstimos e adiantamentos')
  async function addPayer(name: string) {
    const { data, error } = await supabase.from('fin_payers').insert({ name, kind: 'empregador' }).select('id').single()
    if (error) { setError(errorMessage(error)); return }
    await reload(); setC({ ...c, payer_id: data.id })
    return data.id as string
  }
  async function reconcile() {
    if (!c.category_id) return setError('Escolha a categoria.')
    setBusy(true); setError('')
    const error = await reconcileLine(l, c, isTransfer)
    setBusy(false)
    if (error) return setError(errorMessage(error))
    onDone()
  }
  async function ignore() { await supabase.from('fin_statement_lines').update({ status: 'ignorado' }).eq('id', l.id); onDone() }

  return (
    <li className="rounded-2xl border border-stone-200 bg-white p-3 dark:border-stone-800 dark:bg-stone-900">
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-20 shrink-0 text-sm tabular-nums text-stone-500">{br(l.posted_on)}</span>
        <span className="min-w-0 flex-1 text-sm">{l.description}</span>
        <span className={`font-display text-lg font-semibold tabular-nums ${l.amount_cents < 0 ? 'text-red-600' : 'text-emerald-600'}`}>{money(l.amount_cents)}</span>
      </div>
      {!rule && aiDraft && c.category_id === d.category_id && <div className="mt-1 flex items-center gap-1 text-xs text-violet-700 dark:text-violet-300"><Sparkles className="size-3.5" /> Categoria sugerida pela IA — confira</div>}
      {rule && <div className="mt-1 flex items-center gap-1 text-xs text-violet-700 dark:text-violet-300"><Sparkles className="size-3.5" /> {rule.source === 'regra' ? 'Sugestão aprendida de um lançamento igual' : rule.source === 'parecida' ? 'Sugestão aprendida de um lançamento parecido' : 'Sugestão pelo tipo de estabelecimento — confira'}</div>}
      {kind === 'receita' && <ReceivableBox l={l} receivables={receivables} onDone={onDone} />}
      <OpenItemsBox l={l} open={open} onDone={onDone} />
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <SearchSelect small value={c.category_id} onChange={(v) => setC({ ...c, category_id: v })} placeholder="Categoria…" createLabel={`Nova categoria de ${kind}`}
          options={[...cats.filter((x) => x.kind === kind).map((x) => ({ value: x.id, label: x.name, group: kind === 'despesa' ? 'Despesas' : 'Receitas' })),
            ...cats.filter((x) => x.kind === 'transferencia').map((x) => ({ value: x.id, label: x.name, group: 'Transferências (não contam como gasto/receita)', hint: x.affects_balance ? undefined : 'não altera o saldo' }))]}
          onCreate={addCategory} />
        <input className="input !py-1.5" placeholder="Descrição (opcional, ex.: Mercado)" value={c.description} onChange={(e) => setC({ ...c, description: e.target.value })} />
        {isTransfer && (
          <div className="sm:col-span-2">
            <span className="mb-1 block text-xs font-medium text-sky-800 dark:text-sky-300">{kind === 'despesa' ? 'Para qual conta foi o dinheiro? (ex.: o cartão que foi pago)' : 'De qual conta veio o dinheiro?'}</span>
            <AccountPicker value={c.transfer_account_id} onChange={(id) => setC({ ...c, transfer_account_id: id })} exclude={l.account_id} placeholder="Escolher a outra conta…" />
          </div>
        )}
        {kind === 'receita' && (
          <SearchSelect small className="sm:col-span-2" value={c.payer_id} onChange={(v) => setC({ ...c, payer_id: v })} placeholder="Recebido de… (empregador, cliente — opcional)" createLabel="Novo empregador / pagador"
            options={payers.filter((p) => !p.archived).map((p) => ({ value: p.id, label: p.name }))} onCreate={addPayer} />
        )}
      </div>
      {more ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <SearchSelect small value={c.asset_id} onChange={(v) => setC({ ...c, asset_id: v })} placeholder="Bem do patrimônio…" collapsible options={assetOptions(assets)} createLabel="Novo bem"
            onCreate={(name) => createAsset(name, reload, setError, (id) => setC({ ...c, asset_id: id }))} />
          {c.asset_id ? (
            <select className="input !py-1.5" value={c.asset_entry_kind} onChange={(e) => setC({ ...c, asset_entry_kind: e.target.value })}>
              <option value="">{kind === 'despesa' ? 'Compra / aporte' : 'Rendimento / receita'} (padrão)</option>
              {(['compra', 'venda', 'rendimento', 'despesa'] as const).map((k) => <option key={k} value={k}>{ENTRY_KINDS[k]}</option>)}
            </select>
          ) : <SearchSelect small value={c.project_id} onChange={(v) => setC({ ...c, project_id: v })} placeholder="Projeto…" options={projects.filter((p) => p.status === 'ativo').map((p) => ({ value: p.id, label: p.name }))} createLabel="Novo projeto"
            onCreate={(name) => createProject(name, reload, setError, (id) => setC({ ...c, project_id: id }))} />}
          {kind === 'despesa' && <SearchSelect small value={c.debt_id} onChange={(v) => setC({ ...c, debt_id: v })} placeholder="Parcela de dívida…" options={debts.filter((d) => d.status === 'ativa').map((d) => ({ value: d.id, label: d.name }))} createLabel="Nova dívida"
            onCreate={(name) => createDebt(name, reload, setError, (id) => setC({ ...c, debt_id: id }))} />}
        </div>
      ) : <button className="mt-2 flex items-center gap-1 text-xs text-brand-700 underline dark:text-brand-300" onClick={() => setMore(true)}><Link2 className="size-3.5" /> Ligar a um bem, projeto ou dívida</button>}
      {error && <div className="mt-2"><Alert>{error}</Alert></div>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs text-stone-600 dark:text-stone-400"><input type="checkbox" checked={c.learn} onChange={(e) => setC({ ...c, learn: e.target.checked })} /> Lembrar para os próximos parecidos</label>
        {saved && <span className="text-[11px] text-stone-400">{saved === 'salvando' ? 'salvando…' : '✓ escolha salva'}</span>}
        <button className="btn-ghost ml-auto !px-2.5 !py-1 text-xs" onClick={() => setSplit(!split)}><Scissors className="size-3.5" /> Dividir</button>
        <button className="btn-ghost !px-2.5 !py-1 text-xs" onClick={() => void ignore()}><EyeOff className="size-3.5" /> Ignorar</button>
        {!split && <button className="btn-primary !px-3 !py-1.5" disabled={busy} onClick={() => void reconcile()}>{busy ? <Spinner /> : <Check className="size-4" />} Conciliar</button>}
      </div>
      {split && <SplitEditor l={l} start={c} onCancel={() => setSplit(false)} onDone={onDone} />}
    </li>
  )
}

// ------------------------------------------------------------------ arquivos importados (mover para outra conta)
interface ImportRow { id: string; account_id: string; source: string; file_name: string | null; period_start: string | null; period_end: string | null; lines_total: number; lines_new: number; created_at: string }

function ImportsList({ account, onMoved }: { account: string; onMoved: (msg: string, to: string) => void }) {
  const { accounts, readOnly } = useFin()
  const [rows, setRows] = useState<(ImportRow & { pend: number; conc: number })[] | null>(null)
  const [target, setTarget] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    const { data } = await supabase.from('fin_imports').select('*').eq('account_id', account).order('created_at', { ascending: false }).limit(100)
    const imps = (data ?? []) as ImportRow[]
    const ids = imps.map((i) => i.id)
    const { data: ls } = ids.length ? await supabase.from('fin_statement_lines').select('import_id, status').in('import_id', ids).limit(20000) : { data: [] }
    setRows(imps.map((i) => ({ ...i, pend: (ls ?? []).filter((l) => l.import_id === i.id && l.status === 'pendente').length, conc: (ls ?? []).filter((l) => l.import_id === i.id && l.status === 'conciliado').length })))
  }, [account])
  useEffect(() => { setRows(null); void load() }, [load])
  // Inclui as arquivadas (ex.: conta zerada no IR) para não sumirem da lista.
  const others = accounts.filter((a) => a.id !== account).sort((x, y) => Number(x.archived) - Number(y.archived) || x.name.localeCompare(y.name))
  async function move(i: ImportRow) {
    const to = target[i.id]
    const dest = accounts.find((a) => a.id === to)
    if (!dest || !confirm(`Mover todos os lançamentos de "${i.file_name ?? 'arquivo'}" para a conta ${dest.name}? Os já conciliados vão junto.`)) return
    setBusy(i.id); setError('')
    const { data, error } = await supabase.rpc('fin_move_import', { _import: i.id, _account: to })
    setBusy('')
    if (error) return setError(errorMessage(error))
    onMoved(`${data ?? 0} lançamento(s) movido(s) para ${dest.name}.`, to)
  }
  if (rows === null) return <Spinner className="size-6" />
  if (!rows.length) return <p className="text-sm text-stone-500">Nenhum arquivo importado nesta conta.</p>
  return (
    <div className="space-y-2">
      <p className="text-xs text-stone-500">Importou na conta errada? Escolha a conta certa no arquivo e toque em <b>Mover</b>: todos os lançamentos dele (inclusive os já conciliados) vão para lá.</p>
      {error && <Alert>{error}</Alert>}
      <ul className="space-y-2">
        {rows.map((i) => (
          <li key={i.id} className="rounded-2xl border border-stone-200 bg-white p-3 text-sm dark:border-stone-800 dark:bg-stone-900">
            <div className="flex items-start gap-2">
              <FileText className="mt-0.5 size-5 shrink-0 text-stone-500" />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{i.file_name ?? 'Arquivo'} <span className="text-xs font-normal uppercase text-stone-500">{i.source}</span></div>
                <div className="text-xs text-stone-500">{i.period_start ? `${br(i.period_start)} a ${br(i.period_end ?? i.period_start)}` : ''} · importado em {br(i.created_at.slice(0, 10))} · {i.pend + i.conc} linha(s): {i.conc} conciliada(s), {i.pend} a conciliar</div>
              </div>
            </div>
            {!readOnly && others.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <select className="input !w-auto flex-1 !py-1.5" value={target[i.id] ?? ''} onChange={(e) => setTarget({ ...target, [i.id]: e.target.value })}>
                  <option value="">Mover para a conta…</option>
                  {others.map((a) => <option key={a.id} value={a.id}>{a.name}{a.archived ? ' (arquivada)' : ''}</option>)}
                </select>
                <button className="btn-primary !px-3 !py-1.5" disabled={!target[i.id] || busy === i.id} onClick={() => void move(i)}>{busy === i.id ? <Spinner /> : <ArrowRightLeft className="size-4" />} Mover</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

// ------------------------------------------------------------------ tela
export function ReconcileTab() {
  const { accounts, categories, projects, assets, debts, payers, readOnly, owner, balances, reload } = useFin()
  const active = accounts.filter((a) => !a.archived)
  const [account, setAccount] = useState<string>('')
  const [view, setView] = useState<'pendente' | 'conciliado' | 'ignorado' | 'arquivos'>('pendente')
  const [lines, setLines] = useState<StatementLine[] | null>(null)
  const [rules, setRules] = useState<Rule[]>([])
  const [importing, setImporting] = useState(false)
  // Atalho das missões/tour: ?importar=1 abre a importação.
  const [sp, setSp] = useSearchParams()
  useEffect(() => {
    if (sp.get('importar') === '1' && !readOnly) { setImporting(true); const p = new URLSearchParams(sp); p.delete('importar'); setSp(p, { replace: true }) }
  }, [sp, setSp, readOnly])
  const [msg, setMsg] = useState('')
  const [bulk, setBulk] = useState(false)
  const [receivables, setReceivables] = useState<Receivable[]>([])
  const [openItems, setOpenItems] = useState<Tx[]>([])
  const [txOf, setTxOf] = useState<Map<string, Tx[]>>(new Map())
  const [q, setQ] = useState('')
  const [drafts, setDrafts] = useState<Map<string, Choice>>(new Map())
  const [filling, setFilling] = useState(false)
  useEffect(() => { if (!account && active[0]) setAccount(active[0].id) }, [active, account])

  const load = useCallback(async () => {
    if (!account) return setLines([])
    if (view === 'arquivos') return setLines([])
    const [l, r] = await Promise.all([
      supabase.from('fin_statement_lines').select('*').eq('account_id', account).eq('status', view).order('posted_on', { ascending: view === 'pendente' }).limit(500),
      supabase.from('fin_rules').select('*').eq('owner_id', owner),
    ])
    const ls = (l.data ?? []) as StatementLine[]
    setLines(ls); setRules((r.data ?? []) as Rule[]); setDrafts(new Map())
    if (view === 'conciliado' && ls.length) {
      // Categoria/projeto de cada linha conciliada (inclui as partes de linhas divididas).
      const txIds = ls.map((x) => x.transaction_id).filter(Boolean) as string[]
      const [a, b] = await Promise.all([
        txIds.length ? supabase.from('finance_transactions').select('*').in('id', txIds) : Promise.resolve({ data: [] }),
        supabase.from('finance_transactions').select('*').in('statement_line_id', ls.map((x) => x.id)),
      ])
      const all = new Map<string, Tx>([...((a.data ?? []) as Tx[]), ...((b.data ?? []) as Tx[])].map((t) => [t.id, t]))
      const m = new Map<string, Tx[]>()
      for (const x of ls) {
        const parts = [...all.values()].filter((t) => t.id === x.transaction_id || (t as Tx & { statement_line_id?: string }).statement_line_id === x.id)
        m.set(x.id, parts)
      }
      setTxOf(m)
    } else setTxOf(new Map())
    if (!readOnly && view === 'pendente') {
      const { data: op } = await supabase.from('finance_transactions').select('*').eq('owner_id', owner).eq('status', 'previsto').order('due_on', { ascending: true, nullsFirst: false }).limit(500)
      setOpenItems((op ?? []) as Tx[])
      // Consultas e pacotes a receber (só existem para quem é profissional).
      const [a, c] = await Promise.all([
        supabase.from('pro_appointments').select('id, client_name, starts_at, price_cents').eq('owner_id', owner).eq('payment_status', 'pendente').neq('status', 'cancelada').neq('billing_mode', 'credito').not('price_cents', 'is', null).order('starts_at', { ascending: false }).limit(200),
        supabase.from('client_credits').select('id, quantity, amount_cents, created_at, client_id').eq('owner_id', owner).eq('kind', 'compra').eq('paid', false).limit(100),
      ])
      const fmt = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' }).format(new Date(iso))
      setReceivables([
        ...(a.data ?? []).filter((x) => x.price_cents > 0).map((x) => ({ kind: 'consulta' as const, id: x.id, label: `${x.client_name} ${fmt(x.starts_at)}`, date: x.starts_at, amount_cents: x.price_cents })),
        ...(c.data ?? []).filter((x) => (x.amount_cents ?? 0) > 0).map((x) => ({ kind: 'pacote' as const, id: x.id, label: `Pacote ${x.quantity} consultas`, date: x.created_at, amount_cents: x.amount_cents })),
      ])
    }
  }, [account, view, owner, readOnly])
  useEffect(() => { setLines(null); void load() }, [load])

  const ruleFor = useMemo(() => {
    const sug = makeSuggester(rules, categories, accounts)
    return (l: StatementLine) => sug(l.description, l.amount_cents, l.account_id)
  }, [rules, categories, accounts])
  const suggested = (lines ?? []).filter((l) => view === 'pendente' && ruleFor(l)?.category_id)

  async function acceptAll() {
    setBulk(true)
    for (const l of suggested) {
      const r = ruleFor(l)!
      await reconcileLine(l, { category_id: r.category_id ?? '', description: r.description ?? '', asset_id: r.asset_id ?? '', asset_entry_kind: r.asset_entry_kind ?? '', project_id: r.project_id ?? '', debt_id: r.debt_id ?? '', payer_id: r.payer_id ?? '', transfer_account_id: r.transfer_account_id ?? '', learn: true }, !!r.transfer_account_id && r.transfer_account_id !== l.account_id)
    }
    setBulk(false); void load()
  }
  // Linhas com categoria escolhida (no rascunho salvo ou agora na tela) prontas para conciliar.
  const ready = (lines ?? []).filter((l) => view === 'pendente' && (drafts.get(l.id)?.category_id || l.draft?.category_id))
  async function reconcileFilled() {
    setFilling(true)
    let ok = 0
    for (const l of ready) {
      const c = drafts.get(l.id) ?? (l.draft as Choice)
      const cat = categories.find((x) => x.id === c.category_id)
      const error = await reconcileLine(l, c, cat?.kind === 'transferencia' && cat.affects_balance !== false)
      if (!error) ok++
    }
    setFilling(false); setMsg(`${ok} lançamento(s) conciliado(s).`); void load()
  }
  async function undo(l: StatementLine) { await supabase.rpc('fin_unreconcile', { _line: l.id }); void load() }
  async function restore(l: StatementLine) { await supabase.from('fin_statement_lines').update({ status: 'pendente' }).eq('id', l.id); void load() }

  const cur = active.find((a) => a.id === account)
  // Etiquetas da linha conciliada: categoria(s), projeto, bem, dívida, conta da transferência, pagador.
  const tags = (l: StatementLine) => {
    const out: { kind: 'cat' | 'link'; label: string }[] = []
    for (const t of txOf.get(l.id) ?? []) {
      if (t.category) out.push({ kind: 'cat', label: (txOf.get(l.id)!.length > 1 ? `${money(t.amount_cents)} ` : '') + t.category })
      const p = projects.find((x) => x.id === t.project_id); if (p) out.push({ kind: 'link', label: `Projeto: ${p.name}` })
      const a = assets.find((x) => x.id === t.asset_id); if (a) out.push({ kind: 'link', label: `Bem: ${a.name}` })
      const d = debts.find((x) => x.id === t.debt_id); if (d) out.push({ kind: 'link', label: `Dívida: ${d.name}` })
      const py = payers.find((x) => x.id === t.payer_id); if (py) out.push({ kind: 'link', label: `De: ${py.name}` })
    }
    if (!out.length) out.push({ kind: 'cat', label: 'sem categoria' })
    return out
  }
  const shown = useMemo(() => {
    const t = finNorm(q)
    if (!t) return lines ?? []
    return (lines ?? []).filter((l) => {
      const extra = tags(l).map((x) => x.label).join(' ')
      return finNorm(`${l.description} ${extra}`).includes(t) || money(l.amount_cents).replace(/\D/g, '').includes(q.replace(/\D/g, '') || '§')
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, q, txOf])
  if (!active.length) return (
    <>
      <EmptyState icon={FileUp} title="Comece importando um extrato">O app lê banco, agência, conta e saldo do próprio extrato e cadastra a conta para você.
        {!readOnly && <div className="mt-3"><button className="btn-primary" onClick={() => setImporting(true)}><FileUp className="size-4" /> Importar extrato</button></div>}
      </EmptyState>
      {importing && <ImportDialog accountId="" onClose={() => setImporting(false)} onDone={(m, id) => { setImporting(false); setMsg(m); setAccount(id); setView('pendente') }} />}
    </>
  )
  return (
    <div className="space-y-4">
      {active.length > 1 && <AccountPicker value={account} onChange={setAccount} big placeholder="Escolher a conta para conciliar…" />}
      {cur && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-brand-500 bg-brand-50 p-3 dark:border-brand-700 dark:bg-brand-900/30">
          <Landmark className="size-7 shrink-0 text-brand-700 dark:text-brand-300" />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-brand-700 dark:text-brand-300">Conciliando a conta</div>
            <div className="truncate font-display text-xl font-semibold">{cur.name}</div>
            <div className="truncate text-xs text-stone-600 dark:text-stone-400">{[cur.bank, cur.account_ref].filter(Boolean).join(' · ') || 'Sem banco/agência cadastrados — preencha em Contas e categorias para o sistema avisar se o arquivo for de outra conta'}</div>
          </div>
          <div className="text-right"><div className="text-[11px] text-stone-500">Saldo no sistema</div><div className="font-display text-lg font-semibold tabular-nums">{money(balances.get(cur.id) ?? cur.opening_balance_cents)}</div></div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!readOnly && <button className="btn-primary" onClick={() => setImporting(true)}><FileUp className="size-4" /> Importar extrato</button>}
        {!readOnly && <button className="btn-outline" onClick={async () => { const { data } = await supabase.rpc('fin_auto_reconcile', { _account: account }); setMsg(data ? `${data} lançamento(s) conciliado(s) sozinho(s) (regras aprendidas e aplicação automática Rende Fácil).` : 'Nada para conciliar sozinho agora.'); void load() }}><Sparkles className="size-4" /> Conciliar automáticos</button>}
        {!readOnly && receivables.length > 0 && <button className="btn-outline" onClick={async () => { const { data } = await supabase.rpc('fin_auto_link_receipts', { _account: account }); setMsg(data ? `${data} pagamento(s) de consulta reconhecido(s) e baixado(s).` : 'Nenhum pagamento de consulta reconhecido automaticamente. Use os botões verdes em cada entrada.'); void load() }}><Sparkles className="size-4" /> Reconhecer pagamentos de consultas</button>}
      </div>
      {msg && <Alert kind="success">{msg}</Alert>}
      <div className="flex gap-1 rounded-xl bg-stone-100 p-1 text-sm dark:bg-stone-800">
        {(['pendente', 'conciliado', 'ignorado', 'arquivos'] as const).map((v) => <button key={v} onClick={() => setView(v)} className={`flex-1 rounded-lg py-1.5 font-medium ${view === v ? 'bg-white shadow-sm dark:bg-stone-900' : 'text-stone-500'}`}>{v === 'pendente' ? 'A conciliar' : v === 'conciliado' ? 'Conciliados' : v === 'ignorado' ? 'Ignorados' : 'Arquivos'}</button>)}
      </div>
      {view === 'pendente' && suggested.length > 1 && !readOnly && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-violet-50 p-3 text-sm dark:bg-violet-950/30">
          <Sparkles className="size-4 text-violet-600" /><span className="flex-1"><b>{suggested.length}</b> lançamento(s) com sugestão{(() => { const kw = suggested.filter((l) => ruleFor(l)?.source === 'palavra').length; return kw ? ` (${suggested.length - kw} aprendida(s), ${kw} pelo tipo de estabelecimento — confira antes)` : ' aprendida' })()}.</span>
          <button className="btn-primary !px-3 !py-1.5" disabled={bulk} onClick={() => void acceptAll()}>{bulk ? <Spinner /> : <CheckCheck className="size-4" />} Aceitar todas</button>
        </div>
      )}
      {ready.length > 0 && !readOnly && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-2xl border border-brand-200 bg-brand-50 p-3 text-sm shadow-sm dark:border-brand-900 dark:bg-brand-900/30">
          <Check className="size-4 text-brand-700" /><span className="flex-1"><b>{ready.length}</b> linha(s) com categoria escolhida (já salvas como rascunho).</span>
          <button className="btn-primary !px-3 !py-1.5" disabled={filling} onClick={() => void reconcileFilled()}>{filling ? <Spinner /> : <CheckCheck className="size-4" />} Conciliar todas preenchidas</button>
        </div>
      )}
      {view !== 'arquivos' && (lines?.length ?? 0) > 5 && (
        <div className="relative"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" /><input className="input pl-9" placeholder="Buscar por descrição, valor, categoria ou projeto…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      )}
      {view === 'arquivos' ? <ImportsList account={account} onMoved={(m, to) => { setMsg(m); void reload(); setAccount(to); setView('conciliado') }} /> : lines === null ? <Spinner className="size-6" /> : lines.length === 0 ? (
        <p className="text-sm text-stone-500">{view === 'pendente' ? 'Nada a conciliar nesta conta. Importe um extrato para começar.' : 'Nada aqui.'}</p>
      ) : view === 'pendente' && !readOnly ? (
        <ul className="space-y-2">{shown.map((l) => <LineRow key={l.id + (ruleFor(l)?.id ?? '')} l={l} rule={ruleFor(l)} receivables={receivables} open={openItems} onDone={() => void load()} onDraft={(id, c) => setDrafts((m) => new Map(m).set(id, c))} />)}</ul>
      ) : (
        <ul className="divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white text-sm dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
          {shown.map((l) => (
            <li key={l.id} className="flex items-start gap-2 px-3 py-2">
              <span className="w-[4.6rem] shrink-0 pt-0.5 text-xs tabular-nums text-stone-500">{br(l.posted_on)}</span>
              <span className="min-w-0 flex-1">
                <span className="block break-words leading-snug">{l.description}</span>
                {view === 'conciliado' && <span className="mt-0.5 flex flex-wrap gap-1">{tags(l).map((t, i) => <span key={i} className={`rounded-md px-1.5 py-0.5 text-[11px] ${t.kind === 'cat' ? 'bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300' : 'bg-brand-50 text-brand-800 dark:bg-brand-900/40 dark:text-brand-200'}`}>{t.label}</span>)}</span>}
              </span>
              <span className={`shrink-0 tabular-nums ${l.amount_cents < 0 ? 'text-red-600' : 'text-emerald-600'}`}>{money(l.amount_cents)}</span>
              {!readOnly && view === 'conciliado' && <button className="btn-ghost shrink-0 !p-1.5" onClick={() => void undo(l)} aria-label="Desfazer" title="Desfazer"><Undo2 className="size-4" /></button>}
              {!readOnly && view === 'ignorado' && <button className="btn-ghost shrink-0 !p-1.5" onClick={() => void restore(l)} aria-label="Voltar para a conciliar" title="Voltar para a conciliar"><RotateCcw className="size-4" /></button>}
            </li>
          ))}
        </ul>
      )}
      {rules.length > 0 && view === 'pendente' && <p className="text-xs text-stone-500">{rules.length} regra(s) aprendida(s). Veja e edite em <b>Contas e categorias</b>.</p>}
      {importing && <ImportDialog accountId={account} onClose={() => setImporting(false)} onDone={(m, id) => { setImporting(false); setMsg(m); setView('pendente'); if (id !== account) setAccount(id); else void load() }} />}
    </div>
  )
}

