import { BadgeCheck, CircleDashed, CreditCard, LayoutGrid, ScrollText, Search, ShieldPlus, UserPlus, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { Alert, EmptyState, PageHeader, Spinner, Stat } from '../../components/ui'
import { formatDate, formatDateTime, roleLabel } from '../../lib/format'
import { callFunction, errorMessage, supabase } from '../../lib/supabase'
import { AccessLink, AccessLinkButton, ProPlanPicker, SetPasswordButton } from '../../components/plans'
import { STATUS_LABEL, type AdminUser, type AuditLog, type Module, type Plan, type SubscriptionStatus } from '../../lib/types'

export function AdminDashboardPage() {
  const [stats, setStats] = useState<Record<string, number> | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    supabase.rpc('admin_stats').then(({ data, error }) => error ? setError(errorMessage(error)) : setStats(data as Record<string, number>))
  }, [])
  return (
    <div>
      <PageHeader title="Indicadores" subtitle="Dados cadastrais e operacionais. O administrador não tem acesso a conteúdo clínico ou pessoal." />
      {error && <Alert>{error}</Alert>}
      {!stats ? <Spinner className="size-6" /> : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Stat label="Usuários" value={stats.usuarios} to="/admin/usuarios" />
          <Stat label="Novos (7 dias)" value={stats.novos_7_dias} to="/admin/usuarios?filtro=novos" />
          <Stat label="Profissionais" value={stats.profissionais} to="/admin/usuarios?filtro=profissionais" />
          <Stat label="Aguardando aprovação" value={stats.profissionais_pendentes} to="/admin/usuarios?filtro=aprovacao" />
          <Stat label="Vínculos ativos" value={stats.vinculos_ativos} to="/admin/vinculos" />
          <Stat label="Autorizações ativas" value={stats.consentimentos_ativos} to="/admin/vinculos" />
          <Stat label="Mensagens no mês" value={stats.mensagens_mes ?? 0} hint="Só a contagem; o conteúdo é privado" to="/admin/catalogo" />
          <Stat label="Falhas no mês" value={stats.mensagens_falha_mes ?? 0} to="/admin/integracoes" />
        </div>
      )}
      <p className="mt-6 text-sm text-stone-500">Toque num quadro para ver o detalhe.</p>
    </div>
  )
}

function SubscriptionEditor({ user, onClose, onSaved }: { user: AdminUser; onClose: () => void; onSaved: () => void }) {
  const isPro = user.roles.includes('professional') || (user.plan_key ?? '').startsWith('pro_')
  const [kind, setKind] = useState<'individual' | 'professional'>(isPro ? 'professional' : 'individual')
  const [planKey, setPlanKey] = useState(user.plan_key?.startsWith('pro_') ? user.plan_key : 'pro_10')
  const [mods, setMods] = useState<string[]>(user.pro_modules ?? [])
  const [status, setStatus] = useState<SubscriptionStatus>(user.subscription_status === 'canceled' || !user.subscription_status ? 'active' : user.subscription_status)
  const [seats, setSeats] = useState(user.seats && user.plan_key?.startsWith('pro_') ? String(user.seats) : '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function save(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const { error } = await supabase.rpc('admin_set_subscription', {
      _user: user.id, _plan_key: kind === 'professional' ? planKey : 'individual', _status: status,
      _pro_modules: kind === 'professional' ? mods : [], _seats: kind === 'professional' && seats ? Number(seats) : null,
      _notes: user.subscription_source === 'payment' && status === 'active' ? 'Ativado pelo admin' : null,
    })
    setBusy(false)
    if (error) return setError(errorMessage(error))
    onSaved()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <form onSubmit={save} onClick={(e) => e.stopPropagation()} className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl dark:bg-stone-900">
        <div className="mb-4 flex items-center justify-between">
          <div><h2 className="font-display text-xl font-semibold">Plano de {user.full_name ?? user.email}</h2><p className="text-xs text-stone-500">{user.email}</p></div>
          <button type="button" className="btn-ghost !p-2" onClick={onClose} aria-label="Fechar"><X className="size-5" /></button>
        </div>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {(['individual', 'professional'] as const).map((k) => (
              <button type="button" key={k} onClick={() => setKind(k)} className={`rounded-xl border px-3 py-2 text-sm font-medium ${kind === k ? 'border-brand-600 bg-brand-50 dark:bg-brand-900/30' : 'border-stone-300 dark:border-stone-700'}`}>
                {k === 'individual' ? 'Usuário final' : 'Profissional'}
              </button>
            ))}
          </div>
          {kind === 'professional' && (
            <>
              <ProPlanPicker planKey={planKey} setPlanKey={setPlanKey} selected={mods} setSelected={setMods} />
              <div><label className="label" htmlFor="seats">Vagas personalizadas (opcional)</label><input id="seats" className="input" inputMode="numeric" value={seats} onChange={(e) => setSeats(e.target.value.replace(/\D/g, ''))} placeholder="Usa o padrão do plano" /></div>
            </>
          )}
          <div>
            <label className="label" htmlFor="st">Situação</label>
            <select id="st" className="input" value={status} onChange={(e) => setStatus(e.target.value as SubscriptionStatus)}>
              {(Object.keys(STATUS_LABEL) as SubscriptionStatus[]).map((k) => <option key={k} value={k}>{STATUS_LABEL[k]}</option>)}
            </select>
            <p className="mt-1 text-xs text-stone-500">"Ativa" pelo admin funciona como cortesia, sem cobrança.</p>
          </div>
          {error && <Alert>{error}</Alert>}
          <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner />} Salvar plano</button>
        </div>
      </form>
    </div>
  )
}

function CreateUserModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [kind, setKind] = useState<'user' | 'professional'>('user')
  const [planKey, setPlanKey] = useState('pro_10')
  const [mods, setMods] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [link, setLink] = useState('')
  const [howAccess, setHowAccess] = useState<'senha' | 'link'>('senha')
  const [password, setPassword] = useState('')
  const [done, setDone] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const { data, error } = await callFunction<{ action_link: string }>('manage-users', {
      mode: 'admin', email, full_name: name, account_type: kind, plan_key: planKey, pro_modules: mods, password: howAccess === 'senha' ? password : undefined,
    })
    setBusy(false)
    if (error || !data) return setError(error ?? 'Falha ao criar conta')
    if (data.action_link) setLink(data.action_link); else setDone(true)
    onCreated()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl dark:bg-stone-900">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold">Criar usuário (cortesia)</h2>
          <button type="button" className="btn-ghost !p-2" onClick={onClose} aria-label="Fechar"><X className="size-5" /></button>
        </div>
        {done ? (
          <div className="space-y-3 text-sm">
            <Alert kind="success">Conta criada e pronta. {name.split(' ')[0]} já pode entrar com o e-mail <b>{email}</b> e a senha que você definiu.</Alert>
            <p className="text-xs text-stone-500">Envie a senha por um canal seguro. A pessoa pode trocar depois em Configurações → Alterar senha.</p>
            <button type="button" className="btn-primary w-full" onClick={onClose}>Fechar</button>
          </div>
        ) : link ? <AccessLink link={link} name={name} /> : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {(['user', 'professional'] as const).map((k) => (
                <button type="button" key={k} onClick={() => setKind(k)} className={`rounded-xl border px-3 py-2 text-sm font-medium ${kind === k ? 'border-brand-600 bg-brand-50 dark:bg-brand-900/30' : 'border-stone-300 dark:border-stone-700'}`}>
                  {k === 'user' ? 'Usuário final' : 'Profissional da saúde'}
                </button>
              ))}
            </div>
            <div><label className="label" htmlFor="nm">Nome completo</label><input id="nm" className="input" value={name} onChange={(e) => setName(e.target.value)} required /></div>
            <div><label className="label" htmlFor="em">E-mail</label><input id="em" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
            {kind === 'professional' && <ProPlanPicker planKey={planKey} setPlanKey={setPlanKey} selected={mods} setSelected={setMods} />}
            <div>
              <span className="label">Como a pessoa vai entrar</span>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setHowAccess('senha')} className={`rounded-xl border px-3 py-2 text-sm ${howAccess === 'senha' ? 'border-brand-600 bg-brand-50 font-medium dark:bg-brand-900/30' : 'border-stone-300 dark:border-stone-700'}`}>Eu defino a senha agora</button>
                <button type="button" onClick={() => setHowAccess('link')} className={`rounded-xl border px-3 py-2 text-sm ${howAccess === 'link' ? 'border-brand-600 bg-brand-50 font-medium dark:bg-brand-900/30' : 'border-stone-300 dark:border-stone-700'}`}>Ela cria por um link</button>
              </div>
            </div>
            {howAccess === 'senha' && <div><label className="label" htmlFor="pw">Senha inicial</label><input id="pw" type="text" autoComplete="new-password" className="input" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="8+ caracteres, letras e números" /></div>}
            <p className="text-xs text-stone-500">A conta já nasce ativa, sem cobrança.{howAccess === 'link' ? ' Você recebe um link de primeiro acesso para enviar à pessoa.' : ' A pessoa entra direto com e-mail e senha.'}</p>
            {error && <Alert>{error}</Alert>}
            <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner />} Criar conta</button>
          </div>
        )}
      </form>
    </div>
  )
}

interface UserModuleRow { module_key: string; name: string; in_plan: boolean; override: boolean | null; enabled: boolean; is_pro: boolean; pro_allowed: boolean }

/** Admin liga/desliga módulos de um usuário (por cima do plano) e o que o profissional pode atender. */
function UserModulesEditor({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const [rows, setRows] = useState<UserModuleRow[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const load = useCallback(() => supabase.rpc('admin_user_modules', { _user: user.id }).then(({ data, error }) => error ? setError(errorMessage(error)) : setRows(data as UserModuleRow[])), [user.id])
  useEffect(() => { void load() }, [load])

  async function setMode(m: UserModuleRow, mode: 'plano' | 'liberado' | 'bloqueado') {
    setBusy(m.module_key); setError('')
    const { error } = await supabase.rpc('admin_set_user_module', { _user: user.id, _module: m.module_key, _mode: mode })
    setBusy(null)
    if (error) return setError(errorMessage(error))
    void load()
  }
  async function setPro(m: UserModuleRow, allowed: boolean) {
    setBusy(m.module_key); setError('')
    const { error } = await supabase.rpc('admin_set_pro_module', { _user: user.id, _module: m.module_key, _allowed: allowed })
    setBusy(null)
    if (error) return setError(errorMessage(error))
    void load()
  }
  const isPro = rows?.[0]?.is_pro ?? false
  const shown = (rows ?? []).filter((r) => r.name.toLowerCase().includes(q.toLowerCase()))
  const mode = (r: UserModuleRow) => (r.override == null ? 'plano' : r.override ? 'liberado' : 'bloqueado')
  const OPTS = [['plano', 'Plano'], ['liberado', 'Liberar'], ['bloqueado', 'Bloquear']] as const

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl dark:bg-stone-900">
        <div className="mb-3 flex items-center justify-between">
          <div><h2 className="font-display text-xl font-semibold">Módulos de {user.full_name ?? user.email}</h2><p className="text-xs text-stone-500">{user.email}</p></div>
          <button type="button" className="btn-ghost !p-2" onClick={onClose} aria-label="Fechar"><X className="size-5" /></button>
        </div>
        <p className="mb-3 text-sm text-stone-500"><b>Plano</b> = segue o que o plano dá. <b>Liberar</b> ou <b>Bloquear</b> vale por cima do plano, mesmo se o plano mudar.{isPro && <> Em <b>Atende</b> você escolhe com quais módulos o profissional pode trabalhar com os clientes.</>}</p>
        {error && <div className="mb-3"><Alert>{error}</Alert></div>}
        {(rows?.length ?? 0) > 8 && (
          <div className="relative mb-3"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" /><input className="input pl-9" placeholder="Buscar módulo" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        )}
        {!rows ? <Spinner className="size-6" /> : (
          <ul className="space-y-2">
            {shown.map((r) => (
              <li key={r.module_key} className="rounded-2xl border-2 border-stone-200 p-3 dark:border-stone-700">
                <div className="mb-2 flex items-center gap-2">
                  <span className="flex-1 font-medium">{r.name}</span>
                  {busy === r.module_key ? <Spinner /> : (
                    <span className={`badge ${r.enabled ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-100 text-stone-500'}`}>{r.enabled ? 'Ligado' : 'Desligado'}</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex rounded-xl bg-stone-100 p-0.5 text-xs dark:bg-stone-800">
                    {OPTS.map(([k, l]) => (
                      <button key={k} disabled={!!busy} onClick={() => void setMode(r, k)}
                        className={`rounded-lg px-2.5 py-1 font-medium ${mode(r) === k ? (k === 'bloqueado' ? 'bg-rose-500 text-white' : k === 'liberado' ? 'bg-emerald-600 text-white' : 'bg-white shadow-sm dark:bg-stone-950') : 'text-stone-600 dark:text-stone-400'}`}>{l}</button>
                    ))}
                  </div>
                  <span className="text-[11px] text-stone-500">{r.in_plan ? 'está no plano' : 'fora do plano'}</span>
                  {r.is_pro && (
                    <label className="ml-auto flex items-center gap-1.5 text-xs font-medium">
                      <input type="checkbox" className="size-4 accent-brand-600" checked={r.pro_allowed} disabled={!!busy} onChange={(e) => void setPro(r, e.target.checked)} /> Atende
                    </label>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

export function AdminUsersPage() {
  const { session } = useAuth()
  const [users, setUsers] = useState<AdminUser[] | null>(null)
  const [q, setQ] = useState('')
  const [params, setParams] = useSearchParams()
  const filtro = params.get('filtro') ?? ''
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<AdminUser | null>(null)
  const [modulesOf, setModulesOf] = useState<AdminUser | null>(null)
  const [creating, setCreating] = useState(false)
  const load = useCallback(() => supabase.rpc('admin_list_users').then(({ data, error }) => error ? setError(errorMessage(error)) : setUsers(data as AdminUser[])), [])
  useEffect(() => { void load() }, [load])

  const filtered = useMemo(() => {
    const week = Date.now() - 7 * 86400000
    return (users ?? []).filter((u) => `${u.full_name} ${u.email}`.toLowerCase().includes(q.toLowerCase()))
      .filter((u) => filtro === 'novos' ? new Date(u.created_at).getTime() >= week
        : filtro === 'profissionais' ? u.roles.includes('professional')
        : filtro === 'aprovacao' ? u.roles.includes('professional') && !u.professional_approved : true)
  }, [users, q, filtro])
  const FILTROS = [['', 'Todos'], ['novos', 'Novos (7 dias)'], ['profissionais', 'Profissionais'], ['aprovacao', 'Aguardando aprovação']] as const

  async function run(p: PromiseLike<{ error: unknown }>) {
    setError('')
    const { error } = await p
    if (error) setError(errorMessage(error))
    void load()
  }

  const statusTone = (s: SubscriptionStatus | null) => s === 'active' ? 'bg-brand-100 text-brand-800 dark:bg-brand-900 dark:text-brand-200' : s === 'pending_payment' || s === 'past_due' ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' : 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-400'
  const sourceLabel = { payment: 'pagamento', admin: 'cortesia', professional: 'via profissional' } as const

  return (
    <div>
      <PageHeader title="Usuários" subtitle="Crie contas, ative planos e aprove profissionais. Toda ação fica na auditoria."
        actions={<button className="btn-primary" onClick={() => setCreating(true)}><UserPlus className="size-4" /> Criar usuário</button>} />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      <div className="relative mb-4 max-w-sm">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
        <input className="input pl-9" placeholder="Buscar por nome ou e-mail" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {FILTROS.map(([k, l]) => (
          <button key={k} onClick={() => setParams(k ? { filtro: k } : {}, { replace: true })}
            className={`rounded-full border px-3 py-1 text-xs font-medium ${filtro === k ? 'border-brand-600 bg-brand-50 text-brand-800 dark:bg-brand-900/30 dark:text-brand-200' : 'border-stone-300 dark:border-stone-700'}`}>{l}</button>
        ))}
      </div>
      {!users ? <Spinner className="size-6" /> : (
        <div className="space-y-2">
          {filtered.map((u) => {
            const isPro = u.roles.includes('professional')
            const isAdmin = u.roles.includes('admin')
            return (
              <div key={u.id} className="card !p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium">{u.full_name ?? '—'}</div>
                    <div className="truncate text-xs text-stone-500">{u.email} · desde {formatDate(u.created_at)}{u.last_sign_in_at ? '' : ' · nunca entrou'}</div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {u.roles.filter((r) => r !== 'user').map((r) => <span key={r} className="badge bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300">{roleLabel[r]}</span>)}
                    {isPro && !u.professional_approved && <span className="badge bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">registro a verificar</span>}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                  {u.plan_name ? (
                    <>
                      <span className="font-medium">Plano {u.plan_name}</span>
                      <span className={`badge ${statusTone(u.subscription_status)}`}>{u.subscription_status ? STATUS_LABEL[u.subscription_status] : ''}</span>
                      {u.subscription_source && <span className="text-xs text-stone-500">{sourceLabel[u.subscription_source]}</span>}
                      {u.plan_key?.startsWith('pro_') && <span className="text-xs text-stone-500">· {u.seats_used}/{u.seats} clientes · {(u.pro_modules ?? []).length} módulo(s)</span>}
                    </>
                  ) : <span className="text-stone-500">Sem plano</span>}
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {u.subscription_status !== 'active' && u.plan_key && (
                    <button className="btn-primary !px-2.5 !py-1.5 text-xs" onClick={() => void run(supabase.rpc('admin_set_subscription', { _user: u.id, _plan_key: u.plan_key!, _status: 'active', _pro_modules: u.pro_modules ?? [], _seats: null, _notes: 'Ativado pelo admin' }))}>
                      <BadgeCheck className="size-3.5" /> Ativar (cortesia)
                    </button>
                  )}
                  <button className="btn-outline !px-2.5 !py-1.5 text-xs" onClick={() => setEditing(u)}><CreditCard className="size-3.5" /> {u.plan_key ? 'Editar plano' : 'Dar plano'}</button>
                  <button className="btn-outline !px-2.5 !py-1.5 text-xs" onClick={() => setModulesOf(u)}><LayoutGrid className="size-3.5" /> Módulos</button>
                  <AccessLinkButton userId={u.id} name={u.full_name ?? u.email} reset={Boolean(u.last_sign_in_at)} />
                  {!u.last_sign_in_at && <SetPasswordButton userId={u.id} name={u.full_name ?? u.email} />}
                  {isPro && (u.professional_approved
                    ? <button className="btn-ghost !px-2.5 !py-1.5 text-xs" onClick={() => void run(supabase.rpc('admin_approve_professional', { _user: u.id, _approve: false }))}><CircleDashed className="size-3.5" /> Suspender registro</button>
                    : <button className="btn-outline !px-2.5 !py-1.5 text-xs" onClick={() => void run(supabase.rpc('admin_approve_professional', { _user: u.id, _approve: true }))}><BadgeCheck className="size-3.5" /> Aprovar registro</button>)}
                  {!isAdmin && <button className="btn-ghost !px-2.5 !py-1.5 text-xs" onClick={() => confirm(`Tornar ${u.email} administrador?`) && void run(supabase.rpc('admin_set_role', { _user: u.id, _role: 'admin', _grant: true }))}><ShieldPlus className="size-3.5" /> Admin</button>}
                  {isAdmin && u.id !== session!.user.id && <button className="btn-danger !px-2.5 !py-1.5 text-xs" onClick={() => confirm(`Remover acesso de admin de ${u.email}?`) && void run(supabase.rpc('admin_set_role', { _user: u.id, _role: 'admin', _grant: false }))}>Remover admin</button>}
                </div>
              </div>
            )
          })}
        </div>
      )}
      {modulesOf && <UserModulesEditor user={modulesOf} onClose={() => { setModulesOf(null); void load() }} />}
      {editing && <SubscriptionEditor user={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load() }} />}
      {creating && <CreateUserModal onClose={() => setCreating(false)} onCreated={() => void load()} />}
    </div>
  )
}

export function AdminCatalogPage() {
  const [modules, setModules] = useState<Module[]>([])
  const [plans, setPlans] = useState<Plan[]>([])
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null)
  const load = useCallback(async () => {
    const [m, p] = await Promise.all([
      supabase.from('modules').select('*').order('sort_order'),
      supabase.from('plans').select('*').eq('is_active', true).order('sort_order'),
    ])
    setModules((m.data ?? []) as Module[]); setPlans((p.data ?? []) as Plan[])
  }, [])
  useEffect(() => { void load() }, [load])

  const toCents = (v: string) => (v.trim() === '' ? null : Math.round(Number(v.replace(/\./g, '').replace(',', '.')) * 100))
  const fromCents = (c: number | null | undefined) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ','))

  async function savePlan(p: Plan, field: 'price_monthly_cents' | 'clientes' | 'mensagens_ia_mes', raw: string) {
    setMsg(null)
    const patch = field === 'price_monthly_cents'
      ? { price_monthly_cents: toCents(raw) }
      : { limits: { ...p.limits, [field]: raw.trim() === '' ? undefined : Number(raw) } }
    const { error } = await supabase.from('plans').update(patch).eq('id', p.id)
    if (error) return setMsg({ kind: 'error', text: errorMessage(error) })
    setMsg({ kind: 'success', text: 'Salvo.' }); void load()
  }
  async function saveModule(m: Module, raw: string) {
    setMsg(null)
    const { error } = await supabase.from('modules').update({ pro_addon_price_cents: toCents(raw) }).eq('key', m.key)
    if (error) return setMsg({ kind: 'error', text: errorMessage(error) })
    setMsg({ kind: 'success', text: 'Salvo.' }); void load()
  }

  return (
    <div className="space-y-8">
      <PageHeader title="Planos e preços" subtitle="Valores mensais em R$. Deixe em branco o que ainda não foi definido. Ficam valendo para novas cobranças quando o pagamento online for ligado." />
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <section>
        <h2 className="mb-3 font-display text-lg font-semibold">Planos</h2>
        <div className="space-y-2">
          {plans.map((p) => (
            <div key={p.id} className="card grid gap-3 !p-4 sm:grid-cols-4 sm:items-end">
              <div><div className="font-medium">{p.name}</div><div className="text-xs text-stone-500">{p.audience === 'individual' ? 'Usuário final · 8 módulos' : 'Profissional'}</div></div>
              <div><label className="label text-xs">Preço/mês (R$)</label><input className="input" inputMode="decimal" defaultValue={fromCents(p.price_monthly_cents)} onBlur={(e) => void savePlan(p, 'price_monthly_cents', e.target.value)} placeholder="a definir" /></div>
              {p.audience === 'professional'
                ? <div><label className="label text-xs">Nº de clientes</label><input className="input" inputMode="numeric" defaultValue={p.limits?.clientes ?? ''} onBlur={(e) => void savePlan(p, 'clientes', e.target.value)} /></div>
                : <div />}
              <div><label className="label text-xs">Mensagens IA/mês</label><input className="input" inputMode="numeric" defaultValue={p.limits?.mensagens_ia_mes ?? ''} onBlur={(e) => void savePlan(p, 'mensagens_ia_mes', e.target.value)} /></div>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h2 className="mb-1 font-display text-lg font-semibold">Módulos de gestão do profissional</h2>
        <p className="mb-3 text-sm text-stone-500">Valor somado ao plano do profissional para cada módulo que ele quiser gerenciar nos clientes.</p>
        <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
          {modules.map((m) => (
            <div key={m.key} className="flex items-center gap-3 border-b border-stone-100 px-4 py-2.5 last:border-0 dark:border-stone-800">
              <div className="flex-1"><div className="font-medium">{m.name}</div>{m.is_sensitive && <div className="text-xs text-stone-500">Dado sensível (LGPD)</div>}</div>
              <span className="text-sm text-stone-500">+ R$</span>
              <input className="input !w-28" inputMode="decimal" defaultValue={fromCents(m.pro_addon_price_cents)} onBlur={(e) => void saveModule(m, e.target.value)} placeholder="a definir" />
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

/** Mensagens enviadas pelo WhatsApp no mês: a Meta dá 1.000 de atendimento grátis por número. */
function WhatsappUsage() {
  type MetaInfo = { cobradas: number; gratis: number; sem_info: number; tipos: string[] }
  const [u, setU] = useState<{ reaction: number; text: number; template: number; total: number; meta?: Record<string, MetaInfo> } | null>(null)
  useEffect(() => { void supabase.rpc('admin_whatsapp_usage').then(({ data }) => setU(data as typeof u)) }, [])
  if (!u) return null
  const FREE = 1000
  const pct = Math.min(100, (u.total / FREE) * 100)
  const warn = u.total >= 800 || u.reaction >= 800
  return (
    <div className={`card mb-4 ${warn ? 'border-amber-300 dark:border-amber-800' : ''}`}>
      <div className="mb-1 flex items-baseline justify-between"><div className="font-medium">WhatsApp — mensagens enviadas neste mês</div><span className="text-xs text-stone-500">1.000 grátis por mês</span></div>
      <div className="h-2.5 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800"><div className={`h-full ${warn ? 'bg-amber-500' : 'bg-brand-600'}`} style={{ width: `${pct}%` }} /></div>
      <div className="mt-2 grid grid-cols-3 gap-2 text-sm">
        <div><div className="text-xs text-stone-500">Reações ✅/📥</div><b className="tabular-nums">{u.reaction}</b></div>
        <div><div className="text-xs text-stone-500">Textos e botões</div><b className="tabular-nums">{u.text}</b></div>
        <div><div className="text-xs text-stone-500">Avisos (modelos)</div><b className="tabular-nums">{u.template}</b></div>
      </div>
      <div className="mt-3 rounded-xl bg-stone-100 p-2 text-xs dark:bg-stone-800">
        <div className="mb-1 font-semibold">O que a Meta informou que cobrou (dado oficial, vem em cada envio)</div>
        {(['reaction', 'text', 'interactive', 'template'] as const).map((k) => {
          const m = u.meta?.[k]
          if (!m) return null
          const label = { reaction: 'Reações', text: 'Textos', interactive: 'Botões', template: 'Avisos' }[k]
          return <div key={k} className="tabular-nums">{label}: <b className="text-rose-700 dark:text-rose-300">{m.cobradas} cobradas</b> · <b className="text-emerald-700 dark:text-emerald-300">{m.gratis} grátis</b>{m.sem_info > 0 && <> · {m.sem_info} sem informação</>}{m.tipos.length > 0 && <span className="text-stone-500"> ({m.tipos.join(', ')})</span>}</div>
        })}
        {!u.meta || Object.keys(u.meta).length === 0 ? <div className="text-stone-500">Ainda sem envios neste mês.</div> : null}
        <div className="mt-1 text-stone-500">Envios antigos (antes de 01/12) aparecem como "sem informação". Dentro das 1.000 grátis do mês, a Meta pode marcar tudo como grátis: a resposta definitiva vem quando o número passar de 1.000 no mês (ou pelo tipo informado entre parênteses).</div>
      </div>
      {warn && <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">Perto do limite grátis. Confira no WhatsApp Manager (Faturamento) se as reações estão sendo cobradas.</p>}
    </div>
  )
}

export function AdminIntegrationsPage() {
  const items = [
    { name: 'Supabase (banco, login, arquivos)', status: 'Conectado', ok: true, note: 'Projeto em São Paulo (sa-east-1).' },
    { name: 'Login com Google', status: 'Não configurado', ok: false, note: 'Requer projeto no Google Cloud e ativação em Authentication › Providers.' },
    { name: 'WhatsApp Cloud API (Meta)', status: 'Conectado', ok: true, note: 'Número oficial (42) 3011-0110. Respostas no modo econômico (reação ✅/📥).' },
    { name: 'IA — Claude (Anthropic)', status: 'Função publicada', ok: true, note: 'Edge Function assistant-process. A chave ANTHROPIC_API_KEY fica só nos Secrets do Supabase; falhas aparecem nos indicadores.' },
    { name: 'Gateway de pagamento', status: 'Não configurado', ok: false, note: 'Fase 3. Cartão recorrente e Pix.' },
    { name: 'Google Agenda', status: 'Não configurado', ok: false, note: 'Fase 3. OAuth por usuário.' },
    { name: 'E-mail transacional', status: 'Padrão do Supabase', ok: false, note: 'Limite baixo de envios. Configurar SMTP próprio antes do lançamento.' },
  ]
  return (
    <div>
      <PageHeader title="Integrações" subtitle="Estado real de cada integração externa." />
      <WhatsappUsage />
      <div className="space-y-2">
        {items.map((i) => (
          <div key={i.name} className="card flex flex-wrap items-center gap-3 !py-4">
            <span className={`size-2.5 rounded-full ${i.ok ? 'bg-brand-500' : 'bg-stone-300 dark:bg-stone-600'}`} />
            <div className="min-w-0 flex-1"><div className="font-medium">{i.name}</div><div className="text-xs text-stone-500">{i.note}</div></div>
            <span className={`badge ${i.ok ? 'bg-brand-100 text-brand-800' : 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-400'}`}>{i.status}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function AdminAuditPage() {
  const [logs, setLogs] = useState<AuditLog[] | null>(null)
  useEffect(() => {
    supabase.from('audit_logs').select('*').order('occurred_at', { ascending: false }).limit(200).then(({ data }) => setLogs((data ?? []) as AuditLog[]))
  }, [])
  return (
    <div>
      <PageHeader title="Auditoria" subtitle="Últimos 200 eventos. Registros imutáveis." />
      {!logs ? <Spinner className="size-6" /> : logs.length === 0 ? <EmptyState icon={ScrollText} title="Nenhum evento" /> : (
        <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500 dark:border-stone-800">
              <tr><th className="px-4 py-3">Quando</th><th className="px-4 py-3">Tabela</th><th className="px-4 py-3">Ação</th><th className="px-4 py-3">Autor</th><th className="px-4 py-3">Titular</th></tr>
            </thead>
            <tbody className="divide-y divide-stone-100 font-mono text-xs dark:divide-stone-800">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="whitespace-nowrap px-4 py-2.5">{formatDateTime(l.occurred_at)}</td>
                  <td className="px-4 py-2.5">{l.table_name}</td>
                  <td className="px-4 py-2.5">{l.action}</td>
                  <td className="px-4 py-2.5">{l.actor_id?.slice(0, 8) ?? 'sistema'}</td>
                  <td className="px-4 py-2.5">{l.subject_id?.slice(0, 8) ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ Vínculos profissional ↔ paciente
interface AdminLink {
  id: string; professional_id: string; professional_name: string | null; professional_email: string
  client_id: string; client_name: string | null; client_email: string; status: 'invited' | 'active' | 'ended'
  created_at: string; accepted_at: string | null; shared_modules: string[]
}
const LINK_STATUS: Record<AdminLink['status'], { text: string; cls: string }> = {
  active: { text: 'Ativo', cls: 'bg-brand-100 text-brand-800 dark:bg-brand-900 dark:text-brand-200' },
  invited: { text: 'Convite pendente', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
  ended: { text: 'Encerrado', cls: 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300' },
}

export function AdminLinksPage() {
  const [users, setUsers] = useState<AdminUser[] | null>(null)
  const [links, setLinks] = useState<AdminLink[] | null>(null)
  const [modules, setModules] = useState<Record<string, string>>({})
  const [pro, setPro] = useState('')
  const [client, setClient] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null)

  const load = useCallback(async () => {
    const [{ data: u, error: ue }, { data: l, error: le }, { data: m }] = await Promise.all([
      supabase.rpc('admin_list_users'), supabase.rpc('admin_list_links'), supabase.from('modules').select('key, name'),
    ])
    if (ue || le) setMsg({ kind: 'error', text: errorMessage(ue ?? le) })
    setUsers((u ?? []) as AdminUser[]); setLinks((l ?? []) as AdminLink[])
    setModules(Object.fromEntries((m ?? []).map((x) => [x.key, x.name])))
  }, [])
  useEffect(() => { void load() }, [load])

  const pros = (users ?? []).filter((u) => u.roles.includes('professional'))
  const label = (u: AdminUser) => `${u.full_name || 'Sem nome'} — ${u.email}`

  async function link(e: FormEvent) {
    e.preventDefault()
    if (!pro || !client) return setMsg({ kind: 'error', text: 'Escolha o profissional e o paciente.' })
    setBusy(true); setMsg(null)
    const { error } = await supabase.rpc('admin_link_client', { _professional: pro, _client: client })
    setBusy(false)
    if (error) return setMsg({ kind: 'error', text: errorMessage(error) })
    setMsg({ kind: 'success', text: 'Vínculo criado. O paciente já aparece na lista do profissional; agora o paciente escolhe, em "Meus profissionais", o que ele pode ver.' })
    setClient(''); void load()
  }
  async function activate(l: AdminLink) {
    const { error } = await supabase.rpc('admin_link_client', { _professional: l.professional_id, _client: l.client_id })
    if (error) setMsg({ kind: 'error', text: errorMessage(error) }); else void load()
  }
  async function end(l: AdminLink) {
    if (!confirm(`Encerrar o vínculo entre ${l.professional_name ?? l.professional_email} e ${l.client_name ?? l.client_email}? As liberações do paciente serão revogadas.`)) return
    const { error } = await supabase.rpc('admin_end_link', { _link: l.id })
    if (error) setMsg({ kind: 'error', text: errorMessage(error) }); else void load()
  }

  return (
    <div>
      <PageHeader title="Vínculos" subtitle="Ligue profissionais aos pacientes. O paciente continua decidindo quais módulos o profissional pode ver." />
      <form onSubmit={link} className="card mb-6 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label><span className="label">Profissional</span>
          <select className="input" value={pro} onChange={(e) => setPro(e.target.value)}>
            <option value="">Escolha…</option>{pros.map((u) => <option key={u.id} value={u.id}>{label(u)}</option>)}
          </select></label>
        <label><span className="label">Paciente</span>
          <select className="input" value={client} onChange={(e) => setClient(e.target.value)}>
            <option value="">Escolha…</option>{(users ?? []).filter((u) => u.id !== pro).map((u) => <option key={u.id} value={u.id}>{label(u)}</option>)}
          </select></label>
        <button className="btn-primary" disabled={busy}>{busy && <Spinner />} Vincular</button>
        {pros.length === 0 && users && <p className="text-xs text-stone-500 sm:col-span-3">Nenhum profissional cadastrado. Crie um em Usuários → Criar usuário (tipo Profissional).</p>}
      </form>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      {links === null ? <Spinner className="size-6" /> : links.length === 0 ? (
        <EmptyState icon={UserPlus} title="Nenhum vínculo ainda">Escolha um profissional e um paciente acima.</EmptyState>
      ) : (
        <ul className="space-y-2">
          {links.map((l) => (
            <li key={l.id} className={`card !p-4 ${l.status === 'ended' ? 'opacity-60' : ''}`}>
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1 text-sm">
                  <div><b>{l.professional_name ?? l.professional_email}</b> <span className="text-stone-400">→</span> <b>{l.client_name ?? l.client_email}</b></div>
                  <div className="text-xs text-stone-500">{l.client_email} · desde {formatDate(l.accepted_at ?? l.created_at)}</div>
                </div>
                <span className={`badge ${LINK_STATUS[l.status].cls}`}>{LINK_STATUS[l.status].text}</span>
                {l.status === 'invited' && <button className="btn-outline !px-3 !py-1.5" onClick={() => void activate(l)}>Ativar</button>}
                {l.status !== 'ended' && <button className="btn-ghost !px-2 !py-1.5 text-xs" onClick={() => void end(l)}>Encerrar</button>}
              </div>
              {l.status === 'active' && (
                <div className="mt-2 text-xs text-stone-500">
                  Liberado pelo paciente: {l.shared_modules.length ? l.shared_modules.map((k) => modules[k] ?? k).join(', ') : <span className="text-amber-700 dark:text-amber-400">nada ainda — o paciente libera em "Meus profissionais"</span>}
                </div>
              )}
              {l.status === 'active' && (() => {
                const pm = (users ?? []).find((u) => u.id === l.professional_id)?.pro_modules ?? []
                return <div className="mt-0.5 text-xs text-stone-500">No plano do profissional: {pm.length ? pm.map((k) => modules[k] ?? k).join(', ') : <span className="text-amber-700 dark:text-amber-400">nenhum módulo — ajuste em Usuários → Editar plano</span>}</div>
              })()}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
