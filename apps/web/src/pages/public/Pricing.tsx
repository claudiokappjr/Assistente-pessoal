import { Check, MessageCircle, ShieldCheck, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Spinner } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { PublicHeader } from './Landing'

interface PublicPlan {
  key: string; name: string; audience: 'individual' | 'professional'; description: string | null
  price_monthly_cents: number; price_yearly_cents: number | null; highlight: boolean
  limits: { mensagens_ia_mes?: number; pdfs_mes?: number; clientes?: number; cliente_extra_cents?: number }
  modules: { key: string; name: string }[]
}
const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

/** Página de preços: vem direto dos planos publicados no Admin (atualiza sozinha). */
export function PricingPage() {
  const [plans, setPlans] = useState<PublicPlan[] | null>(null)
  const [aud, setAud] = useState<'individual' | 'professional'>('individual')
  const [yearly, setYearly] = useState(false)
  useEffect(() => { void supabase.rpc('public_plans').then(({ data }) => setPlans((data ?? []) as PublicPlan[])) }, [])
  const list = (plans ?? []).filter((p) => p.audience === aud)
  const hasYearly = list.some((p) => p.price_yearly_cents)

  return (
    <div>
      <PublicHeader />
      <main className="mx-auto max-w-6xl px-5 pb-16">
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="font-display text-4xl font-bold">Planos e preços</h1>
          <p className="mt-2 text-stone-600 dark:text-stone-400">Mande no WhatsApp, o assistente organiza. Escolha o pacote do seu jeito.</p>
          <div className="mt-5 inline-flex rounded-full border-2 border-ink bg-white p-1 dark:bg-stone-900">
            {(['individual', 'professional'] as const).map((a) => (
              <button key={a} onClick={() => setAud(a)} className={`rounded-full px-4 py-1.5 text-sm font-bold ${aud === a ? 'bg-brand-500 text-white' : 'text-stone-600'}`}>{a === 'individual' ? 'Para você' : 'Para profissionais'}</button>
            ))}
          </div>
          {hasYearly && (
            <label className="mt-3 flex items-center justify-center gap-2 text-sm font-semibold">
              <input type="checkbox" className="size-4 accent-brand-600" checked={yearly} onChange={(e) => setYearly(e.target.checked)} /> Pagar por ano (sai mais barato)
            </label>
          )}
        </div>

        {plans === null ? <div className="mt-10 flex justify-center"><Spinner className="size-6" /></div> : list.length === 0 ? (
          <p className="mt-10 text-center text-stone-500">Os planos estão sendo preparados. Volte em breve.</p>
        ) : (
          <div className={`mt-8 grid gap-5 ${list.length >= 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
            {list.map((p) => {
              const y = yearly && p.price_yearly_cents
              return (
                <section key={p.key} className={`card relative flex flex-col ${p.highlight ? '!border-brand-500 ring-4 ring-brand-200' : ''}`}>
                  {p.highlight && <span className="sticker absolute -top-3 left-5 bg-sun text-ink"><Sparkles className="size-3.5" /> Mais escolhido</span>}
                  <h2 className="text-2xl font-bold">{p.name}</h2>
                  {p.description && <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">{p.description}</p>}
                  <div className="mt-4">
                    <span className="font-display text-4xl font-bold">{brl(y ? Math.round(p.price_yearly_cents! / 12) : p.price_monthly_cents)}</span>
                    <span className="text-stone-500">/mês</span>
                    {y && <div className="text-xs text-stone-500">{brl(p.price_yearly_cents!)} cobrados uma vez por ano</div>}
                  </div>
                  <ul className="mt-4 flex-1 space-y-1.5 text-sm">
                    {p.audience === 'professional' && p.limits.clientes != null && <Li>App incluído para até <b>{p.limits.clientes} clientes</b>{p.limits.cliente_extra_cents ? <> (cliente extra {brl(p.limits.cliente_extra_cents)}/mês)</> : null}</Li>}
                    {p.audience === 'professional' && <Li>Prontuário com modelos prontos (SOAP, anamnese…)</Li>}
                    {p.audience === 'professional' && <Li>Agenda e implantação guiada de clientes</Li>}
                    {p.audience === 'individual' && p.modules.map((m) => <Li key={m.key}>{m.name}</Li>)}
                    {p.limits.mensagens_ia_mes != null && <Li>Até <b>{p.limits.mensagens_ia_mes} mensagens</b> ao assistente por mês</Li>}
                    {p.limits.pdfs_mes != null && <Li>Até <b>{p.limits.pdfs_mes} leituras</b> de extrato, exame ou receita por mês</Li>}
                  </ul>
                  <Link to={`/cadastro?plano=${p.key}${p.audience === 'professional' ? '&tipo=profissional' : ''}${y ? '&ciclo=anual' : ''}`} className={`${p.highlight ? 'btn-primary' : 'btn-outline'} mt-5 w-full`}>Assinar {p.name}</Link>
                </section>
              )
            })}
          </div>
        )}

        <div className="mx-auto mt-10 grid max-w-4xl gap-3 text-sm sm:grid-cols-3">
          <Info icon={ShieldCheck} title="7 dias para desistir">Desistiu nos primeiros 7 dias? Cancele no próprio app e devolvemos tudo.</Info>
          <Info icon={MessageCircle} title="Sem surpresa">Renovação automática no mesmo ciclo. Se o preço mudar, avisamos com 30 dias e você pode cancelar antes.</Info>
          <Info icon={Check} title="Cancele quando quiser">Pelo app, sem ligar para ninguém. Seus dados continuam seus e podem ser baixados.</Info>
        </div>
        <p className="mt-6 text-center text-xs text-stone-500">Ao chegar no limite do mês, o app avisa antes e não cobra nada a mais. <Link to="/termos" className="underline">Termos de uso</Link> · <Link to="/privacidade" className="underline">Privacidade</Link></p>
      </main>
    </div>
  )
}

function Li({ children }: { children: React.ReactNode }) {
  return <li className="flex items-start gap-2"><Check className="mt-0.5 size-4 shrink-0 text-emerald-600" /><span>{children}</span></li>
}
function Info({ icon: I, title, children }: { icon: typeof Check; title: string; children: React.ReactNode }) {
  return <div className="card !p-4"><I className="size-5 text-brand-600" /><div className="mt-1 font-bold">{title}</div><p className="text-stone-600 dark:text-stone-400">{children}</p></div>
}
