import { NextResponse } from 'next/server'
import { searchCustomers } from '@/app/(app)/orders/new/actions'

/** Customer typeahead for the order screen (GET so it never blocks other actions). */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get('q') ?? ''
  return NextResponse.json(await searchCustomers(q), { headers: { 'Cache-Control': 'no-store' } })
}
