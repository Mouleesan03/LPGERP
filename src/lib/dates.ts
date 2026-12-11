/**
 * Delivery-day rules in the business's own timezone (Europe/London, BST/GMT aware):
 * orders placed after the cut-off (default 14:00) or on a non-working day go to the
 * next working day.
 */
function partsIn(tz: string, d: Date) {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
  })
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]))
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour, mm: +p.minute }
}

const isoDay = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`

export function suggestedDeliveryDate(opts: { now?: Date; timezone?: string; cutoff?: string; workingDays?: number[] } = {}): string {
  const tz = opts.timezone ?? 'Europe/London'
  const [ch, cm] = (opts.cutoff ?? '14:00').split(':').map(Number)
  const working = opts.workingDays ?? [1, 2, 3, 4, 5]
  const p = partsIn(tz, opts.now ?? new Date())
  // calendar arithmetic on a UTC date to avoid DST drift
  const day = new Date(Date.UTC(p.y, p.m - 1, p.d))
  const afterCutoff = p.hh > ch || (p.hh === ch && p.mm >= cm)
  if (afterCutoff) day.setUTCDate(day.getUTCDate() + 1)
  for (let i = 0; i < 7 && !working.includes(day.getUTCDay() === 0 ? 7 : day.getUTCDay()); i++) {
    day.setUTCDate(day.getUTCDate() + 1)
  }
  return isoDay(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate())
}

export function todayIn(tz = 'Europe/London', now = new Date()) {
  const p = partsIn(tz, now)
  return isoDay(p.y, p.m, p.d)
}

export function formatDay(iso: string | null | undefined, tz = 'Europe/London') {
  if (!iso) return '–'
  const today = todayIn(tz)
  if (iso === today) return 'Today'
  const d = new Date(iso + 'T12:00:00Z')
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
}

export function formatDateTime(ts: string | null | undefined, tz = 'Europe/London') {
  if (!ts) return '–'
  return new Date(ts).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: tz })
}

export function timeAgo(ts: string | null | undefined) {
  if (!ts) return 'never'
  const s = Math.max(0, (Date.now() - new Date(ts).getTime()) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return `${Math.floor(s / 86400)} d ago`
}

/** Start of a local day (e.g. London midnight) as a UTC timestamp, for filtering timestamps by day. */
export function startOfDayUtc(day: string, tz = 'Europe/London') {
  const guess = new Date(`${day}T00:00:00Z`)
  const p = partsIn(tz, guess)
  const local = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm)
  return new Date(guess.getTime() - (local - guess.getTime())).toISOString()
}
/** Local calendar day of a timestamp. */
export const dayOf = (ts: string, tz = 'Europe/London') => todayIn(tz, new Date(ts))
