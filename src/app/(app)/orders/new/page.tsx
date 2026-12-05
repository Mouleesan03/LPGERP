import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { suggestedDeliveryDate } from '@/lib/dates'
import { NewOrderForm, type Product } from './new-order-form'
import { getCustomerForOrder } from './actions'

export const metadata = { title: 'New order' }

export default async function NewOrderPage({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  const { customer } = await searchParams
  const member = await requireStaff()
  const supabase = await createClient()
  const s = member.org.settings
  const [{ data: products }, preset] = await Promise.all([
    supabase.from('products').select('id, name, category, size_kg, is_cylinder, price_pence, cylinder_charge_pence, vat_rate, image_url').eq('org_id', member.org.id).eq('active', true).order('sort_order'),
    customer ? getCustomerForOrder(customer) : Promise.resolve(null),
  ])
  return (
    <NewOrderForm
      products={(products ?? []) as Product[]}
      suggestedDate={suggestedDeliveryDate({ timezone: s.timezone, cutoff: s.cutoff, workingDays: s.working_days })}
      cutoff={s.cutoff}
      preset={preset}
    />
  )
}
