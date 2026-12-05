/** Normalise UK phone numbers to E.164 (+447700900123) so the same customer always matches. */
export function normalizePhone(raw: string | null | undefined): string {
  if (!raw) return ''
  let d = raw.replace(/[^\d+]/g, '')
  if (d.startsWith('00')) d = '+' + d.slice(2)
  if (d.startsWith('+')) return d
  if (d.startsWith('44')) return '+' + d
  if (d.startsWith('0')) return '+44' + d.slice(1)
  return d ? '+44' + d : ''
}
