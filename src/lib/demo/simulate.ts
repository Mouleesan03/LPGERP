import 'server-only'
import type { WooOrder } from '@/lib/woo/types'

const PEOPLE = [
  ['Grace', 'Turner', '07700 900201', 'grace.t@example.com', '11 Highfield Lane', 'Hemel Hempstead', 'HP2 5JF'],
  ['Ben', 'Foster', '07700 900202', 'ben.foster@example.com', '4 Castle Street', 'Berkhamsted', 'HP4 2DW'],
  ['Sarah', 'Mitchell', '07700 900101', 'sarah.m@example.com', '14 Fern Drive', 'Hemel Hempstead', 'HP3 9JA'],
  ['Amir', 'Khan', '07700 900203', 'amir.k@example.com', '22 Western Road', 'Tring', 'HP23 4BB'],
]

/** A realistic fake WooCommerce order payload, fed through the real import code in demo mode. */
export function fakeWooOrder(): WooOrder {
  const id = 90000 + Math.floor(Math.random() * 9000)
  const [first, last, phone, email, line1, city, postcode] = PEOPLE[id % PEOPLE.length]
  const products = [[988320, '19kg Propane Gas Refill', 7300], [988507, '11kg BBQ and Patio Gas Refill', 6350], [988504, '13kg Butane Gas Refill', 6350], [988501, '6kg leisure Propane Gas', 4100]] as const
  const [pid, name, price] = products[id % products.length]
  const isNew = id % 3 === 0
  const qty = 1 + (id % 2)
  const gross = (price + (isNew ? 5000 : 0)) * qty
  const tax = Math.round((gross * 5) / 105)
  const addr = { first_name: first, last_name: last, company: '', address_1: line1, address_2: '', city, state: 'Hertfordshire', postcode, country: 'GB', email, phone }
  const ts = new Date().toISOString().slice(0, 19)
  return {
    id, number: String(id), status: 'processing', currency: 'GBP', date_created_gmt: ts, date_modified_gmt: ts, date_paid_gmt: id % 4 === 1 ? null : ts,
    total: (gross / 100).toFixed(2), total_tax: (tax / 100).toFixed(2), shipping_total: '0.00', customer_id: 0, customer_note: id % 2 ? 'Please leave by the back door' : '',
    billing: addr, shipping: addr, ...(id % 4 === 1 ? { payment_method: 'cod', payment_method_title: 'Cash on delivery' } : id % 4 === 2 ? { payment_method: 'paypal', payment_method_title: 'PayPal' } : { payment_method: 'stripe', payment_method_title: 'Credit / debit card (Stripe)' }),
    line_items: [{ id: id * 10, name, product_id: pid, variation_id: 0, quantity: qty, sku: '', subtotal: ((gross - tax) / 100).toFixed(2), total: ((gross - tax) / 100).toFixed(2), total_tax: (tax / 100).toFixed(2), price: price / 100,
      meta_data: [{ key: 'cylinder', value: isNew ? 'I do not have a cylinder (+£50)' : 'I have an empty to exchange' }] }],
    meta_data: [{ key: 'delivery_time', value: ['Morning (8am–12pm)', 'Afternoon (12pm–5pm)', 'Any time'][id % 3] }],
  }
}
