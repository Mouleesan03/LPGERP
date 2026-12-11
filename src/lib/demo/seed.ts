import { randomUUID } from 'node:crypto'
import { DEMO_DRIVERS, DEMO_USER_ID } from './flag'
import type { Store } from './db'

type Row = Record<string, unknown>

// Dummy data for local checking only. Names, phones and emails are made up.
const PRODUCTS: [string, string, string, number | null, number, number][] = [
  ['HG-PROPANE-3.9KG', '3.9kg Propane', 'propane', 3.9, 3899, 5], ['HG-PROPANE-6KG', '6kg Leisure Propane', 'propane', 6, 4100, 5],
  ['HG-PROPANE-11KG', '11kg Leisure Propane', 'propane', 11, 5900, 5], ['HG-PROPANE-19KG', '19kg Propane', 'propane', 19, 7300, 5],
  ['HG-PROPANE-47KG', '47kg Propane', 'propane', 47, 12200, 5], ['HG-FLT-18KG', '18kg Forklift (FLT) Gas', 'forklift', 18, 6050, 5],
  ['HG-BUTANE-4.5KG', '4.5kg Butane', 'butane', 4.5, 3899, 5], ['HG-BUTANE-7KG', '7kg Butane', 'butane', 7, 4300, 5],
  ['HG-BUTANE-13KG', '13kg Butane', 'butane', 13, 6350, 5], ['HG-GASLIGHT-5KG', '5kg Gaslight', 'bbq_patio', 5, 4550, 5],
  ['HG-PATIO-6KG', '6kg BBQ & Patio Gas', 'bbq_patio', 6, 4300, 5], ['HG-GASLIGHT-10KG', '10kg Gaslight', 'bbq_patio', 10, 6300, 5],
  ['HG-PATIO-11KG', '11kg BBQ & Patio Gas', 'bbq_patio', 11, 6350, 5], ['HG-HOSE-2M', '2M BBQ / Patio Hose Kit', 'accessory', null, 2899, 20],
  ['HG-REG-BUT-21', 'Butane Regulator 21mm Clip-On', 'accessory', null, 1899, 20], ['HG-REG-CAMPINGAZ', 'Campingaz Regulator', 'accessory', null, 1899, 20],
  ['HG-REG-COMM', 'Commercial Propane Regulator', 'accessory', null, 2899, 20], ['HG-REG-HP', 'High Pressure Propane Regulator', 'accessory', null, 2899, 20],
  ['HG-REG-PROP-27', 'Propane Regulator 27mm Clip-On', 'accessory', null, 1899, 20], ['HG-REG-37MBAR', 'Propane Regulator 37mbar', 'accessory', null, 1899, 20],
  ['HG-SPANNER', 'Heavy Duty Spanner', 'accessory', null, 1599, 20],
]

// From hertsgas.co.uk (Store API): website product id + short description. Photos live in /public/products.
const WEBSITE: Record<string, [number, string]> = {
  'HG-SPANNER': [988561, "Heavy weight cylinder spanner"],
  'HG-REG-37MBAR': [988560, "Standard Propane Regulator (Screw Fit)"],
  'HG-REG-PROP-27': [988559, "27mm Propane Regulator 37mbar (Clip-On)"],
  'HG-REG-HP': [988558, "High Pressure Propane Regulator 0.5 \u2013 4 Bar"],
  'HG-REG-COMM': [988557, "High Capacity 37mbar Propane Regulator"],
  'HG-REG-CAMPINGAZ': [988556, "Campingaz Regulator for 907, 904 & 901"],
  'HG-REG-BUT-21': [988555, "21mm Butane Regulator 28mbar (Clip-On)"],
  'HG-HOSE-2M': [988554, "2m Hose Kit with 2m hose, 27mm regulator and 2 jubilee clips."],
  'HG-GASLIGHT-5KG': [988516, "Refill delivered to your door. Exchange your empty cylinder, or add a new cylinder (+\u00a350)."],
  'HG-PATIO-6KG': [988515, "Refill delivered to your door. Exchange your empty cylinder, or add a new cylinder (+\u00a350)."],
  'HG-GASLIGHT-10KG': [988514, "Refill delivered to your door. Exchange your empty cylinder, or add a new cylinder (+\u00a350)."],
  'HG-PATIO-11KG': [988507, "Refill delivered to your door. Exchange your empty cylinder, or add a new cylinder (+\u00a350)."],
  'HG-BUTANE-4.5KG': [988506, "Refill delivered to your door. Exchange your empty cylinder, or add a new cylinder (+\u00a350)."],
  'HG-BUTANE-7KG': [988505, "Refill delivered to your door. Exchange your empty cylinder, or add a new cylinder (+\u00a350)."],
  'HG-BUTANE-13KG': [988504, "Refill delivered to your door. Exchange your empty cylinder, or add a new cylinder (+\u00a350)."],
  'HG-FLT-18KG': [988503, "Refill delivered to your door. Exchange your empty cylinder, or add a new cylinder (+\u00a350)."],
  'HG-PROPANE-3.9KG': [988502, "Refill delivered to your door. Exchange your empty cylinder, or add a new cylinder (+\u00a350)."],
  'HG-PROPANE-6KG': [988501, "Refill delivered to your door. Exchange your empty cylinder, or add a new cylinder (+\u00a350)."],
  'HG-PROPANE-11KG': [988321, "Refill delivered to your door. Exchange your empty cylinder, or add a new cylinder (+\u00a350)."],
  'HG-PROPANE-19KG': [988320, "Refill delivered to your door. Exchange your empty cylinder, or add a new cylinder (+\u00a350)."],
  'HG-PROPANE-47KG': [988319, "Refill delivered to your door. Exchange your empty cylinder, or add a new cylinder (+\u00a350)."],
}

// first, last, company, phone, email, source, trade, line1, town, postcode, lat, lng, instructions
const CUSTOMERS: [string, string, string, string, string, string, boolean, string, string, string, number, number, string][] = [
  ['Sarah', 'Mitchell', '', '07700 900101', 'sarah.m@example.com', 'woocommerce', false, '14 Fern Drive', 'Hemel Hempstead', 'HP3 9JA', 51.739, -0.4705, 'Cylinders by the side gate'],
  ['James', 'Patel', '', '07700 900102', 'j.patel@example.com', 'phone', false, '3 Orchard Close', 'Berkhamsted', 'HP4 2LQ', 51.7615, -0.5642, ''],
  ['', '', 'Riverside Café', '01442 900103', 'hello@riverside.example', 'phone', true, 'Unit 2, Waterside', 'Kings Langley', 'WD4 8LH', 51.7137, -0.4568, 'Deliver before 10am, rear door'],
  ['Emma', 'Clarke', '', '07700 900104', 'emma.clarke@example.com', 'woocommerce', false, '27 Long Chaulden', 'Hemel Hempstead', 'HP1 2HU', 51.7577, -0.4988, ''],
  ['Tom', 'Hughes', '', '07700 900105', '', 'phone', false, 'Willow Barn, Hogpits Bottom', 'Flaunden', 'HP3 0PX', 51.6982, -0.5308, 'Farm track, ring on arrival'],
  ['', '', 'Tring Garden Centre', '01442 900106', 'orders@tringgc.example', 'manual', true, 'London Road', 'Tring', 'HP23 6HA', 51.7948, -0.6493, ''],
  ['Priya', 'Shah', '', '07700 900107', 'priya.s@example.com', 'woocommerce', false, '8 Bury Road', 'Hemel Hempstead', 'HP1 1HP', 51.7543, -0.4774, ''],
  ['David', 'Owen', '', '07700 900108', 'd.owen@example.com', 'woocommerce', false, '51 St Albans Road', 'Watford', 'WD17 1RF', 51.6619, -0.4002, 'Leave in garage if out'],
  ['', '', 'Apsley Forklift Hire', '01442 900109', 'depot@apsleyflt.example', 'phone', true, 'Unit 7, Apsley Mills', 'Hemel Hempstead', 'HP3 9RX', 51.7322, -0.4636, 'Forklift bay 3'],
  ['Laura', 'Bennett', '', '07700 900110', 'laura.b@example.com', 'phone', false, '2 Chapel Street', 'Bovingdon', 'HP3 0DP', 51.7234, -0.5354, ''],
  ['Mark', 'Wilson', '', '07700 900111', 'mark.w@example.com', 'woocommerce', false, '19 Gade Avenue', 'Watford', 'WD18 7LH', 51.6589, -0.4277, ''],
  ['Hannah', 'Lewis', '', '07700 900112', '', 'phone', false, 'Rose Cottage, High Street', 'Chipperfield', 'WD4 9BD', 51.7029, -0.4915, 'Dog in garden, use front'],
  ['', '', 'The Boat House Pub', '01442 900113', 'manager@boathouse.example', 'manual', true, 'Station Road', 'Berkhamsted', 'HP4 2EZ', 51.7633, -0.5605, 'Cellar hatch at back'],
  ['Oliver', 'Reed', '', '07700 900114', 'oli.reed@example.com', 'woocommerce', false, '6 Adeyfield Road', 'Hemel Hempstead', 'HP2 5DS', 51.7579, -0.4572, ''],
]

const STATUS_FOR_DAY = (offset: number, i: number) => {
  if (offset < 0) return i % 9 === 0 ? 'failed' : i % 11 === 0 ? 'cancelled' : 'delivered'
  if (offset === 0) return ['delivered', 'out_for_delivery', 'out_for_delivery', 'assigned', 'received', 'delivered'][i % 6]
  return i % 3 === 0 ? 'assigned' : 'received'
}

function londonDay(offset: number) {
  const d = new Date(Date.now() + offset * 86400000)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(d)
}
function workingOffset(n: number) {
  if (n === 0) return 0 // always show work for today in the demo
  // shift weekend days onto Monday/Friday so dummy deliveries land on working days
  const d = new Date(Date.now() + n * 86400000)
  const wd = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short' }).format(d)
  return wd === 'Sat' ? n - 1 : wd === 'Sun' ? n + 1 : n
}

const SLOTS = ['Morning (8am–12pm)', 'Afternoon (12pm–5pm)', 'Any time', 'Morning (8am–12pm)', '']
const vat = (gross: number, rate: number) => Math.round((gross * rate) / (100 + rate))
const norm = (p: string) => (p.startsWith('0') ? `+44${p.replace(/\s/g, '').slice(1)}` : p)

export function seedDemo(): Store {
  const orgId = randomUUID()
  const t: Record<string, Row[]> = {
    organizations: [{
      id: orgId, slug: 'hertsgas', name: 'HertsGas', order_prefix: 'HG', next_order_no: 10001, next_customer_no: 1,
      settings: { timezone: 'Europe/London', cutoff: '14:00', depot_postcode: 'HP1 3BP', depot_lat: 51.7807, depot_lng: -0.5196, cylinder_charge_pence: 5000, working_days: [1, 2, 3, 4, 5] },
      woo_last_synced_at: new Date(Date.now() - 6 * 60000).toISOString(), created_at: new Date().toISOString(),
    }],
    memberships: [
      { user_id: DEMO_USER_ID, org_id: orgId, role: 'owner', full_name: 'Demo Admin', email: 'demo@hertsgas.local', phone: '', active: true, created_at: new Date().toISOString() },
      ...DEMO_DRIVERS.map((d) => ({ user_id: d.id, org_id: orgId, role: 'driver', full_name: d.name, email: d.email, phone: d.phone, active: true, created_at: new Date().toISOString() })),
    ],
    customers: [], customer_addresses: [], products: [], orders: [], order_items: [], order_events: [], woo_sync_events: [], notifications: [], expenses: [], payments: [], cash_handovers: [],
  }
  const s: Store = { tables: t, seq: 0 }
  const org = t.organizations[0]

  PRODUCTS.forEach(([sku, name, category, size, price, rate], i) => {
    const cyl = category !== 'accessory'
    t.products.push({
      id: randomUUID(), org_id: orgId, sku, name, category, size_kg: size, is_cylinder: cyl, price_pence: price, cylinder_charge_pence: cyl ? 5000 : 0,
      vat_rate: rate, cost_pence: Math.round((price / (1 + rate / 100)) * (cyl ? 0.58 : 0.5)), woo_product_id: sku === 'HG-SPANNER' ? null : WEBSITE[sku]?.[0] ?? null, woo_variation_ids: [], image_url: `/products/${sku.toLowerCase()}.webp`, description: WEBSITE[sku]?.[1] ?? '', active: true, sort_order: (i + 1) * 10,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    })
  })

  CUSTOMERS.forEach(([first, last, company, phone, email, source, trade, line1, town, postcode, lat, lng, instr], i) => {
    const id = randomUUID()
    const created = new Date(Date.now() - (60 - i * 3) * 86400000).toISOString()
    const c: Row = {
      id, org_id: orgId, customer_no: `HG-C-${String(i + 1).padStart(5, '0')}`, type: company ? 'trade' : 'domestic', first_name: first, last_name: last, company_name: company,
      email: email || null, phone, phone_normalized: norm(phone), is_trade_account: trade, delivery_instructions: instr, internal_notes: '', source,
      woo_customer_id: source === 'woocommerce' ? 5000 + i : null, created_at: created, updated_at: created,
    }
    c.search = `${first} ${last} ${company} ${email} ${c.phone_normalized} ${c.customer_no}`.toLowerCase()
    t.customers.push(c)
    t.customer_addresses.push({ id: randomUUID(), org_id: orgId, customer_id: id, label: company ? 'Business' : 'Home', line1, line2: '', town, county: 'Hertfordshire', postcode, lat, lng, access_notes: instr, is_default: true, created_at: created })
  })
  org.next_customer_no = CUSTOMERS.length + 1

  // A year of delivered history (busier in winter) for Reports, then ~30 live orders from 6 days ago to 2 days ahead.
  const gas = t.products.filter((p) => p.is_cylinder)
  const parts = t.products.filter((p) => !p.is_cylinder)
  let n = 0
  let seedX = 7
  const rnd = () => (seedX = (seedX * 16807) % 2147483647) / 2147483647
  const addOrder = (off: number, k: number, status: string, createdAt: string, hist: boolean) => {
    const c = t.customers[(n * 5 + k) % t.customers.length]
    const a = t.customer_addresses.find((x) => x.customer_id === c.id)!
    const web = c.source === 'woocommerce' && n % 2 === 0
    const p1 = gas[(n * 7) % gas.length]
    const qty = c.type === 'trade' ? 2 + (n % 3) : 1 + (n % 2)
    const opt = n % 5 === 0 ? 'new' : 'exchange'
    const items: Row[] = [{ product: p1, qty, opt }]
    if (n % 4 === 0) items.push({ product: parts[n % parts.length], qty: 1, opt: null })
    const lines = items.map((it) => {
      const p = it.product as Row
      const charge = it.opt === 'new' ? 5000 : 0
      const total = (Number(p.price_pence) + charge) * Number(it.qty)
      return { id: randomUUID(), org_id: orgId, product_id: p.id, description: p.name, quantity: it.qty, cylinder_option: it.opt, unit_price_pence: p.price_pence, cylinder_charge_pence: charge, vat_rate: p.vat_rate, line_total_pence: total, woo_line_id: null }
    })
    const total = lines.reduce((x, l) => x + l.line_total_pence, 0)
    const v = lines.reduce((x, l) => x + vat(l.line_total_pence, Number(l.vat_rate)), 0)
    const plan = web ? 'prepaid' : c.is_trade_account ? 'on_account' : 'driver_collects'
    // trade accounts settle monthly: older invoices are paid, recent ones partly owed
    const paid = web || (status === 'delivered' && (plan === 'driver_collects' || (hist && plan === 'on_account' && (off < -35 || rnd() < 0.4))))
    const pay = web
      ? (n % 3 === 0 ? { method: 'paypal', title: 'PayPal', paid } : { method: 'stripe', title: 'Credit / debit card (Stripe)', paid })
      : paid ? (plan === 'on_account' ? { method: 'bank_transfer', title: 'Bank transfer', paid } : { method: n % 2 ? 'card' : 'cash', title: n % 2 ? 'Card on delivery' : 'Cash on delivery', paid }) : { method: '', title: '', paid }
    const id = randomUUID()
    const deliveredAt = status === 'delivered' ? new Date(hist ? Date.parse(`${londonDay(off)}T10:00:00Z`) + k * 41 * 60000 : Date.parse(createdAt) + 5 * 3600000).toISOString() : null
    t.orders.push({
      id, org_id: orgId, order_no: `HG-${10001 + n}`, customer_id: c.id, address_id: a.id,
      delivery_address: { name: `${c.first_name} ${c.last_name}`.trim(), company: c.company_name, line1: a.line1, line2: '', town: a.town, county: a.county, postcode: a.postcode, access_notes: a.access_notes },
      source: web ? 'woocommerce' : c.source === 'manual' ? 'manual' : 'phone', woo_order_id: web ? 88000 + n : null, woo_order_number: web ? String(88000 + n) : null,
      status, payment_plan: plan, payment_status: paid ? 'paid' : 'unpaid',
      delivery_date: londonDay(off), delivery_notes: String(c.delivery_instructions), subtotal_pence: total - v, vat_pence: v, total_pence: total,
      payment_method: pay.method, payment_method_title: pay.title, paid_at: pay.paid ? new Date(web ? Date.parse(createdAt) + 60000 : Date.parse(deliveredAt ?? createdAt) + 60000).toISOString() : null,
      delivery_slot: SLOTS[n % SLOTS.length], delivered_at: deliveredAt, signed_name: '', signature_data: null,
      has_unmapped_items: false, created_by: web ? null : DEMO_USER_ID, created_at: createdAt, updated_at: createdAt,
      driver_id: status === 'received' || status === 'cancelled' ? null : DEMO_DRIVERS[n % 2].id, paid_pence: paid ? total : 0,
    })
    lines.forEach((l) => t.order_items.push({ ...l, order_id: id }))
    t.order_events.push({ id: ++s.seq, org_id: orgId, order_id: id, type: 'created', from_status: null, to_status: 'received', note: web ? `Imported from website order #${88000 + n}` : 'Taken by Demo Admin', actor_id: web ? null : DEMO_USER_ID, created_at: createdAt })
    if (status !== 'received') t.order_events.push({ id: ++s.seq, org_id: orgId, order_id: id, type: 'status', from_status: 'received', to_status: status, note: '', actor_id: DEMO_USER_ID, created_at: new Date(Date.parse(createdAt) + 3 * 3600000).toISOString() })
    if (web && !hist) t.woo_sync_events.push({ id: ++s.seq, org_id: orgId, delivery_id: `demo-${n}`, topic: 'order.created', woo_id: 88000 + n, payload: {}, status: 'processed', error: null, attempts: 1, received_at: createdAt, processed_at: createdAt })
    n++
  }

  const SEASON = [1.6, 1.5, 1.2, 1, 0.85, 0.75, 0.75, 0.8, 0.95, 1.15, 1.4, 1.6] // Jan..Dec
  for (let day = -365; day <= -7; day++) {
    const wd = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short' }).format(new Date(Date.now() + day * 86400000))
    if (wd === 'Sat' || wd === 'Sun') continue
    const month = Number(londonDay(day).slice(5, 7))
    const count = Math.max(1, Math.round(SEASON[month - 1] * 4 + rnd() * 2 - 0.5))
    for (let k = 0; k < count; k++) {
      const r = rnd()
      const createdAt = new Date(Date.parse(`${londonDay(day)}T09:00:00Z`) - 86400000 + k * 53 * 60000).toISOString()
      addOrder(day, k, r < 0.04 ? 'failed' : r < 0.07 ? 'cancelled' : 'delivered', createdAt, true)
    }
  }
  for (let day = -6; day <= 2; day++) {
    const off = workingOffset(day)
    const perDay = day === 0 ? 7 : 3
    for (let k = 0; k < perDay; k++) {
      const createdAt = new Date(Math.min(Date.now() - (perDay - k) * 23 * 60000, Date.now() + (off - 1) * 86400000 + k * 47 * 60000)).toISOString()
      addOrder(off, k, STATUS_FOR_DAY(day, n), createdAt, false)
    }
  }

  // Running costs for the profit and loss report (ex VAT)
  for (let day = -365; day <= 0; day++) {
    const d = londonDay(day)
    const wd = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short' }).format(new Date(Date.now() + day * 86400000))
    const add = (category: string, description: string, pence: number) => t.expenses.push({ id: randomUUID(), org_id: orgId, spent_on: d, category, description, amount_pence: pence, vat_pence: ['fuel', 'vehicle', 'marketing', 'other'].includes(category) ? Math.round(pence * 0.2) : 0, created_by: DEMO_USER_ID, created_at: new Date(Date.now() + day * 86400000).toISOString() })
    if (d.endsWith('-01')) { add('rent', 'Yard and cylinder cage rent', 65000); add('marketing', 'Google Ads', 9000 + Math.round(rnd() * 6000)) }
    if (d.endsWith('-05')) add('insurance', 'Van and public liability insurance', 12400)
    if (d.endsWith('-15')) add('vehicle', 'Van lease', 31500)
    if (wd === 'Fri') add('wages', 'Driver wages', 52000)
    if (wd === 'Mon') add('fuel', 'Diesel', 7500 + Math.round(rnd() * 5000))
    if (d.endsWith('-20') && rnd() < 0.4) add('other', 'Hi-vis, gloves and cylinder tags', 2500 + Math.round(rnd() * 4000))
  }
  org.next_order_no = 10001 + n

  // Payments ledger: one row per paid order (as the database backfill does)
  const ledgerMethod = (m: unknown) => (['cash', 'card', 'bank_transfer', 'cheque'].includes(String(m)) ? String(m) : m ? 'online' : 'other')
  for (const o of t.orders) if (o.payment_status === 'paid') t.payments.push({ id: randomUUID(), org_id: orgId, customer_id: o.customer_id, order_id: o.id, amount_pence: o.total_pence, method: ledgerMethod(o.payment_method), received_at: o.paid_at ?? o.delivered_at ?? o.created_at, driver_id: o.payment_method === 'cash' || o.payment_method === 'card' ? o.driver_id : null, note: '', created_by: null, created_at: o.paid_at ?? o.created_at })

  t.woo_sync_events.push({ id: ++s.seq, org_id: orgId, delivery_id: 'demo-fail', topic: 'order.updated', woo_id: 87990, payload: {}, status: 'failed', error: 'Website timed out (demo example)', attempts: 2, received_at: new Date(Date.now() - 3 * 3600000).toISOString(), processed_at: null })

  const webOrders = t.orders.filter((o) => o.source === 'woocommerce').slice(-3)
  webOrders.forEach((o, i) => {
    const c = t.customers.find((x) => x.id === o.customer_id)!
    t.notifications.push({ id: ++s.seq, org_id: orgId, type: 'new_order', title: `New website order ${o.order_no}`, body: `${(String(c.company_name) || `${c.first_name} ${c.last_name}`).trim()} · £${(Number(o.total_pence) / 100).toFixed(2)}`, link: `/orders/${o.id}`, read_at: i === 0 ? new Date().toISOString() : null, created_at: o.created_at })
  })
  return s
}
