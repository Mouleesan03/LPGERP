import { requireAdmin } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { businessDetails } from '@/lib/invoice/business'
import { PageHead } from '@/components/ui/page-head'
import { SettingsTabs } from '../settings-tabs'
import { BusinessForm } from './business-form'

export const metadata = { title: 'Business details' }

export default async function BusinessPage() {
  const member = await requireAdmin()
  const supabase = await createClient()
  const { data: last } = await supabase.from('orders').select('id').eq('org_id', member.org.id).eq('status', 'delivered').order('created_at', { ascending: false }).limit(1).maybeSingle()
  const b = businessDetails(member.org)
  return (
    <>
      <PageHead title="Settings" sub="Printed on every invoice" />
      <SettingsTabs />
      <BusinessForm sampleUrl={last ? `/api/invoices/${last.id}` : null}
        initial={{ name: b.name, address: b.address, phone: b.phone ?? '', email: b.email ?? '', website: b.website ?? '', vat_no: b.vat_no ?? '', company_no: b.company_no ?? '', bank: b.bank ?? '' }} />
    </>
  )
}
