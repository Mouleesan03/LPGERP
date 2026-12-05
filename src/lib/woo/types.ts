export type WooAddress = {
  first_name: string; last_name: string; company: string
  address_1: string; address_2: string; city: string; state: string; postcode: string; country: string
  email?: string; phone?: string
}
export type WooLineItem = {
  id: number; name: string; product_id: number; variation_id: number; quantity: number
  sku: string; subtotal: string; total: string; total_tax: string; price: number
  meta_data: { key: string; value: unknown; display_key?: string; display_value?: unknown }[]
}
export type WooOrder = {
  id: number; number: string; status: string; currency: string
  date_created_gmt: string; date_modified_gmt: string; date_paid_gmt: string | null; date_completed_gmt?: string | null
  total: string; total_tax: string; shipping_total: string
  customer_id: number; customer_note: string
  billing: WooAddress; shipping: WooAddress
  payment_method: string; payment_method_title: string
  line_items: WooLineItem[]
  meta_data: { key: string; value: unknown }[]
}
export type WooCustomer = {
  id: number; email: string; first_name: string; last_name: string
  billing: WooAddress; shipping: WooAddress
}
