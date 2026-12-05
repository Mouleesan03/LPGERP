'use server'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'

const schema = z.object({ email: z.email().max(200), password: z.string().min(8).max(200), next: z.string().optional() })

export type LoginState = { error?: string }

export async function signIn(_prev: LoginState, form: FormData): Promise<LoginState> {
  const parsed = schema.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: 'Enter your email and a password of at least 8 characters.' }
  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({ email: parsed.data.email, password: parsed.data.password })
  // Same message for every failure so the form does not reveal which emails exist
  if (error) return { error: 'Email or password is not right.' }
  const next = parsed.data.next && parsed.data.next.startsWith('/') && !parsed.data.next.startsWith('//') ? parsed.data.next : '/'
  redirect(next)
}

export async function signOut() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/login')
}
