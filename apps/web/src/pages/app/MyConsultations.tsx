import { CalendarCheck, Check, Copy, CreditCard, Receipt, Ticket, Video, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, EmptyState, PageHeader, Spinner } from '../../components/ui'
import { errorMessage, supabase } from '../../lib/supabase'
import { money } from '../../modules/config'
import { useCountUp } from '../../modules/wellness/charts'

interface Appt {
  id: string; professional_id: string; professional_name: string; starts_at: string; duration_min: number; mode: 'presencial' | 'online'
  status: 'agendada' | 'realizada' | 'faltou'; billing_mode: 'avulso' | 'credito' | 'cartao'; price_cents: number | null
  payment_status: 'pendente' | 'pago' | 'isento' | 'credito'; paid_on: string | null; payment_request: 'pix' | 'boleto' | null; payment_info: string | null
  pix_key: string | null; pix_holder: string | null; instructions: string | null; client_confirmed_at: string | null
}
interface Balance { professional_id: string; professional_name: string; balance: number }
interface CreditRow { id: string; owner_id: string; kind: 'compra' | 'uso' | 'ajuste'; quantity: number; amount_cents: number | null; paid: boolean; created_at: string }

const when = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
const dateBR = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso))

function CopyButton({ text, label }: { text: string; label: string }) {
  const [ok, setOk] = useState(false)
  return (
    <button className="btn-outline !px-2.5 !py-1 text-xs" onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setOk(true); setTimeout(() => setOk(false), 1500) }) }}>
      {ok ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {ok ? 'Copiado' : label}
    </button>
  )
}

function Total({ cents }: { cents: number }) {
  const v = useCountUp(cents)
  return <span className="tabular-nums">{money(v)}</span>
}

const owes = (a: Appt) => a.payment_status === 'pendente' && a.billing_mode !== 'credito' && (a.status === 'realizada' || a.status === 'faltou') && (a.price_cents ?? 0) > 0

/** Paciente: consultas, quanto deve e créditos comprados. */
export function MyConsultationsPage() {
  const [rows, setRows] = useState<Appt[] | null>(null)
  const [balances, setBalances] = useState<Balance[]>([])
  const [credits, setCredits] = useState<CreditRow[]>([])
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      supabase.rpc('my_consultations'), supabase.rpc('my_credit_balances'),
      supabase.from('client_credits').select('id, owner_id, kind, quantity, amount_cents, paid, created_at').order('created_at', { ascending: false }).limit(200),
    ])
    setRows((a.data ?? []) as Appt[]); setBalances((b.data ?? []) as Balance[]); setCredits((c.data ?? []) as CreditRow[])
  }, [])
  useEffect(() => { void load() }, [load])

  const now = Date.now()
  const debt = useMemo(() => (rows ?? []).filter(owes), [rows])
  const unpaidPackages = credits.filter((c) => c.kind === 'compra' && !c.paid)
  const totalDebt = debt.reduce((s, a) => s + (a.price_cents ?? 0), 0) + unpaidPackages.reduce((s, c) => s + (c.amount_cents ?? 0), 0)
  const upcoming = (rows ?? []).filter((a) => a.status === 'agendada' && new Date(a.starts_at).getTime() + a.duration_min * 60_000 > now - 3600_000)
  const past = (rows ?? []).filter((a) => a.status !== 'agendada').reverse()
  const toConfirm = past.filter((a) => a.status === 'realizada' && !a.client_confirmed_at)

  async function cancel(a: Appt) {
    if (!confirm(`Cancelar a consulta de ${when(a.starts_at)} com ${a.professional_name}?`)) return
    const { error } = await supabase.rpc('client_cancel_appointment', { _id: a.id })
    if (error) setError(errorMessage(error)); else void load()
  }
  async function confirmDone(id: string) {
    const { error } = await supabase.rpc('confirm_appointment', { _id: id })
    if (error) setError(errorMessage(error)); else void load()
  }

  if (rows === null) return <Spinner className="size-6" />
  return (
    <div>
      <PageHeader title="Minhas consultas" subtitle="Consultas com seus profissionais, o que está em aberto e seus créditos." />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <div className={`card !p-4 ${totalDebt > 0 ? 'border-amber-300 dark:border-amber-800' : ''}`}>
          <div className="flex items-center gap-1.5 text-xs text-stone-500"><Receipt className="size-3.5" /> A pagar</div>
          <div className={`font-display text-2xl font-semibold ${totalDebt > 0 ? 'text-amber-600' : 'text-emerald-600'}`}><Total cents={totalDebt} /></div>
          <div className="text-[11px] text-stone-500">{totalDebt > 0 ? 'Até o profissional confirmar o recebimento' : 'Tudo em dia'}</div>
        </div>
        <div className="card !p-4">
          <div className="flex items-center gap-1.5 text-xs text-stone-500"><Ticket className="size-3.5" /> Créditos</div>
          <div className="font-display text-2xl font-semibold text-violet-600">{balances.reduce((s, b) => s + b.balance, 0)}</div>
          <div className="text-[11px] text-stone-500">consulta(s) pagas antecipadamente</div>
        </div>
        <div className="card !p-4">
          <div className="flex items-center gap-1.5 text-xs text-stone-500"><CalendarCheck className="size-3.5" /> Realizadas</div>
          <div className="font-display text-2xl font-semibold">{past.filter((a) => a.status === 'realizada').length}</div>
          <div className="text-[11px] text-stone-500">nos últimos 12 meses</div>
        </div>
      </div>

      {(debt.length > 0 || unpaidPackages.length > 0) && (
        <section className="card mb-6">
          <h3 className="mb-3 font-medium">Em aberto</h3>
          <ul className="space-y-3">
            {debt.map((a) => (
              <li key={a.id} className="rounded-2xl border border-amber-200 bg-amber-50/50 p-3 dark:border-amber-900 dark:bg-amber-950/20">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-stone-500">{when(a.starts_at)}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{a.professional_name}</span>
                  <span className="font-display text-lg font-semibold tabular-nums">{money(a.price_cents)}</span>
                </div>
                {a.status === 'faltou' && <div className="text-xs text-amber-700">Falta registrada pelo profissional.</div>}
                <div className="mt-2 space-y-1.5 text-sm">
                  {a.payment_request === 'boleto' && a.payment_info ? (
                    <div className="flex flex-wrap items-center gap-2">Boleto:
                      {/^https?:\/\//.test(a.payment_info) ? <a href={a.payment_info} target="_blank" rel="noreferrer" className="btn-primary !px-2.5 !py-1 text-xs">Abrir boleto</a> : <><code className="min-w-0 max-w-full truncate rounded bg-white px-1.5 py-0.5 text-xs dark:bg-stone-800">{a.payment_info}</code><CopyButton text={a.payment_info} label="Copiar linha" /></>}
                    </div>
                  ) : a.pix_key ? (
                    <div className="flex flex-wrap items-center gap-2">Pix{a.pix_holder ? ` (${a.pix_holder})` : ''}: <code className="rounded bg-white px-1.5 py-0.5 text-xs dark:bg-stone-800">{a.pix_key}</code><CopyButton text={a.pix_key} label="Copiar chave" /></div>
                  ) : <div className="text-stone-500">Combine a forma de pagamento com o profissional.</div>}
                  {a.instructions && <div className="text-xs text-stone-500">{a.instructions}</div>}
                </div>
              </li>
            ))}
            {unpaidPackages.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50/50 p-3 text-sm dark:border-amber-900 dark:bg-amber-950/20">
                <span className="text-stone-500">{dateBR(c.created_at)}</span>
                <span className="flex-1">Pacote de {c.quantity} consulta(s) · {balances.find((b) => b.professional_id === c.owner_id)?.professional_name ?? 'Profissional'}</span>
                <b className="tabular-nums">{money(c.amount_cents)}</b>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11px] text-stone-500">Depois de pagar, o valor sai daqui quando o profissional der baixa.</p>
        </section>
      )}

      {balances.length > 0 && (
        <section className="card mb-6">
          <h3 className="mb-2 font-medium">Seus créditos</h3>
          <ul className="space-y-2 text-sm">
            {balances.map((b) => (
              <li key={b.professional_id} className="flex items-center gap-2">
                <span className="flex-1">{b.professional_name}</span>
                <span className={`badge ${b.balance > 0 ? 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'}`}>{b.balance} consulta(s)</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-stone-500">Cada consulta realizada usa 1 crédito. Para comprar mais, fale com o profissional.</p>
        </section>
      )}

      <section className="mb-6">
        <h3 className="mb-2 font-medium">Próximas consultas</h3>
        <p className="mb-2 rounded-xl bg-stone-100 px-3 py-2 text-xs text-stone-600 dark:bg-stone-800 dark:text-stone-300">📌 Você pode cancelar pelo app até <b>24 horas antes</b>. Depois disso, a consulta é cobrada. Tolerância de <b>10 minutos</b> de atraso.</p>
        {upcoming.length === 0 ? <p className="text-sm text-stone-500">Nenhuma consulta marcada.</p> : (
          <ul className="space-y-2">
            {upcoming.map((a) => {
              const open = new Date(a.starts_at).getTime() - 15 * 60_000 <= now
              return (
                <li key={a.id} className="card flex flex-wrap items-center gap-2 !p-3 text-sm">
                  <span className="w-36 tabular-nums text-stone-500">{when(a.starts_at)}</span>
                  <span className="min-w-0 flex-1 truncate">{a.professional_name}</span>
                  {a.billing_mode === 'credito' && <span className="badge bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300">crédito</span>}
                  {a.billing_mode !== 'credito' && a.price_cents != null && <span className="text-xs tabular-nums text-stone-500">{money(a.price_cents)}</span>}
                  {a.mode === 'online' ? (open ? <Link to={`/app/consulta/${a.id}`} className="btn-primary !px-3 !py-1.5"><Video className="size-4" /> Entrar</Link> : <span className="badge bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300"><Video className="size-3" /> Online</span>)
                    : <span className="badge bg-stone-100 text-stone-600 dark:bg-stone-800">Presencial</span>}
                  {new Date(a.starts_at).getTime() - now >= 24 * 3600_000
                    ? <button className="btn-ghost !px-2.5 !py-1 text-xs text-rose-700" onClick={() => void cancel(a)}><X className="size-3.5" /> Cancelar</button>
                    : new Date(a.starts_at).getTime() > now && <span className="w-full text-[11px] text-amber-700">Menos de 24h: não dá mais para cancelar pelo app (a consulta é cobrada). Fale com o profissional.</span>}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section>
        <h3 className="mb-2 font-medium">Histórico</h3>
        {past.length === 0 ? <EmptyState icon={CalendarCheck} title="Nenhuma consulta realizada ainda" /> : (
          <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
            {past.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
                <span className="w-36 tabular-nums text-stone-500">{when(a.starts_at)}</span>
                <span className="min-w-0 flex-1 truncate">{a.professional_name}{a.status === 'faltou' && <span className="ml-1 text-xs text-amber-600">(falta)</span>}</span>
                {a.billing_mode === 'credito' ? <span className="badge bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300">1 crédito</span>
                  : a.payment_status === 'pago' ? <span className="badge bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">Pago {money(a.price_cents)}</span>
                    : a.payment_status === 'isento' ? <span className="badge bg-stone-100 text-stone-600 dark:bg-stone-800">Sem cobrança</span>
                      : owes(a) ? <span className="badge bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">A pagar {money(a.price_cents)}</span> : null}
                {a.status === 'realizada' && (a.client_confirmed_at
                  ? <span className="text-xs text-emerald-600"><Check className="inline size-3.5" /> confirmada</span>
                  : <button className="btn-outline !px-2.5 !py-1 text-xs" onClick={() => void confirmDone(a.id)}><Check className="size-3.5" /> Confirmar que aconteceu</button>)}
              </li>
            ))}
          </ul>
        )}
        {toConfirm.length > 0 && <p className="mt-2 text-[11px] text-stone-500">Confirmar ajuda o profissional a fechar o atendimento.</p>}
        <p className="mt-4 flex items-center gap-1.5 text-[11px] text-stone-500"><CreditCard className="size-3.5" /> Pagamento por cartão direto no app: em construção.</p>
      </section>
    </div>
  )
}
