'use server'
import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { requireDriver } from '@/lib/auth'
import { MAP_COOKIE } from '@/lib/phone'


/** The driver's sat nav app, remembered on this phone for a year. */
export async function setMapApp(form: FormData) {
  await requireDriver()
  const app = form.get('app') === 'waze' ? 'waze' : 'google'
  ;(await cookies()).set(MAP_COOKIE, app, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax', httpOnly: false })
  revalidatePath('/driver')
}
