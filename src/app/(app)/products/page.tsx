import { requireStaff } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { PageHead } from '@/components/ui/page-head'
import { AddProduct, ImportFromWebsite, ProductRow, type P } from './product-editor'

export const metadata = { title: 'Products' }
const GROUPS: [string, string][] = [['propane', 'Propane'], ['butane', 'Butane'], ['bbq_patio', 'BBQ & Patio'], ['forklift', 'Forklift (FLT)'], ['accessory', 'Accessories & parts']]

export default async function ProductsPage() {
  const member = await requireStaff()
  const canEdit = member.role === 'owner' || member.role === 'admin'
  const supabase = await createClient()
  const { data } = await supabase.from('products').select('id, name, sku, category, size_kg, price_pence, cost_pence, cylinder_charge_pence, vat_rate, woo_product_id, woo_variation_ids, active, image_url, description, stock_qty, low_stock_at').eq('org_id', member.org.id).order('sort_order')
  const products = (data ?? []) as P[]
  const unlinked = products.filter((p) => p.active && !p.woo_product_id && !p.woo_variation_ids.length).length
  const low = products.filter((p) => p.active && p.stock_qty != null && p.stock_qty <= (p.low_stock_at ?? 5)).length
  return (
    <>
      <PageHead title="Products" sub={<>{products.length} products<span className="hidden sm:inline"> · prices include VAT</span>{unlinked ? <span className="text-[#B54708]"> · {unlinked} not on website</span> : null}{low ? <span className="text-[#B42318]"> · {low} low on stock</span> : null}</>}>
        {canEdit ? <><ImportFromWebsite /><AddProduct /></> : null}
      </PageHead>
      <div className="flex flex-col gap-4">
        {GROUPS.map(([v, l]) => {
          const list = products.filter((p) => p.category === v)
          if (!list.length) return null
          return (
            <section key={v} className="card overflow-hidden">
              <h2 className="h2 px-4 md:px-5 pt-4 pb-1">{l}</h2>
              <ul>{list.map((p) => <ProductRow key={p.id} p={p} canEdit={canEdit} />)}</ul>
            </section>
          )
        })}
      </div>
    </>
  )
}
