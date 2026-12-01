import { errorMessage, supabase } from '../../lib/supabase'
import { finNorm } from './data'

/** Tipo de bem pelo nome (dá para corrigir depois no Patrimônio). */
export function guessAssetKind(name: string) {
  const n = ` ${finNorm(name)} `
  const has = (...w: string[]) => w.some((x) => n.includes(` ${x}`))
  if (has('fazenda', 'sitio', 'chacara', 'rural', 'gleba', 'lote rural', 'terra nua')) return 'imovel_rural'
  if (has('casa', 'apartamento', 'apto', 'terreno', 'sala comercial', 'imovel', 'lote')) return 'imovel_urbano'
  if (has('caminhao', 'carreta')) return 'veiculo_caminhao'
  if (has('moto', 'motocicleta')) return 'veiculo_moto'
  if (has('carro', 'hilux', 'onix', 'gol', 'corolla', 'veiculo', 'caminhonete', 'suv')) return 'veiculo_carro'
  if (has('trator', 'colheitadeira', 'plantadeira', 'pulverizador', 'escavadeira', 'implemento', 'gado', 'rebanho', 'boi', 'novilh')) return 'atividade_rural'
  if (has('acao', 'acoes', 'petr', 'vale3', 'itub', 'bbas')) return 'acoes'
  if (has('fii', 'fundo')) return 'fundos'
  if (has('cdb', 'lci', 'lca', 'tesouro', 'debenture', 'cri', 'cra')) return 'renda_fixa'
  if (has('quotas', 'cotas', 'ltda', 'empresa', 'participacao')) return 'empresa'
  return 'outro'
}

type Done = (id: string) => void | Promise<void>
async function insert(table: string, row: Record<string, unknown>, reload: () => Promise<void>, onErr: (m: string) => void, done?: Done) {
  const { data, error } = await supabase.from(table).insert(row).select('id').single()
  if (error) { onErr(errorMessage(error)); return }
  await reload()
  await done?.(data.id)
  return data.id as string
}
export const createAsset = (name: string, reload: () => Promise<void>, onErr: (m: string) => void, done?: Done) =>
  insert('fin_assets', { name, kind: guessAssetKind(name) }, reload, onErr, done)
export const createProject = (name: string, reload: () => Promise<void>, onErr: (m: string) => void, done?: Done) =>
  insert('fin_projects', { name }, reload, onErr, done)
export const createDebt = (name: string, reload: () => Promise<void>, onErr: (m: string) => void, done?: Done) =>
  insert('fin_debts', { name }, reload, onErr, done)
