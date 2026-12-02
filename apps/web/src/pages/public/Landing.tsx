import { CalendarCheck, Heart, Lock, MessageCircle, ShieldCheck, Smartphone, Sparkles, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { MODULE_ICONS } from '../../components/AppLayout'
import { Logo, ThemeToggle } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import type { Module, ProfessionalProfile } from '../../lib/types'
import { LEGAL_VERSION, PRIVACY, TERMS } from './legalText'

export function PublicHeader() {
  return (
    <header className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-5 py-5">
      <Link to="/"><Logo /></Link>
      <nav className="flex items-center gap-1">
        <Link to="/precos" className="btn-ghost hidden sm:inline-flex">Preços</Link>
        <Link to="/profissionais" className="btn-ghost hidden md:inline-flex">Profissionais</Link>
        <span className="hidden sm:inline-flex"><ThemeToggle /></span>
        <Link to="/entrar" className="btn-ghost">Entrar</Link>
        <Link to="/cadastro" className="btn-primary">Começar</Link>
      </nav>
    </header>
  )
}

// Áreas da vida em volta da Mandys (desenho do "360°" da página inicial).
const ORBIT: { key: string; label: string }[] = [
  { key: 'financas', label: 'Dinheiro' }, { key: 'saude', label: 'Saúde' }, { key: 'nutricao', label: 'Alimentação' },
  { key: 'exercicios', label: 'Corpo' }, { key: 'psicanalise', label: 'Emoções' }, { key: 'agenda', label: 'Tempo' },
  { key: 'estudos', label: 'Estudos' }, { key: 'mistico', label: 'Fé' },
]

function Wheel() {
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[420px]" aria-hidden>
      <div className="absolute inset-[6%] rounded-full border-2 border-dashed border-brand-300/70 dark:border-brand-700/60" />
      <div className="absolute inset-[24%] rounded-full bg-brand-100/60 blur-2xl dark:bg-brand-900/40" />
      <div className="absolute left-1/2 top-1/2 grid size-[30%] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-[28%] border-2 border-ink bg-brand-500 shadow-[5px_5px_0_0_var(--color-ink)] dark:border-black">
        <img src="/icon.svg?v=2" alt="" className="size-full rounded-[28%]" />
      </div>
      {ORBIT.map((o, i) => {
        const a = (i / ORBIT.length) * 2 * Math.PI - Math.PI / 2
        const Icon = MODULE_ICONS[o.key] ?? Users
        return (
          <div key={o.key} className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1"
            style={{ left: `${50 + 44 * Math.cos(a)}%`, top: `${50 + 44 * Math.sin(a)}%` }}>
            <span className="grid size-11 place-items-center rounded-2xl border-2 border-ink bg-white shadow-[3px_3px_0_0_var(--color-brand-200)] dark:border-stone-600 dark:bg-[#211a3d] dark:shadow-none md:size-12">
              <Icon className="size-5 text-brand-600 dark:text-brand-300" />
            </span>
            <span className="rounded-full bg-white/80 px-2 text-[11px] font-bold text-stone-600 dark:bg-transparent dark:text-stone-300">{o.label}</span>
          </div>
        )
      })}
    </div>
  )
}

export function LandingPage() {
  const [modules, setModules] = useState<Module[]>([])
  useEffect(() => {
    supabase.from('modules').select('*').eq('is_active', true).order('sort_order').then(({ data }) => setModules((data ?? []) as Module[]))
  }, [])

  return (
    <div className="overflow-x-hidden">
      <PublicHeader />

      {/* Abertura: a promessa */}
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pb-16 pt-6 md:grid-cols-[1.1fr_1fr] md:pt-14">
        <div>
          <p className="badge bg-sand-200 text-brand-800 dark:bg-stone-800 dark:text-brand-300">Sua vida em 360°</p>
          <h1 className="mt-4 font-display text-4xl font-semibold leading-[1.08] tracking-tight md:text-6xl">
            Paz é enxergar a vida <span className="text-brand-600 dark:text-brand-400">inteira</span>.
          </h1>
          <p className="mt-5 max-w-xl text-lg text-stone-600 dark:text-stone-400">
            Dinheiro, saúde, alimentação, corpo, emoções, tempo e fé não vivem em gavetas separadas. A Mandys junta tudo num só lugar para você ver o todo, organizar com calma e viver mais leve.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/cadastro" className="btn-primary !px-6 !py-3 text-base">Quero começar</Link>
            <a href="#como-funciona" className="btn-outline !px-6 !py-3 text-base">Como funciona</a>
          </div>
          <p className="mt-4 text-sm text-stone-500">Funciona no celular e no computador. Dados guardados no Brasil.</p>
        </div>
        <div className="px-3 md:px-0"><Wheel /></div>
      </section>

      {/* Por que 360° */}
      <section className="border-y-2 border-ink/10 bg-white py-16 dark:border-white/5 dark:bg-[#1b1534]">
        <div className="mx-auto max-w-6xl px-5">
          <h2 className="max-w-2xl font-display text-3xl font-semibold md:text-4xl">Uma coisa puxa a outra. Por isso a Mandys olha para tudo.</h2>
          <p className="mt-3 max-w-2xl text-stone-600 dark:text-stone-400">
            A noite mal dormida muda o humor. A conta atrasada tira o sono. A semana corrida vira comida de qualquer jeito. Quando você vê as partes juntas, fica mais fácil entender o que está acontecendo e decidir com tranquilidade.
          </p>
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {[
              { n: '1', t: 'Enxergar', d: 'Tudo da sua vida num painel simples: o que gastou, o que comeu, como se sentiu, o que tem para fazer.' },
              { n: '2', t: 'Organizar', d: 'A Mandys coloca cada coisa no lugar certo, lembra do que importa e monta planos no seu ritmo.' },
              { n: '3', t: 'Viver em paz', d: 'Menos coisa na cabeça, mais clareza para cuidar de você e de quem você ama.' },
            ].map((x) => (
              <div key={x.n} className="card">
                <span className="grid size-10 place-items-center rounded-full bg-brand-500 font-display text-lg font-semibold text-white">{x.n}</span>
                <h3 className="mt-4 text-xl font-semibold">{x.t}</h3>
                <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">{x.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Como funciona */}
      <section id="como-funciona" className="mx-auto grid max-w-6xl scroll-mt-6 items-center gap-10 px-5 py-16 md:grid-cols-2">
        <div>
          <h2 className="font-display text-3xl font-semibold md:text-4xl">Fale do seu jeito. A Mandys resolve.</h2>
          <p className="mt-3 text-stone-600 dark:text-stone-400">Escreva, mande um áudio ou uma foto, pelo app ou pelo WhatsApp. A Mandys entende, separa e guarda no lugar certo, sempre pedindo sua confirmação.</p>
          <ul className="mt-6 space-y-3 text-sm">
            {[
              [MessageCircle, 'Comprovante, nota fiscal ou recibo vira lançamento no financeiro.'],
              [Sparkles, 'Refeição vira registro com calorias estimadas; o treino entra no seu dia.'],
              [CalendarCheck, 'Compromissos e lembretes vão para a agenda, com aviso no celular.'],
              [Heart, 'Sentimentos, sonhos e ideias ficam guardados para você entender a si mesmo.'],
            ].map(([I, t], k) => {
              const Icon = I as typeof Heart
              return <li key={k} className="flex gap-3"><Icon className="mt-0.5 size-5 shrink-0 text-brand-600 dark:text-brand-400" /><span>{t as string}</span></li>
            })}
          </ul>
        </div>
        <div className="card space-y-3 !p-4" aria-label="Exemplo de conversa">
          <p className="text-center text-xs font-bold uppercase tracking-wide text-stone-400">Exemplo</p>
          <div className="ml-auto max-w-[80%] rounded-2xl rounded-br-md bg-brand-500 px-4 py-2.5 text-sm text-white">Almocei arroz, feijão e frango. Paguei R$ 32 no débito. E me lembra de ligar pro dentista amanhã às 9h.</div>
          <div className="max-w-[85%] rounded-2xl rounded-bl-md bg-stone-100 px-4 py-2.5 text-sm dark:bg-stone-800">
            Anotei 3 coisas para você confirmar:
            <ul className="mt-1.5 space-y-0.5">
              <li>🍽️ Almoço na <b>Alimentação</b></li>
              <li>💳 Despesa de R$ 32 no <b>Financeiro</b></li>
              <li>⏰ Ligar para o dentista amanhã às 9h na <b>Agenda</b></li>
            </ul>
          </div>
        </div>
      </section>

      {/* Áreas */}
      {modules.length > 0 && (
        <section className="mx-auto max-w-6xl px-5 pb-16">
          <h2 className="font-display text-3xl font-semibold">Cada área da sua vida tem um lugar</h2>
          <p className="mt-2 text-stone-600 dark:text-stone-400">Use só o que fizer sentido para você.</p>
          <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
            {modules.map((m) => {
              const Icon = MODULE_ICONS[m.key] ?? Users
              return (
                <div key={m.key} className="card !p-4">
                  <Icon className="size-5 text-brand-600 dark:text-brand-400" />
                  <div className="mt-3 font-bold">{m.name}</div>
                  <div className="mt-0.5 text-xs text-stone-500">{m.description}</div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* Profissionais */}
      <section className="bg-brand-500 py-16 text-white">
        <div className="mx-auto grid max-w-6xl items-center gap-8 px-5 md:grid-cols-[1.3fr_1fr]">
          <div>
            <h2 className="font-display text-3xl font-semibold !text-white md:text-4xl">Seus profissionais, juntos com você</h2>
            <p className="mt-3 text-brand-50">Nutricionista, psicólogo, personal, médico: cada um vê só o que você autorizar, pelo tempo que quiser. Eles acompanham de perto, você não precisa repetir tudo a cada consulta.</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row md:flex-col">
            <Link to="/cadastro?tipo=profissional" className="btn-outline !border-white !bg-white !text-brand-700">Sou profissional</Link>
            <Link to="/profissionais" className="btn-ghost !text-white hover:!bg-white/10">Ver profissionais</Link>
          </div>
        </div>
      </section>

      {/* Confiança */}
      <section className="py-16">
        <div className="mx-auto grid max-w-6xl gap-8 px-5 md:grid-cols-3">
          {[
            { icon: ShieldCheck, t: 'Você decide quem vê', d: 'Cada profissional só acessa as áreas que você liberar. Tire o acesso quando quiser.' },
            { icon: Lock, t: 'Privacidade de verdade', d: 'Nem a equipe da Mandys lê seus dados de saúde. Tudo fica guardado no Brasil, com registro de quem acessou.' },
            { icon: Smartphone, t: 'Na palma da mão', d: 'Instale na tela do celular em um toque, sem loja de aplicativos. Funciona até sem internet.' },
          ].map((f) => (
            <div key={f.t}>
              <f.icon className="size-6 text-brand-600 dark:text-brand-400" />
              <h3 className="mt-3 text-lg font-semibold">{f.t}</h3>
              <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">{f.d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Fechamento */}
      <section className="mx-auto max-w-6xl px-5 pb-20">
        <div className="card text-center !py-12">
          <h2 className="font-display text-3xl font-semibold md:text-4xl">Respire. A Mandys organiza.</h2>
          <p className="mx-auto mt-3 max-w-lg text-stone-600 dark:text-stone-400">Comece hoje a enxergar sua vida por inteiro e a cuidar dela com mais calma.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link to="/cadastro" className="btn-primary !px-6 !py-3 text-base">Criar minha conta</Link>
            <Link to="/precos" className="btn-outline !px-6 !py-3 text-base">Ver planos</Link>
          </div>
        </div>
      </section>

      <footer className="border-t-2 border-ink/10 dark:border-white/5">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-8 text-sm text-stone-500">
          <span>© 2026 Mandys · www.mandys.com.br</span>
          <span className="flex gap-4"><Link to="/precos">Preços</Link><Link to="/privacidade">Privacidade</Link><Link to="/termos">Termos</Link></span>
        </div>
      </footer>
    </div>
  )
}

export function ProfessionalsCatalogPage() {
  const [pros, setPros] = useState<(ProfessionalProfile & { professional_specialties: { specialties: { name: string } }[] })[] | null>(null)
  useEffect(() => {
    supabase.from('professional_profiles')
      .select('*, professional_specialties(specialties(name))')
      .eq('is_public', true).not('approved_at', 'is', null)
      .order('public_name')
      .then(({ data }) => setPros((data ?? []) as never))
  }, [])

  return (
    <div>
      <PublicHeader />
      <section className="mx-auto max-w-6xl px-5 py-10">
        <h1 className="font-display text-3xl font-semibold">Profissionais</h1>
        <p className="mt-1 text-stone-500">Profissionais verificados que atendem pela plataforma. Agendamento online chega na Fase 3.</p>
        <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {pros === null && <p className="text-sm text-stone-500">Carregando…</p>}
          {pros?.length === 0 && (
            <div className="card md:col-span-3">
              <p className="font-medium">Nenhum profissional publicado ainda.</p>
              <p className="mt-1 text-sm text-stone-500">É profissional? <Link to="/cadastro" className="text-brand-700 underline dark:text-brand-300">Crie sua conta</Link> e solicite a verificação.</p>
            </div>
          )}
          {pros?.map((p) => (
            <div key={p.user_id} className="card">
              <div className="font-display text-lg font-semibold">{p.public_name}</div>
              <div className="text-sm text-stone-500">{p.professional_specialties.map((s) => s.specialties.name).join(' · ')}</div>
              {p.council && <div className="mt-1 text-xs text-stone-500">{p.council} {p.registration_number}</div>}
              {p.bio && <p className="mt-3 text-sm text-stone-600 dark:text-stone-400">{p.bio}</p>}
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

export function LegalPage({ kind }: { kind: 'privacidade' | 'termos' }) {
  const sections = kind === 'privacidade' ? PRIVACY : TERMS
  return (
    <div>
      <PublicHeader />
      <article className="mx-auto max-w-3xl px-5 py-10">
        <h1 className="font-display text-3xl font-semibold">{kind === 'privacidade' ? 'Política de privacidade' : 'Termos de uso'}</h1>
        <p className="mt-1 text-sm text-stone-500">{LEGAL_VERSION}</p>
        <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          Rascunho em revisão jurídica. O texto definitivo será publicado antes do lançamento comercial.
        </div>
        <ol className="mt-6 space-y-6">
          {sections.map((s, i) => (
            <li key={s.title}>
              <h2 className="text-lg font-bold">{i + 1}. {s.title}</h2>
              {s.body.map((p, k) => <p key={k} className="mt-2 text-sm leading-relaxed text-stone-700 dark:text-stone-300">{p}</p>)}
            </li>
          ))}
        </ol>
        <p className="mt-8 text-sm"><Link to={kind === 'privacidade' ? '/termos' : '/privacidade'} className="underline">{kind === 'privacidade' ? 'Ler os termos de uso' : 'Ler a política de privacidade'}</Link></p>
      </article>
    </div>
  )
}
