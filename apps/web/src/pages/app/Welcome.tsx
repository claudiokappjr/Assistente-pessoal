import { Check, Download, Smartphone } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { HowTo } from '../../components/InstallApp'
import { Alert, Logo, Spinner } from '../../components/ui'
import { markInstalled, useInstall } from '../../lib/install'
import { errorMessage, supabase } from '../../lib/supabase'
import { MysticSetup } from '../../modules/mystic/MysticPage'
import { HealthProfileForm, useHealthProfile } from '../../modules/wellness/HealthProfile'

type Step = 'instalar' | 'nome' | 'saude' | 'fe'

/**
 * Boas-vindas de quem acabou de entrar: 1) convite para instalar (pode pular; fica em Configurações),
 * 2) nome, 3) dados básicos e anamnese, 4) religião e Místico. Depois libera o app normal.
 */
export function WelcomePage() {
  const { session, profile, modules, refresh, accountLoaded } = useAuth()
  const owner = session?.user.id ?? ''
  const ins = useInstall()
  const nav = useNavigate()
  const health = useHealthProfile(owner)
  const hasMystic = modules.some((m) => m.key === 'mistico')
  const skipInstall = ins.standalone || ins.installed || ins.platform === 'desktop'
  const steps: Step[] = [...(skipInstall ? [] : ['instalar' as Step]), 'nome', 'saude', ...(hasMystic ? ['fe' as Step] : [])]
  const [i, setI] = useState(0)
  const step = steps[Math.min(i, steps.length - 1)]
  const emailName = (session?.user.email ?? '').split('@')[0]
  const [name, setName] = useState('')
  useEffect(() => { if (profile?.full_name && profile.full_name !== emailName) setName(profile.full_name) }, [profile?.full_name, emailName])
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  if (!accountLoaded) return <div className="grid min-h-dvh place-items-center"><Spinner className="size-6" /></div>
  if (profile?.onboarded_at) return <Navigate to="/app" replace />

  async function finish() {
    setBusy(true)
    const { error } = await supabase.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('id', owner)
    if (error) { setBusy(false); return setErr(errorMessage(error)) }
    try { sessionStorage.setItem('basics-later', '1') } catch { /* ok */ }
    await refresh()
    nav('/app', { replace: true })
  }
  const next = () => { setErr(''); if (i + 1 >= steps.length) void finish(); else setI(i + 1) }
  function later() {
    try { localStorage.setItem('instalar-adiado', String(Date.now())) } catch { /* ok */ }
    next()
  }
  async function saveName() {
    const n = name.trim()
    if (n.length < 2) return setErr('Escreva seu nome.')
    setBusy(true)
    const { error } = await supabase.from('profiles').update({ full_name: n.slice(0, 120), display_name: n.split(' ')[0].slice(0, 60) }).eq('id', owner)
    setBusy(false)
    if (error) return setErr(errorMessage(error))
    void refresh()
    next()
  }

  return (
    <div className="min-h-dvh bg-stone-50 px-4 py-6 dark:bg-stone-950">
      <div className="mx-auto max-w-md">
        <div className="mb-5 flex items-center justify-between">
          <Logo />
          <span className="text-xs text-stone-500">Passo {Math.min(i, steps.length - 1) + 1} de {steps.length}</span>
        </div>
        <div className="mb-5 flex gap-1.5">{steps.map((s, k) => <span key={s} className={`h-1.5 flex-1 rounded-full ${k <= i ? 'bg-brand-600' : 'bg-stone-200 dark:bg-stone-800'}`} />)}</div>

        {step === 'instalar' && (
          <div className="card space-y-4">
            <div className="flex items-center gap-3">
              <img src="/icon-192.png?v=2" alt="" className="size-16 rounded-2xl" />
              <div>
                <h1 className="text-xl font-bold">Coloque a Mandys na sua tela</h1>
                <p className="text-sm text-stone-500">Abre com um toque, em tela cheia, como um app. Não precisa baixar da loja.</p>
              </div>
            </div>
            {ins.canPrompt
              ? <button className="btn-primary w-full !py-3 text-base" onClick={() => void ins.prompt().then((ok) => ok && next())}><Download className="size-5" /> Instalar agora</button>
              : <HowTo platform={ins.platform} />}
            <div className="flex flex-col gap-2">
              <button className="btn-outline w-full" onClick={() => { markInstalled(); next() }}><Check className="size-4" /> Já instalei</button>
              <button className="btn-ghost w-full" onClick={later}>Agora não</button>
            </div>
            <p className="flex items-center gap-1.5 text-xs text-stone-500"><Smartphone className="size-3.5" /> Se pular, dá para instalar depois em Configurações.</p>
          </div>
        )}

        {step === 'nome' && (
          <div className="card space-y-4">
            <div>
              <h1 className="text-xl font-bold">Como você quer ser chamado?</h1>
              <p className="text-sm text-stone-500">É assim que a Mandys e seus profissionais vão te ver.</p>
            </div>
            <input className="input !py-3 text-base" autoFocus value={name} maxLength={120} placeholder="Seu nome completo" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void saveName()} />
            {err && <Alert>{err}</Alert>}
            <button className="btn-primary w-full !py-3" disabled={busy} onClick={() => void saveName()}>{busy && <Spinner />} Continuar</button>
          </div>
        )}

        {step === 'saude' && (
          <div className="card">
            <h1 className="text-xl font-bold">Seus dados e sua saúde</h1>
            <p className="mb-3 text-sm text-stone-500">Preencha uma vez: servem para calorias, metas e para seus profissionais te acompanharem. Você pode completar depois.</p>
            {health.profile === undefined ? <Spinner className="size-6" /> : (
              <HealthProfileForm owner={owner} profile={health.profile} weight={health.weight} onDone={next} />
            )}
          </div>
        )}

        {step === 'fe' && (
          <div className="card">
            <h1 className="text-xl font-bold">Sua frase do dia</h1>
            <p className="mb-3 text-sm text-stone-500">Escolha sua religião (se quiser) e o que aparece para você todo dia: frase, signo e cartas.</p>
            <MysticSetup initial={null} onSaved={next} onCancel={next} />
          </div>
        )}
        {err && step !== 'nome' && <div className="mt-3"><Alert>{err}</Alert></div>}
        {busy && step !== 'nome' && <div className="mt-3 flex justify-center"><Spinner className="size-6" /></div>}
      </div>
    </div>
  )
}
