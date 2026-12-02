import { Bell, BellOff, BellRing } from 'lucide-react'
import { useState } from 'react'
import { disablePush, enablePush, usePushState } from '../lib/push'
import { errorMessage } from '../lib/supabase'
import { InstallButton } from './InstallApp'

/** Ligar/desligar os avisos da agenda neste celular. `compact` = faixa para o topo da Agenda. */
export function PushCard({ compact = false }: { compact?: boolean }) {
  const [state, setState] = usePushState()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  if (state === 'carregando' || (compact && (state === 'ligado' || state === 'sem-suporte'))) return null

  async function on() {
    setBusy(true); setErr('')
    try { setState(await enablePush()) } catch (e) { setErr(errorMessage(e)) }
    setBusy(false)
  }
  async function off() { setBusy(true); await disablePush(); setState('desligado'); setBusy(false) }

  const text: Record<string, string> = {
    'sem-suporte': 'Este navegador não recebe avisos. No Android use o Chrome; no iPhone, instale o app pelo Safari.',
    'precisa-instalar': 'No iPhone, os avisos só funcionam com o app instalado na tela de início (pelo Safari). Instale e abra pelo ícone.',
    bloqueado: 'Os avisos foram bloqueados neste celular. Para liberar: ajustes do navegador → Notificações → permitir este site.',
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
          <div className="mt-2 flex flex-wrap gap-2">
            {state === 'desligado' && <button className="btn-primary !py-1.5 text-sm" disabled={busy} onClick={() => void on()}><Bell className="size-4" /> Ligar avisos</button>}
            {state === 'ligado' && !compact && <button className="btn-ghost !py-1.5 text-sm" disabled={busy} onClick={() => void off()}>Desligar neste celular</button>}
            {state === 'precisa-instalar' && <InstallButton className="btn-primary !py-1.5 text-sm" label="Como instalar" />}
          </div>
        </div>
      </div>
    </div>
  )
}
