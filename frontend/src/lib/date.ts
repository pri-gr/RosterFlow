// The date the UI treats as "today": the real date, or the nearest roster date when no roster exists around it.
// Set once from the server's /meta focus_date before the app renders.
export let TODAY = new Date().toISOString().slice(0, 10)
export function setToday(d: string) {
  TODAY = d
}

export function toDate(s: string) {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

export function fmt(d: Date) {
  return d.toISOString().slice(0, 10)
}

export function addDays(s: string, n: number) {
  const d = toDate(s)
  d.setUTCDate(d.getUTCDate() + n)
  return fmt(d)
}

export function startOfWeek(s: string) {
  const dow = (toDate(s).getUTCDay() + 6) % 7
  return addDays(s, -dow)
}

export function weekDays(start: string) {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}

export function diffDays(a: string, b: string) {
  return Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86400000)
}

export function dateRange(a: string, b: string) {
  const n = diffDays(a, b)
  return Array.from({ length: n + 1 }, (_, i) => addDays(a, i))
}

export function label(s: string, opts: Intl.DateTimeFormatOptions) {
  return toDate(s).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts })
}

export const shortDate = (s: string) => label(s, { month: 'short', day: 'numeric' })
export const weekday = (s: string) => label(s, { weekday: 'short' })

export function rangeLabel(a: string, b: string) {
  if (a === b) return label(a, { month: 'short', day: 'numeric', year: 'numeric' })
  const sameMonth = a.slice(0, 7) === b.slice(0, 7)
  return sameMonth
    ? `${label(a, { month: 'short', day: 'numeric' })} – ${Number(b.slice(8, 10))}, ${b.slice(0, 4)}`
    : `${shortDate(a)} – ${label(b, { month: 'short', day: 'numeric', year: 'numeric' })}`
}

export function hoursBetween(start: string, end: string) {
  const [sh, sm] = start.split(':').map(Number)
  const [eh, em] = end.split(':').map(Number)
  let mins = eh * 60 + em - (sh * 60 + sm)
  if (mins <= 0) mins += 24 * 60
  return mins / 60
}
