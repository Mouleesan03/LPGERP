import { z } from 'zod'
import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { suggestedDeliveryDate } from '@/lib/dates'
import { depotFrom, rulesFrom } from '@/lib/delivery'
import { NewOrderForm, type Product } from './new-order-form'
import { getCustomerForOrder } from './actions'

export const metadata = { title: 'New order' }

export default async function NewOrderPage({ searchParams }: { searchParams: Promise<{ customer?: string; repeat?: string }> }) {
  const sp = await searchParams
  const member = await requireStaff()
  const supabase = await createClient()
  const s = member.org.settings
  // "Order again": copy the products, customer and address of an earlier order.
  const { data: prev } = z.uuid().safeParse(sp.repeat).success
    ? await supabase.from('orders').select('customer_id, address_id, order_items ( product_id, quantity, cylinder_option, unit_price_pence, cylinder_charge_pence )').eq('org_id', member.org.id).eq('id', sp.repeat!).maybeSingle()
    : { data: null }
  const customerId = prev?.customer_id ?? sp.customer
  const [{ data: products }, preset] = await Promise.all([
    supabase.from('products').select('id, name, category, size_kg, is_cylinder, price_pence, cylinder_charge_pence, vat_rate, image_url').eq('org_id', member.org.id).eq('active', true).order('sort_order'),
    customerId ? getCustomerForOrder(customerId) : Promise.resolve(null),
  ])
  // A price that differs from today's list is copied and shown in orange, so staff can keep it or tap "Normal price".
  const priceList = new Map((products ?? []).map((p) => [p.id, p]))
  const repeat = ((prev?.order_items ?? []) as { product_id: string | null; quantity: number; cylinder_option: 'exchange' | 'new' | null; unit_price_pence: number; cylinder_charge_pence: number }[])
    .filter((i) => i.product_id).map((i) => {
      const p = priceList.get(i.product_id!)
      const was = i.unit_price_pence + i.cylinder_charge_pence
      const now = p ? p.price_pence + (i.cylinder_option === 'new' ? p.cylinder_charge_pence : 0) : was
      return { productId: i.product_id!, qty: i.quantity, cylinder: i.cylinder_option, price: was !== now ? was : null }
    })
  return (
    <NewOrderForm
      products={(products ?? []) as Product[]}
      suggestedDate={suggestedDeliveryDate({ timezone: s.timezone, cutoff: s.cutoff, workingDays: s.working_days })}
      cutoff={s.cutoff}
      preset={preset}
      presetAddressId={prev?.address_id ?? null}
      repeat={repeat}
      depot={depotFrom(s)}
      rules={rulesFrom(s)}
    />
  )
}
