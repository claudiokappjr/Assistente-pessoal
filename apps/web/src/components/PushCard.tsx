import { Bell, BellOff, BellRing } from 'lucide-react'
import { useState } from 'react'
import { disablePush, enablePush, usePushState } from '../lib/push'
import { isStandalone, platform } from '../lib/install'
import { errorMessage } from '../lib/supabase'
import { InstallButton } from './InstallApp'

/** Ligar/desligar os avisos da agenda neste celular. `compact` = faixa para o topo da Agenda. */
export function PushCard({ compact = false }: { compact?: boolean }) {
  const [state, setState] = usePushState()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [steps, setSteps] = useState(false)
  if (state === 'carregando' || (compact && (state === 'ligado' || state === 'sem-suporte'))) return null

  async function on() {
    setBusy(true); setErr('')
    try { setState(await enablePush()) } catch (e) { setErr(errorMessage(e)) }
    setBusy(false)
  }
  // Bloqueado: o navegador não deixa o site pedir de novo; tentamos uma vez e, se não der, mostramos o caminho exato.
  async function retry() {
    setBusy(true); setErr('')
    try { const st = await enablePush(); setState(st); if (st === 'bloqueado') setSteps(true) } catch (e) { setErr(errorMessage(e)) }
    setBusy(false)
  }
  const how = platform() === 'ios'
    ? ['Abra os Ajustes do iPhone', 'Toque em Notificações', 'Toque em Mandys', 'Ligue "Permitir Notificações"']
    : platform() === 'android'
      ? (isStandalone()
        ? ['Segure o ícone da Mandys na tela e toque em "Informações do app" (ⓘ)', 'Toque em Notificações', 'Ligue "Permitir notificações"']
        : ['Toque no cadeado (ou ⚙) ao lado do endereço', 'Toque em Permissões → Notificações', 'Escolha "Permitir"'])
      : ['Clique no cadeado ao lado do endereço do site', 'Em Notificações, escolha "Permitir"', 'Recarregue a página']
  async function off() { setBusy(true); await disablePush(); setState('desligado'); setBusy(false) }

  const text: Record<string, string> = {
    'sem-suporte': 'Este navegador não recebe avisos. No Android use o Chrome; no iPhone, instale o app pelo Safari.',
    'precisa-instalar': 'No iPhone, os avisos só funcionam com o app instalado na tela de início (pelo Safari). Instale e abra pelo ícone.',
    bloqueado: 'Os avisos estão bloqueados neste celular. Toque no botão abaixo para liberar.',
    desligado: 'Receba no celular os lembretes e compromissos da agenda, mesmo com o app fechado.',
    ligado: 'Avisos ligados neste celular. Cada compromisso pode ter "avisar X minutos antes".',
  }
  return (
    <div className={`${compact ? 'mb-4 rounded-2xl border-2 border-brand-200 bg-brand-50 p-3 dark:border-brand-800 dark:bg-brand-950/30' : 'card'}`}>
      <div className="flex items-start gap-3">
        {state === 'ligado' ? <BellRing className="mt-0.5 size-5 shrink-0 text-emerald-600" /> : state === 'bloqueado' ? <BellOff className="mt-0.5 size-5 shrink-0 text-rose-500" /> : <Bell className="mt-0.5 size-5 shrink-0 text-brand-600" />}
        <div className="flex-1">
          {!compact && <h3 className="font-semibold">Avisos no celular</h3>}
          <p className="text-sm text-stone-600 dark:text-stone-300">{text[state]}</p>
          {err && <p className="mt-1 text-xs text-rose-600">{err}</p>}
          {state === 'bloqueado' && steps && (
            <div className="mt-2 rounded-xl bg-white p-3 text-sm dark:bg-stone-900">
              <p className="mb-1 font-semibold">O celular não deixa o app pedir de novo. Libere assim (leva 10 segundos):</p>
              <ol className="list-decimal space-y-0.5 pl-5">{how.map((h) => <li key={h}>{h}</li>)}</ol>
              <p className="mt-1 text-xs text-stone-500">Depois volte aqui. Se abriu a Mandys por um link (WhatsApp, e-mail), abra pelo ícone da tela de início.</p>
            </div>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {state === 'desligado' && <button className="btn-primary !py-1.5 text-sm" disabled={busy} onClick={() => void on()}><Bell className="size-4" /> Ligar avisos</button>}
            {state === 'bloqueado' && <button className="btn-primary !py-1.5 text-sm" disabled={busy} onClick={() => void retry()}><Bell className="size-4" /> Liberar avisos</button>}
            {state === 'ligado' && !compact && <button className="btn-ghost !py-1.5 text-sm" disabled={busy} onClick={() => void off()}>Desligar neste celular</button>}
            {state === 'precisa-instalar' && <InstallButton className="btn-primary !py-1.5 text-sm" label="Como instalar" />}
          </div>
        </div>
      </div>
    </div>
  )
}
