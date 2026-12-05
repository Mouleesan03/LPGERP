import { NextResponse } from 'next/server'
import { pollNotifications } from '@/app/(app)/notification-actions'

/** Demo mode alert polling (real deployments use Supabase Realtime instead). */
export async function GET(request: Request) {
  const after = Number(new URL(request.url).searchParams.get('after') ?? 0) || 0
  return NextResponse.json(await pollNotifications(after), { headers: { 'Cache-Control': 'no-store' } })
}
