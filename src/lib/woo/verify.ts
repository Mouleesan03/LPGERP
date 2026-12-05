import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'

/** WooCommerce signs each webhook body: base64(HMAC-SHA256(rawBody, secret)). */
export function verifyWooSignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature) return false
  const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest()
  let given: Buffer
  try {
    given = Buffer.from(signature, 'base64')
  } catch {
    return false
  }
  return given.length === expected.length && timingSafeEqual(given, expected)
}
