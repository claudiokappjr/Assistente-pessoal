// Registro do custo de cada chamada de IA (só números: função, modelo e tokens).
// Serve para a calculadora de planos usar o consumo real, e para os limites do plano.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'

export interface Usage { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number }

export async function logUsage(db: SupabaseClient, owner: string | null | undefined, fn: string, model: string, usage: Usage | null | undefined) {
  if (!usage) return
  const { error } = await db.from('ai_usage_log').insert({
    owner_id: owner ?? null, fn, model,
    tokens_in: (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0),
    tokens_out: usage.output_tokens ?? 0,
  })
  if (error) console.error('ai_usage_log', error.message)
}

/** Limite de PDFs do plano no mês. Se não conseguir conferir, deixa passar (não trava a pessoa por erro nosso). */
export async function pdfQuota(db: SupabaseClient, owner: string): Promise<{ allowed: boolean; used: number; limit: number | null }> {
  const { data, error } = await db.rpc('ai_quota_check', { _user: owner, _kind: 'pdf' })
  if (error || !data) { console.error('ai_quota_check', error?.message); return { allowed: true, used: 0, limit: null } }
  return data as { allowed: boolean; used: number; limit: number | null }
}
export const pdfLimitMessage = (q: { used: number; limit: number | null }) =>
  `Você já usou as ${q.limit} leituras de arquivo do seu plano neste mês. O limite renova no dia 1º; para ler mais agora, mude de plano em Configurações.`
