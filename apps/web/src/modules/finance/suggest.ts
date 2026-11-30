import { finNorm } from './data'
import type { Account, Category, Rule } from './lib'

/** Sugestão para uma linha do extrato: regra aprendida (igual ou parecida) ou palavra-chave. */
export type Suggestion = Rule & { source: 'regra' | 'parecida' | 'palavra' }

// Palavras-chave -> nomes de categoria (usa a primeira que existir no cadastro da pessoa).
const KEYWORDS: { words: string[]; kind: 'despesa' | 'receita' | 'ambos'; cats: string[] }[] = [
  { words: ['posto', 'combustivel', 'combustiveis', 'ipiranga', 'shell', 'petrobras'], kind: 'despesa', cats: ['Combustível', 'Transporte'] },
  { words: ['restaurante', 'padaria', 'cafe', 'lanchonete', 'hamburgo', 'hamburgueria', 'pizzaria', 'gastrohaus', 'ifood', 'churrascaria', 'sorveteria', 'confeitaria'], kind: 'despesa', cats: ['Alimentação fora'] },
  { words: ['supermercado', 'mercado', 'muffato', 'condor', 'atacadao', 'assai', 'hortifruti', 'acougue'], kind: 'despesa', cats: ['Supermercado'] },
  { words: ['farmacia', 'farmacias', 'drogaria', 'unipreco', 'raia', 'drogasil', 'hospital', 'clinica', 'laboratorio'], kind: 'despesa', cats: ['Saúde'] },
  { words: ['telecom', 'telefone', 'claro', 'vivo', 'tim', 'ligga', 'internet', 'copel', 'sanepar', 'gas', 'consigaz', 'energia', 'agua'], kind: 'despesa', cats: ['Contas da casa (luz, água, internet)'] },
  { words: ['condominio', 'cond', 'imoveis', 'aluguel', 'imobiliaria'], kind: 'despesa', cats: ['Moradia'] },
  { words: ['receita federal', 'darf', 'iptu', 'ipva', 'detran', 'prefeitura', 'gru'], kind: 'despesa', cats: ['Impostos e taxas'] },
  { words: ['tarifa', 'cesta de servicos', 'pacote de servicos', 'anuidade'], kind: 'despesa', cats: ['Tarifas bancárias'] },
  { words: ['hair', 'salao', 'barbearia', 'estetica', 'manicure'], kind: 'despesa', cats: ['Cuidados pessoais'] },
  { words: ['sebrae', 'curso', 'escola', 'faculdade', 'universidade', 'livraria'], kind: 'despesa', cats: ['Educação'] },
  { words: ['seguro', 'seguros', 'porto seguro'], kind: 'despesa', cats: ['Seguros'] },
  { words: ['netflix', 'spotify', 'youtube', 'apple com', 'google', 'amazon prime', 'assinatura'], kind: 'despesa', cats: ['Assinaturas'] },
  { words: ['salario', 'folha', 'pagamento de salario'], kind: 'receita', cats: ['Salário'] },
  { words: ['rendimento', 'rendimentos', 'juros', 'dividendos'], kind: 'receita', cats: ['Rendimentos'] },
]

const has = (txt: string, w: string) => ` ${txt} `.includes(` ${w} `)

export function makeSuggester(rules: Rule[], categories: Category[], accounts: Account[]) {
  const active = categories.filter((c) => !c.archived && !c.merged_into)
  const exact = new Map(rules.map((r) => [`${r.pattern}|${r.kind}`, r]))
  const byKind = (k: string) => rules.filter((r) => r.kind === k && r.pattern.length >= 10).sort((a, b) => b.pattern.length - a.pattern.length)
  const catByName = (names: string[], kinds: string[]) => {
    for (const n of names) { const c = active.find((x) => x.name === n && kinds.includes(x.kind)); if (c) return c }
    return undefined
  }
  const blank = (kind: 'despesa' | 'receita', category_id: string, description: string | null, extra: Partial<Rule> = {}): Rule => ({
    id: `kw:${category_id}:${extra.transfer_account_id ?? ''}`, pattern: '', kind, category_id, description, asset_id: null, asset_entry_kind: null,
    project_id: null, debt_id: null, payer_id: null, transfer_account_id: null, auto: false, hits: 0, ...extra,
  })
  return (description: string, amount: number, accountId: string): Suggestion | undefined => {
    const kind = amount < 0 ? 'despesa' : 'receita'
    const n = finNorm(description)
    const e = exact.get(`${n}|${kind}`)
    if (e) return { ...e, source: 'regra' }
    // Parecida: uma descrição começa com a outra (ex.: "telefone pre pago" e "telefone pre pago claro").
    if (n.length >= 10) {
      const p = byKind(kind).find((r) => n.startsWith(r.pattern) || r.pattern.startsWith(n))
      if (p) return { ...p, source: 'parecida' }
    }
    // Aplicação/resgate de investimento do próprio banco: transferência com a conta do investimento.
    if (/\b(resgate|aplicacao|aplic)\b/.test(n)) {
      const cat = catByName(['Aplicação e resgate', 'Transferência entre contas'], ['transferencia'])
      if (cat) {
        const words = n.replace(/\b(resgate|aplicacao|aplic|automatico|automatica)\b/g, ' ').split(' ').filter((w) => w.length >= 2)
        const acc = accounts.filter((a) => a.id !== accountId && !a.archived)
          .map((a) => ({ a, score: words.filter((w) => has(finNorm(a.name), w)).length }))
          .filter((x) => x.score >= 2).sort((x, y) => y.score - x.score)[0]?.a
        return { ...blank(kind, cat.id, null, { transfer_account_id: acc?.id ?? null }), source: 'palavra' }
      }
    }
    for (const k of KEYWORDS) {
      if (k.kind !== 'ambos' && k.kind !== kind) continue
      if (!k.words.some((w) => has(n, w))) continue
      const cat = catByName(k.cats, [kind])
      if (cat) return { ...blank(kind, cat.id, null), source: 'palavra' }
    }
    return undefined
  }
}
