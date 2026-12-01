// Arcanos maiores do tarô, com leituras curtas para reflexão (sem IA, custo zero).
export interface Card { n: number; name: string; emoji: string; keywords: string; text: string }

export const MAJOR_ARCANA: Card[] = [
  { n: 0, name: 'O Louco', emoji: '🎒', keywords: 'começo, coragem, leveza', text: 'Um passo novo pede confiança. Experimente sem precisar ter todas as respostas.' },
  { n: 1, name: 'O Mago', emoji: '🪄', keywords: 'iniciativa, habilidade, foco', text: 'Você já tem as ferramentas. Escolha uma coisa e coloque a mão na massa hoje.' },
  { n: 2, name: 'A Sacerdotisa', emoji: '🌙', keywords: 'intuição, silêncio, escuta', text: 'Antes de decidir, escute o que você sente. A resposta pode vir no silêncio.' },
  { n: 3, name: 'A Imperatriz', emoji: '🌿', keywords: 'cuidado, abundância, criação', text: 'Cuide de você como cuidaria de um jardim: com paciência, água e luz.' },
  { n: 4, name: 'O Imperador', emoji: '🏛️', keywords: 'estrutura, limites, organização', text: 'Um pouco de ordem traz liberdade. Defina uma regra simples e siga.' },
  { n: 5, name: 'O Hierofante', emoji: '📜', keywords: 'aprendizado, tradição, conselho', text: 'Vale ouvir alguém mais experiente. Aprender também é avançar.' },
  { n: 6, name: 'Os Enamorados', emoji: '💞', keywords: 'escolhas, valores, vínculos', text: 'Uma escolha do coração. Pergunte-se o que combina com quem você quer ser.' },
  { n: 7, name: 'O Carro', emoji: '🏇', keywords: 'determinação, direção, avanço', text: 'Segure as rédeas e siga em frente. Constância vence a pressa.' },
  { n: 8, name: 'A Força', emoji: '🦁', keywords: 'coragem gentil, paciência, autocontrole', text: 'Força de verdade é calma. Trate seus desafios com firmeza e carinho.' },
  { n: 9, name: 'O Eremita', emoji: '🏮', keywords: 'reflexão, pausa, sabedoria', text: 'Um tempo só seu ilumina o caminho. Desacelere um pouco hoje.' },
  { n: 10, name: 'A Roda da Fortuna', emoji: '🎡', keywords: 'ciclos, mudança, oportunidade', text: 'Tudo gira. Aproveite o movimento e não se apegue ao que já passou.' },
  { n: 11, name: 'A Justiça', emoji: '⚖️', keywords: 'equilíbrio, verdade, responsabilidade', text: 'Seja justo com os outros e com você. Equilíbrio é uma escolha diária.' },
  { n: 12, name: 'O Enforcado', emoji: '🙃', keywords: 'outro ponto de vista, espera, entrega', text: 'Mude o ângulo. Às vezes parar um pouco mostra o que correr não deixava ver.' },
  { n: 13, name: 'A Morte', emoji: '🍂', keywords: 'fim de ciclo, transformação, renovação', text: 'Algo se encerra para algo novo nascer. Solte o que já cumpriu seu papel.' },
  { n: 14, name: 'A Temperança', emoji: '🫗', keywords: 'moderação, harmonia, paciência', text: 'Nem oito nem oitenta. A medida certa traz paz.' },
  { n: 15, name: 'O Diabo', emoji: '⛓️', keywords: 'apegos, hábitos, consciência', text: 'Repare em um hábito que te prende. Enxergar já é o começo da liberdade.' },
  { n: 16, name: 'A Torre', emoji: '⚡', keywords: 'mudança súbita, verdade, reconstrução', text: 'O inesperado também limpa o terreno. Reconstrua com bases mais firmes.' },
  { n: 17, name: 'A Estrela', emoji: '⭐', keywords: 'esperança, inspiração, cura', text: 'Há luz no caminho. Renove a esperança e cuide do que te inspira.' },
  { n: 18, name: 'A Lua', emoji: '🌕', keywords: 'emoções, sonhos, incerteza', text: 'Nem tudo está claro agora, e tudo bem. Observe seus sentimentos sem pressa.' },
  { n: 19, name: 'O Sol', emoji: '☀️', keywords: 'alegria, vitalidade, sucesso', text: 'Dia de brilhar. Celebre algo bom, por menor que pareça.' },
  { n: 20, name: 'O Julgamento', emoji: '📯', keywords: 'despertar, balanço, recomeço', text: 'Olhe para trás com carinho e decida o próximo passo com clareza.' },
  { n: 21, name: 'O Mundo', emoji: '🌍', keywords: 'conclusão, realização, integração', text: 'Um ciclo se completa. Reconheça o quanto você já caminhou.' },
]

/** Número estável de 0 a n-1 a partir de um texto (mesma pessoa + mesmo dia = mesma carta). */
export function pick(seed: string, n: number) {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619) }
  return (h >>> 0) % n
}

export const SIGNS: { key: string; name: string; emoji: string; from: [number, number] }[] = [
  { key: 'capricornio', name: 'Capricórnio', emoji: '♑', from: [12, 22] }, { key: 'aquario', name: 'Aquário', emoji: '♒', from: [1, 20] },
  { key: 'peixes', name: 'Peixes', emoji: '♓', from: [2, 19] }, { key: 'aries', name: 'Áries', emoji: '♈', from: [3, 21] },
  { key: 'touro', name: 'Touro', emoji: '♉', from: [4, 20] }, { key: 'gemeos', name: 'Gêmeos', emoji: '♊', from: [5, 21] },
  { key: 'cancer', name: 'Câncer', emoji: '♋', from: [6, 21] }, { key: 'leao', name: 'Leão', emoji: '♌', from: [7, 23] },
  { key: 'virgem', name: 'Virgem', emoji: '♍', from: [8, 23] }, { key: 'libra', name: 'Libra', emoji: '♎', from: [9, 23] },
  { key: 'escorpiao', name: 'Escorpião', emoji: '♏', from: [10, 23] }, { key: 'sagitario', name: 'Sagitário', emoji: '♐', from: [11, 22] },
]

/** Signo solar pela data de nascimento (AAAA-MM-DD). */
export function signOf(birth: string | null | undefined) {
  if (!birth) return null
  const m = Number(birth.slice(5, 7)), d = Number(birth.slice(8, 10))
  const v = m * 100 + d
  const order = [...SIGNS].sort((a, b) => (a.from[0] * 100 + a.from[1]) - (b.from[0] * 100 + b.from[1]))
  let s = order[order.length - 1] // capricórnio cobre o fim de dezembro e o começo de janeiro
  for (const x of order) if (v >= x.from[0] * 100 + x.from[1]) s = x
  return s
}

// Frases de reserva (só se o conteúdo do mês ainda não estiver pronto).
export const FALLBACK_PHRASES = [
  'Um passo de cada vez ainda é andar para a frente.',
  'Cuidar de você hoje é um presente para o seu amanhã.',
  'Feito é melhor que perfeito: comece pelo pequeno.',
  'Você não precisa dar conta de tudo, só do próximo passo.',
  'Respire fundo: o dia de hoje cabe dentro de você.',
  'Pequenas escolhas diárias constroem grandes mudanças.',
  'Gentileza com você também é disciplina.',
]
