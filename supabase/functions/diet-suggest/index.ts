// Sugere um cardápio de um dia que bate com as metas do usuário (calorias e
// macronutrientes), respeitando o objetivo e as preferências/restrições.
// Grava a sugestão em wellness_goals.diet_suggestion. É uma SUGESTÃO, não prescrição.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { logUsage } from '../_shared/usage.ts'

const MODEL = Deno.env.get('DIET_MODEL') ?? 'claude-sonnet-5-5'
// Sorteio de 3 receitas: modelo rápido e barato.
const SURPRISE_MODEL = Deno.env.get('SURPRISE_MODEL') ?? 'claude-haiku-5-5'
const SURPRISE_TYPES: Record<string, string> = {
  bolo: 'um bolo caseiro (pode ser de caneca, de liquidificador ou de forma), mais leve que o tradicional',
  cafe: 'algo para o café da manhã', almoco: 'um almoço', janta: 'uma janta', lanche: 'um lanche da tarde',
  doce: 'um doce ou sobremesa mais saudável', qualquer: 'qualquer refeição do dia, uma de cada tipo',
}
// Temas sorteados no servidor para as sugestões variarem de verdade a cada sorteio.
const THEMES = ['comida de vó', 'cozinha mineira', 'cozinha nordestina', 'cozinha italiana caseira', 'cozinha árabe', 'cozinha japonesa simples',
  'cozinha mexicana', 'receitas de uma panela só', 'receitas de airfryer', 'receitas de 15 minutos', 'cozinha do sul do Brasil', 'cozinha baiana',
  'receitas com o que sobrou na geladeira', 'cozinha mediterrânea', 'receitas de forno', 'cozinha peruana', 'receitas com frutas da estação', 'cozinha portuguesa']
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['meals', 'tips', 'correlations'],
  properties: {
    meals: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['meal', 'time', 'items'],
        properties: {
          meal: { type: 'string', enum: ['Café da manhã', 'Lanche da manhã', 'Almoço', 'Lanche da tarde', 'Jantar', 'Ceia'] },
          time: { type: 'string', description: 'Horário sugerido HH:MM' },
          items: {
            type: 'array',
            items: {
              type: 'object', additionalProperties: false, required: ['food', 'portion', 'kcal', 'protein_g', 'carbs_g', 'fat_g'],
              properties: {
                food: { type: 'string' }, portion: { type: 'string', description: 'Medida caseira e gramas, ex.: "4 colheres de sopa (100 g)"' },
                kcal: { type: 'number' }, protein_g: { type: 'number' }, carbs_g: { type: 'number' }, fat_g: { type: 'number' },
              },
            },
          },
        },
      },
    },
    tips: { type: 'array', items: { type: 'string' }, description: '2 a 4 dicas práticas curtas ligadas ao objetivo.' },
    correlations: {
      type: 'array',
      description: 'Uma entrada para cada dado da pessoa que mudou o cardápio (exames, treinos, sono, anamnese). Vazio se nada foi usado.',
      items: {
        type: 'object', additionalProperties: false, required: ['source', 'finding', 'adjustment'],
        properties: {
          source: { type: 'string', enum: ['exames', 'treinos', 'sono', 'anamnese'] },
          finding: { type: 'string', description: 'O que foi visto nos dados, em linguagem simples (ex.: "Colesterol LDL acima da referência no exame de 10/11").' },
          adjustment: { type: 'string', description: 'O que mudou no cardápio por causa disso (ex.: "mais aveia, feijão e peixe; menos fritura").' },
        },
      },
    },
  },
}
const GOAL_LABEL: Record<string, string> = {
  perder_gordura: 'perder gordura preservando massa muscular', perder_peso: 'perder peso', ganhar_massa: 'ganhar massa muscular',
  recomposicao: 'recomposição corporal', manter: 'manter o peso com alimentação saudável', condicionamento: 'melhorar o condicionamento físico',
}
const r1 = (n: number) => Math.round((Number(n) || 0) * 10) / 10

const UNITS = ['g', 'kg', 'ml', 'l', 'unid', 'colher_sopa', 'colher_cha', 'xicara', 'pitada', 'a_gosto']
const MEALS = ['cafe', 'lanche', 'almoco', 'jantar']
const RECIPES_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['recipes'],
  properties: {
    recipes: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['title', 'meal_types', 'servings', 'prep_minutes', 'kcal_per_serving', 'protein_g_per_serving', 'why', 'ingredients', 'instructions'],
        properties: {
          title: { type: 'string' },
          meal_types: { type: 'array', items: { type: 'string', enum: MEALS } },
          servings: { type: 'number' }, prep_minutes: { type: 'integer' },
          kcal_per_serving: { type: 'number' }, protein_g_per_serving: { type: 'number' },
          why: { type: 'string', description: 'Uma frase: por que combina com o objetivo e o histórico da pessoa.' },
          ingredients: {
            type: 'array',
            items: { type: 'object', additionalProperties: false, required: ['name', 'quantity', 'unit'],
              properties: { name: { type: 'string' }, quantity: { type: 'number', description: '0 se a gosto' }, unit: { type: 'string', enum: UNITS } } },
          },
          instructions: { type: 'string', description: 'Modo de preparo em passos curtos numerados.' },
        },
      },
    },
  },
}

/** Anamnese única (nascimento, histórico familiar, condições, alergias, restrições) em texto para a IA. */
// deno-lint-ignore no-explicit-any
function anamnese(h: any, g: any) {
  if (!h && !g) return 'Sem anamnese preenchida.'
  const age = h?.birth_date ? Math.floor((Date.now() - new Date(h.birth_date).getTime()) / (365.25 * 864e5)) : null
  const fam = (h?.family_history ?? []).map((x: { condition: string; who: string }) => (x.who ? `${x.condition} (${x.who})` : x.condition))
  return [
    [age && `${age} anos`, h?.sex ?? g?.sex, (h?.height_cm ?? g?.height_cm) && `${h?.height_cm ?? g?.height_cm} cm`, g?.weight_kg && `${g.weight_kg} kg`].filter(Boolean).join(', '),
    fam.length ? `Doenças na família (predisposições; prefira escolhas que ajudem a prevenir): ${fam.join(', ')}.` : '',
    h?.conditions?.length ? `Condições de saúde informadas: ${h.conditions.join(', ')}.` : '',
    h?.allergies?.length ? `ALERGIAS/INTOLERÂNCIAS (nunca usar): ${h.allergies.join(', ')}.` : '',
    h?.dietary_restrictions?.length ? `Restrições/escolhas alimentares (respeite à risca): ${h.dietary_restrictions.join(', ')}.` : '',
  ].filter(Boolean).join('\n')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405)
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const token = req.headers.get('Authorization')?.replace('Bearer ', '') ?? ''
  const { data: auth } = await db.auth.getUser(token)
  const user = auth?.user
  if (!user) return json({ error: 'Não autenticado' }, 401)
  const { count: active } = await db.from('subscriptions').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('status', 'active')
  if (!active) return json({ error: 'Sua assinatura não está ativa.' }, 402)

  let mode = 'dia', meal = 'todas', tipo = 'qualquer', sentindo = ''
  try {
    const b = await req.json()
    mode = b?.mode === 'receitas' || b?.mode === 'sorteio' ? b.mode : 'dia'
    meal = MEALS.includes(b?.meal) ? b.meal : 'todas'
    tipo = SURPRISE_TYPES[b?.tipo] ? b.tipo : 'qualquer'
    sentindo = String(b?.sentindo ?? '').replace(/\s+/g, ' ').trim().slice(0, 300)
  } catch { /* corpo vazio = cardápio do dia */ }
  const { data: g } = await db.from('wellness_goals').select('*').eq('owner_id', user.id).maybeSingle()
  const { data: h } = await db.from('health_profile').select('*').eq('owner_id', user.id).maybeSingle()
  if (!Deno.env.get('ANTHROPIC_API_KEY')) return json({ error: 'IA não configurada' }, 503)

  // Sugestões de receitas saudáveis para a pessoa escolher e montar a semana.
  if (mode === 'receitas' || mode === 'sorteio') {
    const sorteio = mode === 'sorteio'
    const theme = THEMES[Math.floor(Math.random() * THEMES.length)]
    const ask = [
      sorteio
        ? [`A pessoa está sem ideia do que fazer. Sorteie 3 receitas DIFERENTES entre si para ${SURPRISE_TYPES[tipo]}.`,
           sentindo ? `Ela contou como está ou do que tem vontade (use como inspiração; não é pedido médico): "${sentindo}"` : '',
           `Para variar, inspire-se em: ${theme} (sem forçar, se não combinar).`,
           'Em "why", escreva uma frase curta e simpática dizendo por que essa receita combina com o pedido.',
           'Use meal_types coerentes (bolo e doce: lanche e/ou cafe).'].filter(Boolean).join('\n')
        : meal === 'todas' ? 'Sugira 8 receitas: 2 de café da manhã (cafe), 2 de lanche da tarde (lanche), 2 de almoço (almoco) e 2 de jantar (jantar).' : `Sugira 6 receitas para a refeição "${meal}".`,
      g?.goal_type ? `Objetivo: ${GOAL_LABEL[g.goal_type] ?? 'alimentação saudável'}.` : 'Objetivo: alimentação saudável.',
      g?.kcal_day ? `Meta diária: ${g.kcal_day} kcal (as porções devem caber nessa meta).` : '',
      g?.diet_preferences ? `Preferências: ${g.diet_preferences}` : '',
      anamnese(h, g),
    ].filter(Boolean).join('\n')
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': Deno.env.get('ANTHROPIC_API_KEY')!, 'anthropic-version': '2026-10-21', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: sorteio ? SURPRISE_MODEL : MODEL, max_tokens: sorteio ? 4000 : 8000,
        system: `Você sugere receitas caseiras brasileiras saudáveis, simples, baratas e gostosas, com ingredientes de supermercado comum.
Se a pessoa descrever um sentimento difícil, responda só com receitas acolhedoras e simples, sem comentar saúde mental.
Regras: valores aproximados pela tabela TACO; quantidades em medidas da lista de unidades; modo de preparo curto; respeitar alergias e restrições SEMPRE; levar em conta as predisposições familiares (ex.: menos açúcar se há diabetes na família, menos sal se há pressão alta, mais fibras e gorduras boas se há doença do coração); variar as proteínas; nada de suplementos; sem promessas de cura. São sugestões, não prescrição.`,
        output_config: { format: { type: 'json_schema', schema: RECIPES_SCHEMA } },
        messages: [{ role: 'user', content: ask }],
      }),
    })
    const body = await res.json()
    await logUsage(db, user.id, sorteio ? 'recipe-surprise' : 'diet-suggest', sorteio ? SURPRISE_MODEL : MODEL, body?.usage)
    if (!res.ok) { console.error('diet-suggest receitas', res.status, body?.error?.message); return json({ error: 'Não consegui sugerir agora. Tente de novo.' }, 502) }
    let out
    try { out = JSON.parse(body.content?.find((c: { type: string }) => c.type === 'text')?.text ?? '') } catch { return json({ error: 'Resposta inválida da IA.' }, 502) }
    // deno-lint-ignore no-explicit-any
    const recipes = (out.recipes ?? []).map((r: any) => ({
      title: String(r.title).slice(0, 120), meal_types: (r.meal_types ?? []).filter((m: string) => MEALS.includes(m)),
      servings: Math.max(1, Number(r.servings) || 1), prep_minutes: Number(r.prep_minutes) || null,
      kcal_per_serving: r1(r.kcal_per_serving), protein_g_per_serving: r1(r.protein_g_per_serving), why: String(r.why ?? ''),
      // deno-lint-ignore no-explicit-any
      ingredients: (r.ingredients ?? []).map((i: any) => ({ name: String(i.name), unit: UNITS.includes(i.unit) ? i.unit : 'unid', quantity: i.unit === 'a_gosto' || !(Number(i.quantity) > 0) ? null : Number(i.quantity) })),
      instructions: String(r.instructions ?? ''),
    })).filter((r: { meal_types: string[]; ingredients: unknown[] }) => r.meal_types.length && r.ingredients.length)
    return json({ recipes: sorteio ? recipes.slice(0, 3) : recipes })
  }

  if (!g?.kcal_day) return json({ error: 'Defina suas metas primeiro (botão Metas).' }, 400)

  // Dados registrados pela própria pessoa que ajudam a ajustar o cardápio.
  const since = (d: number) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10)
  const [labs, ex, sl] = await Promise.all([
    db.from('lab_results').select('marker, value, value_text, unit, ref_low, ref_high, ref_text, flag, measured_on, lab_exams!inner(collected_on)')
      .eq('owner_id', user.id).eq('is_previous', false).gte('lab_exams.collected_on', since(365)).order('created_at', { ascending: false }).limit(300),
    db.from('exercise_logs').select('activity, performed_on, duration_min, kcal, intensity').eq('owner_id', user.id).gte('performed_on', since(30)),
    db.from('sleep_logs').select('night_of, bed_time, try_sleep_time, latency_min, waso_min, wake_time, quality').eq('owner_id', user.id).gte('night_of', since(14)),
  ])
  // Exames: só o resultado mais recente de cada marcador, e só os fora da faixa (ou marcados como alterados).
  const seen = new Set<string>()
  const altered: string[] = []
  // deno-lint-ignore no-explicit-any
  for (const r of (labs.data ?? []) as any[]) {
    const k = String(r.marker).toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    const v = r.value != null ? Number(r.value) : null
    const flagged = ['alto', 'baixo', 'alterado'].includes(String(r.flag ?? '').toLowerCase())
    const out = flagged || (r.flag !== 'normal' && v != null && ((r.ref_low != null && v < Number(r.ref_low)) || (r.ref_high != null && v > Number(r.ref_high))))
    if (!out) continue
    const date = r.lab_exams?.collected_on ?? r.measured_on
    altered.push(`${r.marker}: ${v ?? r.value_text ?? ''} ${r.unit ?? ''} (referência ${r.ref_text ?? [r.ref_low, r.ref_high].filter((x: unknown) => x != null).join(' a ')}${date ? `; exame de ${String(date).split('-').reverse().join('/')}` : ''})`)
  }
  // deno-lint-ignore no-explicit-any
  const exRows = (ex.data ?? []) as any[]
  const exDays = new Set(exRows.map((r) => r.performed_on)).size
  const exMin = exRows.reduce((a, r) => a + Number(r.duration_min ?? 0), 0)
  const exKcal = exRows.reduce((a, r) => a + Number(r.kcal ?? 0), 0)
  const acts = [...new Set(exRows.map((r) => String(r.activity).toLowerCase()))].slice(0, 6)
  const toMin = (t: string | null) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null)
  // deno-lint-ignore no-explicit-any
  const nights = ((sl.data ?? []) as any[]).map((n) => {
    const start = toMin(n.try_sleep_time) ?? toMin(n.bed_time)!
    return { min: Math.max(0, ((toMin(n.wake_time)! - start + 1440) % 1440) - (n.latency_min ?? 0) - (n.waso_min ?? 0)), q: n.quality as number | null }
  })
  const avgSleep = nights.length ? nights.reduce((a, n) => a + n.min, 0) / nights.length : 0
  const qs = nights.filter((n) => n.q).map((n) => n.q!)
  const context = [
    altered.length ? `Exames de sangue da pessoa (últimos 12 meses), só os resultados FORA da referência:\n- ${altered.slice(0, 25).join('\n- ')}` : (seen.size ? 'Exames de sangue recentes: todos os marcadores dentro da referência.' : ''),
    exRows.length ? `Treinos registrados nos últimos 30 dias: ${exDays} dias de treino, ${Math.round(exMin)} min no total, ~${Math.round(exKcal)} kcal gastas; atividades: ${acts.join(', ')}.` : 'Nenhum treino registrado nos últimos 30 dias.',
    nights.length >= 3 ? `Sono registrado (${nights.length} noites nas últimas 2 semanas): média de ${Math.floor(avgSleep / 60)}h${String(Math.round(avgSleep % 60)).padStart(2, '0')} por noite${qs.length ? `, qualidade média ${(qs.reduce((a, b) => a + b, 0) / qs.length).toFixed(1)} de 5` : ''}.` : '',
  ].filter(Boolean).join('\n')

  const prompt = [
    `Objetivo: ${GOAL_LABEL[g.goal_type] ?? 'alimentação saudável'}.`,
    `Meta diária: ${g.kcal_day} kcal; proteína ${g.protein_g_day ?? '-'} g; carboidratos ${g.carbs_g_day ?? '-'} g; gorduras ${g.fat_g_day ?? '-'} g.`,
    g.weight_kg ? `Peso: ${g.weight_kg} kg.` : '',
    g.diet_preferences ? `Preferências e restrições (respeite à risca): ${g.diet_preferences}` : 'Sem restrições informadas.',
    anamnese(h, g),
    context,
  ].filter(Boolean).join('\n')

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': Deno.env.get('ANTHROPIC_API_KEY')!, 'anthropic-version': '2026-10-21', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODEL, max_tokens: 6000,
      system: `Você monta cardápios de exemplo para brasileiros, com comida de verdade, simples e acessível (arroz, feijão, ovos, frango, frutas, legumes, pão, iogurte etc.), usando a tabela TACO para os valores.
Regras: 4 a 6 refeições; somar perto da meta (±5% nas calorias, ±10% em cada macronutriente); porções em medida caseira com gramas; respeitar preferências, restrições e alergias informadas; levar em conta as predisposições familiares (ex.: menos açúcar se há diabetes na família, menos sal se há pressão alta); nada de suplementos ou medicamentos; sem promessas. É um exemplo de um dia, não uma prescrição.
Use também os dados registrados pela pessoa, com cuidado e sem diagnosticar:
- Exames fora da referência: ajuste os alimentos de forma conservadora e conhecida (ex.: glicose ou hemoglobina glicada alta → menos açúcar e farinha branca, mais fibras; LDL/triglicerídeos altos → menos fritura e gordura saturada, mais aveia, feijão, peixe; ferritina/ferro baixos → fontes de ferro com vitamina C; vitamina D baixa → peixes e ovos, sem suplementar; ácido úrico alto → menos carne vermelha e bebida alcoólica). Nunca diga que a pessoa tem uma doença.
- Treinos: com treinos frequentes, distribua bem a proteína ao longo do dia e coloque carboidrato perto do horário de treino; sem treinos, não aumente calorias.
- Sono curto ou ruim: jantar mais leve e mais cedo, sem cafeína à tarde.
Em "correlations", explique cada ajuste que você fez por causa desses dados (fonte, o que viu, o que mudou). Se um dado não mudou nada, não inclua.`,
      output_config: { format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: prompt }],
    }),
  })
  const body = await res.json()
  await logUsage(db, user.id, 'diet-suggest', MODEL, body?.usage)
  if (!res.ok) { console.error('diet-suggest', res.status, body?.error?.message); return json({ error: 'Não consegui montar a sugestão agora. Tente de novo.' }, 502) }
  let out
  try { out = JSON.parse(body.content?.find((c: { type: string }) => c.type === 'text')?.text ?? '') } catch { return json({ error: 'Resposta inválida da IA.' }, 502) }

  type Item = { food: string; portion: string; kcal: number; protein_g: number; carbs_g: number; fat_g: number }
  const meals = (out.meals ?? []).map((m: { meal: string; time: string; items: Item[] }) => {
    const items = (m.items ?? []).map((i) => ({ food: String(i.food), portion: String(i.portion), kcal: r1(i.kcal), protein_g: r1(i.protein_g), carbs_g: r1(i.carbs_g), fat_g: r1(i.fat_g) }))
    const sum = (k: keyof Omit<Item, 'food' | 'portion'>) => r1(items.reduce((s, i) => s + i[k], 0))
    return { meal: m.meal, time: m.time, items, kcal: sum('kcal'), protein_g: sum('protein_g'), carbs_g: sum('carbs_g'), fat_g: sum('fat_g') }
  })
  const total = (k: string) => r1(meals.reduce((s: number, m: Record<string, number>) => s + m[k], 0))
  const suggestion = {
    meals, tips: (out.tips ?? []).slice(0, 4),
    // deno-lint-ignore no-explicit-any
    correlations: (out.correlations ?? []).slice(0, 8).map((c: any) => ({ source: String(c.source), finding: String(c.finding).slice(0, 300), adjustment: String(c.adjustment).slice(0, 300) })),
    used: { exames: seen.size > 0, exames_alterados: altered.length, treinos_dias: exDays, sono_noites: nights.length },
    totals: { kcal: total('kcal'), protein_g: total('protein_g'), carbs_g: total('carbs_g'), fat_g: total('fat_g') },
    goal: { kcal: g.kcal_day, protein_g: g.protein_g_day, carbs_g: g.carbs_g_day, fat_g: g.fat_g_day, goal_type: g.goal_type },
  }
  await db.from('wellness_goals').update({ diet_suggestion: suggestion, diet_generated_at: new Date().toISOString() }).eq('owner_id', user.id)
  return json(suggestion)
})
