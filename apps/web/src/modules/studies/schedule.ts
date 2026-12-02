// Monta o cronograma de estudos no próprio aparelho (sem IA, custo zero).
// Regras: blocos do tamanho escolhido; mais tempo para o que é mais importante e com prova
// mais perto; alterna os temas; revisões curtas 1 e 7 dias depois de terminar um tema.
export interface Topic { id: string; title: string; subject: string | null; hours: number; priority: number; deadline: string | null; done: boolean }
export interface Prefs { mode: 'livre' | 'horarios'; minutes_per_day: number; weekdays: number[]; preferred_time: string | null; session_minutes: number; reviews: boolean }
export interface Slot { weekday: number; start_time: string; end_time: string }
export interface Planned { topic_id: string; kind: 'estudo' | 'revisao'; planned_on: string; start_time: string | null; minutes: number }

const toMin = (t: string) => { const [h, m] = t.slice(0, 5).split(':').map(Number); return h * 60 + m }
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
export const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
const dow = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay()
const diff = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000)
const REVIEW_MIN = 15

function windows(day: string, prefs: Prefs, slots: Slot[]) {
  const wd = dow(day)
  if (prefs.mode === 'horarios') {
    return slots.filter((s) => s.weekday === wd).map((s) => ({ start: toMin(s.start_time) as number | null, len: toMin(s.end_time) - toMin(s.start_time) })).sort((a, b) => (a.start ?? 0) - (b.start ?? 0))
  }
  if (!prefs.weekdays.includes(wd)) return []
  return [{ start: prefs.preferred_time ? toMin(prefs.preferred_time) : null, len: prefs.minutes_per_day }]
}

export function weeklyMinutes(prefs: Prefs, slots: Slot[]) {
  return prefs.mode === 'horarios'
    ? slots.reduce((s, x) => s + Math.max(0, toMin(x.end_time) - toMin(x.start_time)), 0)
    : prefs.minutes_per_day * prefs.weekdays.length
}

export function buildPlan(topics: Topic[], doneMin: Map<string, number>, prefs: Prefs, slots: Slot[], from: string) {
  const rem = new Map<string, number>()
  for (const t of topics) if (!t.done) { const r = Math.round(t.hours * 60) - (doneMin.get(t.id) ?? 0); if (r > 0) rem.set(t.id, r) }
  const byId = new Map(topics.map((t) => [t.id, t]))
  const sessions: Planned[] = []
  const reviews = new Map<string, string[]>()
  const hardEnd = addDays(from, 365)
  const lastDeadline = topics.reduce<string | null>((m, t) => (t.deadline && (!m || t.deadline > m) ? t.deadline : m), null)
  const horizon = Math.max(30, lastDeadline ? diff(from, lastDeadline) : 60)
  const block = Math.max(15, prefs.session_minutes)
  let last: string | null = null
  if (!weeklyMinutes(prefs, slots)) return { sessions, late: [...rem.keys()].map((id) => byId.get(id)!), end: null as string | null }

  for (let day = from; day <= hardEnd; day = addDays(day, 1)) {
    const pendingReviews = reviews.get(day) ?? []
    if (!rem.size && !pendingReviews.length && ![...reviews.keys()].some((k) => k > day)) break
    for (const w of windows(day, prefs, slots)) {
      let cursor = w.start, left = w.len
      const place = (topic_id: string, kind: Planned['kind'], minutes: number) => {
        sessions.push({ topic_id, kind, planned_on: day, start_time: cursor == null ? null : toTime(cursor), minutes })
        left -= minutes; if (cursor != null) cursor += minutes
      }
      while (pendingReviews.length && left >= REVIEW_MIN) place(pendingReviews.shift()!, 'revisao', REVIEW_MIN)
      while (left >= 15 && rem.size) {
        const cands = [...rem.keys()].filter((id) => { const d = byId.get(id)!.deadline; return !d || day <= d })
        if (!cands.length) break
        const score = (id: string) => {
          const t = byId.get(id)!
          const daysLeft = t.deadline ? Math.max(1, diff(day, t.deadline) + 1) : horizon
          return (t.priority === 3 ? 3 : t.priority === 2 ? 2 : 1) * rem.get(id)! / daysLeft
        }
        cands.sort((a, b) => score(b) - score(a))
        // Alterna temas para não cansar, exceto quando o primeiro tem prova perto (até 14 dias).
        const top = byId.get(cands[0])!
        const urgent = !!top.deadline && diff(day, top.deadline) <= 14
        const pick: string = cands.length > 1 && cands[0] === last && !urgent ? cands[1] : cands[0]
        const minutes = Math.min(block, left, rem.get(pick)!)
        if (minutes < 15 && minutes < rem.get(pick)!) break
        place(pick, 'estudo', minutes)
        last = pick
        const r = rem.get(pick)! - minutes
        if (r <= 0) {
          rem.delete(pick)
          if (prefs.reviews) for (const n of [1, 7]) { const d = addDays(day, n); reviews.set(d, [...(reviews.get(d) ?? []), pick]) }
        } else rem.set(pick, r)
      }
    }
    // Revisão que não coube hoje passa para o próximo dia.
    if (pendingReviews.length) { const d = addDays(day, 1); reviews.set(d, [...pendingReviews, ...(reviews.get(d) ?? [])]) }
    reviews.delete(day)
  }
  const lastByTopic = new Map<string, string>()
  for (const s of sessions) if (s.kind === 'estudo') lastByTopic.set(s.topic_id, s.planned_on)
  const late = topics.filter((t) => !t.done && t.deadline && (rem.has(t.id) || (lastByTopic.get(t.id) ?? '') > t.deadline))
  const end = sessions.length ? sessions[sessions.length - 1].planned_on : null
  return { sessions, late, end }
}
