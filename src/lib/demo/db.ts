import 'server-only'
import { randomUUID } from 'node:crypto'
import { DEMO_AS_COOKIE, demoPassword } from './flag'
import { seedDemo } from './seed'

/**
 * A tiny in-memory stand-in for the Supabase query builder, covering exactly the calls this app
 * makes (select with nested relations, eq/neq/in/is/gte/lt/ilike/or, order, range, limit,
 * single/maybeSingle, insert/update/delete/upsert, count). It mirrors the database's defaults
 * and triggers (order numbers, customer numbers, new-order alerts) so screens behave the same.
 * Used only when DEMO_MODE=1, for local checking.
 */

type Row = Record<string, unknown>
export type Store = { tables: Record<string, Row[]>; seq: number }

const g = globalThis as unknown as { __hgDemo?: Store }
export function store(): Store {
  if (!g.__hgDemo) g.__hgDemo = seedDemo()
  return g.__hgDemo
}

// ───────── relations used in select strings ─────────
const REL: Record<string, Record<string, { table: string; local: string; foreign: string; many: boolean }>> = {
  orders: {
    customers: { table: 'customers', local: 'customer_id', foreign: 'id', many: false },
    order_items: { table: 'order_items', local: 'id', foreign: 'order_id', many: true },
    customer_addresses: { table: 'customer_addresses', local: 'address_id', foreign: 'id', many: false },
  },
  customers: { customer_addresses: { table: 'customer_addresses', local: 'id', foreign: 'customer_id', many: true } },
  customer_addresses: { customers: { table: 'customers', local: 'customer_id', foreign: 'id', many: false } },
  memberships: { organizations: { table: 'organizations', local: 'org_id', foreign: 'id', many: false } },
  payments: {
    orders: { table: 'orders', local: 'order_id', foreign: 'id', many: false },
    customers: { table: 'customers', local: 'customer_id', foreign: 'id', many: false },
  },
}

const now = () => new Date().toISOString()
const DEFAULTS: Record<string, () => Row> = {
  customers: () => ({ id: randomUUID(), customer_no: '', type: 'domestic', first_name: '', last_name: '', company_name: '', email: null, phone: '', phone_normalized: '', is_trade_account: false, delivery_instructions: '', internal_notes: '', source: 'manual', woo_customer_id: null, created_at: now(), updated_at: now() }),
  customer_addresses: () => ({ id: randomUUID(), label: 'Home', line2: '', town: '', county: '', lat: null, lng: null, access_notes: '', is_default: false, created_at: now() }),
  products: () => ({ id: randomUUID(), sku: '', cost_pence: 0, stock_qty: null, low_stock_at: 5, size_kg: null, is_cylinder: true, cylinder_charge_pence: 0, vat_rate: 5, woo_product_id: null, woo_variation_ids: [], image_url: null, description: '', active: true, sort_order: 0, created_at: now(), updated_at: now() }),
  orders: () => ({ id: randomUUID(), order_no: '', address_id: null, delivery_address: {}, source: 'manual', woo_order_id: null, woo_order_number: null, status: 'received', payment_plan: 'driver_collects', payment_status: 'unpaid', delivery_date: null, delivery_notes: '', payment_method: '', payment_method_title: '', paid_at: null, delivery_slot: '', delivered_at: null, signed_name: '', signature_data: null, driver_id: null, empties_back: null, failed_reason: '', completed_by: null, paid_pence: 0, refunded_pence: 0, subtotal_pence: 0, vat_pence: 0, total_pence: 0, has_unmapped_items: false, created_by: null, created_at: now(), updated_at: now() }),
  order_items: () => ({ id: randomUUID(), product_id: null, cylinder_option: null, cylinder_charge_pence: 0, vat_rate: 5, woo_line_id: null }),
  order_events: () => ({ from_status: null, to_status: null, note: '', actor_id: null, created_at: now() }),
  woo_sync_events: () => ({ delivery_id: null, woo_id: null, status: 'pending', error: null, attempts: 0, received_at: now(), processed_at: null }),
  notifications: () => ({ body: '', link: '', read_at: null, created_at: now() }),
  expenses: () => ({ id: randomUUID(), description: '', vat_pence: 0, created_by: null, created_at: now() }),
  payments: () => ({ id: randomUUID(), sale_refund_pence: 0, customer_id: null, order_id: null, method: 'other', received_at: now(), driver_id: null, note: '', created_by: null, created_at: now() }),
  cash_handovers: () => ({ id: randomUUID(), expected_pence: 0, counted_pence: 0, note: '', received_by: null, created_at: now() }),
  memberships: () => ({ email: '', phone: '', active: true, created_at: now() }),
}
const IDENTITY = new Set(['order_events', 'woo_sync_events', 'notifications'])
const UNIQUE: Record<string, string[][]> = {
  orders: [['org_id', 'woo_order_id']],
  customers: [['org_id', 'woo_customer_id']],
  woo_sync_events: [['org_id', 'delivery_id']],
  cash_handovers: [['org_id', 'driver_id', 'day']],
}

export function customerSearch(c: Row) {
  return `${c.first_name} ${c.last_name} ${c.company_name} ${c.email ?? ''} ${c.phone_normalized} ${c.customer_no}`.toLowerCase()
}

/** Database triggers, replayed in JS. */
/** Mirrors private.order_paid_ledger(): an order that becomes paid writes the missing amount to payments. */
function paidLedger(s: Store, r: Row, wasPaid: boolean) {
  if (r.payment_status !== 'paid' || wasPaid || Number(r.paid_pence ?? 0) >= Number(r.total_pence)) return
  const m = String(r.payment_method ?? '')
  insertRows(s, 'payments', [{ org_id: r.org_id, customer_id: r.customer_id, order_id: r.id, amount_pence: Number(r.total_pence) - Number(r.paid_pence ?? 0), method: ['cash', 'card', 'bank_transfer', 'cheque'].includes(m) ? m : m ? 'online' : 'other', received_at: r.paid_at ?? now(), driver_id: m === 'cash' || m === 'card' ? r.driver_id ?? null : null }])
  r.paid_pence = r.total_pence
}
function beforeInsert(s: Store, table: string, r: Row) {
  if (table === 'orders') paidLedger(s, r, false)
  const org = s.tables.organizations.find((o) => o.id === r.org_id)
  if (table === 'orders' && !r.order_no && org) { r.order_no = `${org.order_prefix}-${org.next_order_no}`; org.next_order_no = Number(org.next_order_no) + 1 }
  if (table === 'customers' && !r.customer_no && org) { r.customer_no = `${org.order_prefix}-C-${String(org.next_customer_no).padStart(5, '0')}`; org.next_customer_no = Number(org.next_customer_no) + 1 }
  if (table === 'customers') r.search = customerSearch(r)
}
function afterInsert(s: Store, table: string, r: Row) {
  if (table === 'orders' && r.source === 'woocommerce') {
    const c = s.tables.customers.find((x) => x.id === r.customer_id)
    const name = c ? (String(c.company_name) || `${c.first_name} ${c.last_name}`).trim() : 'Customer'
    insertRows(s, 'notifications', [{ org_id: r.org_id, type: 'new_order', title: `New website order ${r.order_no}`, body: `${name} · £${(Number(r.total_pence) / 100).toFixed(2)}`, link: `/orders/${r.id}` }])
  }
}

function insertRows(s: Store, table: string, rows: Row[]): { rows: Row[]; error: { code: string; message: string } | null } {
  const out: Row[] = []
  for (const input of rows) {
    const r: Row = { ...(DEFAULTS[table]?.() ?? {}), ...input }
    if (IDENTITY.has(table)) r.id = ++s.seq
    for (const cols of UNIQUE[table] ?? []) {
      if (cols.some((c) => r[c] == null)) continue
      if (s.tables[table].some((x) => cols.every((c) => String(x[c]) === String(r[c])))) return { rows: out, error: { code: '23505', message: 'duplicate key' } }
    }
    beforeInsert(s, table, r)
    s.tables[table].push(r)
    afterInsert(s, table, r)
    out.push(r)
  }
  return { rows: out, error: null }
}

// ───────── select parsing ─────────
type Field = { name: string; sub?: Field[] }
function splitTop(str: string): string[] {
  const out: string[] = []; let depth = 0, cur = ''
  for (const ch of str) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = '' } else cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}
function parseSelect(sel: string): Field[] {
  return splitTop(sel).map((t) => {
    const m = t.match(/^([\w*]+)\s*\(([\s\S]*)\)$/)
    return m ? { name: m[1], sub: parseSelect(m[2]) } : { name: t }
  })
}
function project(s: Store, table: string, row: Row, fields: Field[]): Row {
  const out: Row = {}
  for (const f of fields) {
    if (f.name === '*') Object.assign(out, row)
    else if (f.sub) {
      const rel = REL[table]?.[f.name]
      if (!rel) continue
      const matches = s.tables[rel.table].filter((x) => String(x[rel.foreign]) === String(row[rel.local]))
      out[f.name] = rel.many ? matches.map((m) => project(s, rel.table, m, f.sub!)) : matches[0] ? project(s, rel.table, matches[0], f.sub) : null
    } else out[f.name] = row[f.name]
  }
  return out
}

// ───────── filters ─────────
type Pred = (r: Row) => boolean
const get = (r: Row, col: string) => {
  if (col.includes('->>')) { const [a, b] = col.split('->>'); return (r[a] as Row | null)?.[b] }
  return r[col]
}
const like = (v: unknown, pattern: string) => {
  const re = new RegExp('^' + pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', 'i')
  return re.test(String(v ?? ''))
}
const cmp = (a: unknown, b: unknown) => {
  const na = Number(a), nb = Number(b)
  if (a !== null && a !== '' && b !== '' && !isNaN(na) && !isNaN(nb) && typeof a !== 'boolean') return na - nb
  return String(a ?? '').localeCompare(String(b ?? ''))
}
const eq = (a: unknown, b: unknown) => (a == null ? b == null : String(a).toLowerCase() === String(b).toLowerCase())

function parseOr(expr: string): Pred {
  const preds = splitTop(expr).map((t): Pred => {
    const i = t.indexOf('.'); const col = t.slice(0, i); const rest = t.slice(i + 1)
    const j = rest.indexOf('.'); const op = rest.slice(0, j); const val = rest.slice(j + 1)
    if (op === 'ilike') return (r) => like(get(r, col), val)
    if (op === 'eq') return (r) => eq(get(r, col), val)
    if (op === 'in') { const set = val.replace(/^\(|\)$/g, '').split(','); return (r) => set.includes(String(get(r, col))) }
    return () => false
  })
  return (r) => preds.some((p) => p(r))
}

type Result = { data: unknown; error: { code: string; message: string } | null; count?: number | null }

class Query implements PromiseLike<Result> {
  private preds: Pred[] = []
  private orders: { col: string; asc: boolean; nullsFirst: boolean }[] = []
  private lim?: number
  private from?: number
  private to?: number
  private fields: Field[] = [{ name: '*' }]
  private countMode = false
  private head = false
  private mode: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select'
  private payload: Row[] = []
  private patch: Row = {}
  private returning = false
  private one: 'single' | 'maybe' | null = null
  private upsertOpts: { onConflict?: string; ignoreDuplicates?: boolean } = {}

  constructor(private s: Store, private table: string) {}

  select(sel = '*', opts?: { count?: string; head?: boolean }) {
    this.fields = parseSelect(sel)
    if (opts?.count) this.countMode = true
    if (opts?.head) this.head = true
    if (this.mode !== 'select') this.returning = true
    return this
  }
  insert(v: Row | Row[]) { this.mode = 'insert'; this.payload = Array.isArray(v) ? v : [v]; return this }
  upsert(v: Row | Row[], o: { onConflict?: string; ignoreDuplicates?: boolean } = {}) { this.mode = 'upsert'; this.payload = Array.isArray(v) ? v : [v]; this.upsertOpts = o; return this }
  update(p: Row) { this.mode = 'update'; this.patch = p; return this }
  delete() { this.mode = 'delete'; return this }
  eq(c: string, v: unknown) { this.preds.push((r) => eq(get(r, c), v)); return this }
  neq(c: string, v: unknown) { this.preds.push((r) => !eq(get(r, c), v)); return this }
  in(c: string, v: unknown[]) { const set = v.map(String); this.preds.push((r) => set.includes(String(get(r, c)))); return this }
  is(c: string, v: null) { this.preds.push((r) => (v === null ? get(r, c) == null : get(r, c) === v)); return this }
  gte(c: string, v: unknown) { this.preds.push((r) => cmp(get(r, c), v) >= 0); return this }
  lt(c: string, v: unknown) { this.preds.push((r) => cmp(get(r, c), v) < 0); return this }
  lte(c: string, v: unknown) { this.preds.push((r) => cmp(get(r, c), v) <= 0); return this }
  ilike(c: string, v: string) { this.preds.push((r) => like(get(r, c), v)); return this }
  not(c: string, op: string, v: unknown) { this.preds.push((r) => (op === 'is' ? !(v === null ? get(r, c) == null : get(r, c) === v) : op === 'eq' ? !eq(get(r, c), v) : true)); return this }
  or(expr: string) { this.preds.push(parseOr(expr)); return this }
  order(col: string, o: { ascending?: boolean; nullsFirst?: boolean } = {}) { this.orders.push({ col, asc: o.ascending ?? true, nullsFirst: o.nullsFirst ?? !(o.ascending ?? true) }); return this }
  limit(n: number) { this.lim = n; return this }
  range(a: number, b: number) { this.from = a; this.to = b; return this }
  single() { this.one = 'single'; return this }
  maybeSingle() { this.one = 'maybe'; return this }

  private rows(): Row[] {
    if (this.table === 'customer_balances') return balances(this.s)
    return this.s.tables[this.table] ?? (this.s.tables[this.table] = [])
  }
  private match() { return this.rows().filter((r) => this.preds.every((p) => p(r))) }

  private run(): Result {
    const s = this.s
    let rows: Row[]
    if (this.mode === 'insert' || this.mode === 'upsert') {
      let input = this.payload
      if (this.mode === 'upsert' && this.upsertOpts.onConflict) {
        const cols = this.upsertOpts.onConflict.split(',')
        input = input.filter((p) => !this.rows().some((x) => cols.every((c) => String(x[c]) === String(p[c]))))
      }
      const r = insertRows(s, this.table, input)
      if (r.error) return { data: null, error: r.error }
      rows = r.rows
    } else if (this.mode === 'update') {
      rows = this.match()
      for (const r of rows) {
        const wasPaid = r.payment_status === 'paid'
        Object.assign(r, this.patch)
        if (this.table === 'orders' && 'payment_status' in this.patch) paidLedger(s, r, wasPaid)
        if ('updated_at' in r) r.updated_at = now()
        if (this.table === 'customers') r.search = customerSearch(r)
      }
    } else if (this.mode === 'delete') {
      rows = this.match()
      // payments.order_id is "on delete restrict": an order with money against it cannot be deleted
      if (this.table === 'orders' && (s.tables.payments ?? []).some((p) => rows.some((r) => r.id === p.order_id))) return { data: null, error: { code: '23503', message: 'update or delete on table "orders" violates foreign key constraint "payments_order_id_fkey"' } }
      s.tables[this.table] = this.rows().filter((r) => !rows.includes(r))
      // on delete set null
      if (this.table === 'customer_addresses') s.tables.orders.forEach((o) => { if (rows.some((r) => r.id === o.address_id)) o.address_id = null })
    } else {
      rows = this.match()
    }

    if (this.mode !== 'select' && !this.returning) return { data: null, error: null }
    const count = rows.length
    if (this.head) return { data: null, error: null, count }
    if (this.orders.length) {
      rows = [...rows].sort((a, b) => {
        for (const o of this.orders) {
          const va = get(a, o.col), vb = get(b, o.col)
          if (va == null && vb == null) continue
          if (va == null) return o.nullsFirst ? -1 : 1
          if (vb == null) return o.nullsFirst ? 1 : -1
          const c = cmp(va, vb)
          if (c) return o.asc ? c : -c
        }
        return 0
      })
    }
    if (this.from != null) rows = rows.slice(this.from, (this.to ?? rows.length) + 1)
    if (this.lim != null) rows = rows.slice(0, this.lim)
    const data = rows.map((r) => structuredClone(project(s, this.table, r, this.fields)))
    if (this.one) {
      if (data.length === 0) return this.one === 'maybe' ? { data: null, error: null } : { data: null, error: { code: 'PGRST116', message: 'no rows' } }
      return { data: data[0], error: null }
    }
    return { data, error: null, count: this.countMode ? count : null }
  }

  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, fail?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return Promise.resolve().then(() => this.run()).then(ok, fail)
  }
}

function balances(s: Store): Row[] {
  return s.tables.customers.map((c) => {
    const os = s.tables.orders.filter((o) => o.customer_id === c.id && o.status !== 'cancelled')
    return {
      customer_id: c.id, org_id: c.org_id, order_count: os.length,
      total_spent_pence: os.filter((o) => o.status !== 'failed').reduce((a, o) => a + Number(o.total_pence), 0),
      last_order_at: os.map((o) => String(o.created_at)).sort().at(-1) ?? null,
    }
  })
}

/** Mirrors refund_order() and reopen_delivery() in migration 009. */
async function demoRpc(s: Store, fn: string, a: Row): Promise<Result> {
  const { cookies } = await import('next/headers')
  const me = (await cookies()).get(DEMO_AS_COOKIE)?.value
  const role = s.tables.memberships.find((m) => m.user_id === me && m.active)?.role
  const o = s.tables.orders.find((x) => x.id === a.p_order)
  const no = (message: string): Result => ({ data: null, error: { code: 'P0001', message } })
  const paid = Number(o?.paid_pence ?? 0), total = Number(o?.total_pence ?? 0), gone = Number(o?.refunded_pence ?? 0)
  const fmt = (p: number) => `£${(p / 100).toFixed(2)}`
  const event = (e: Row) => insertRows(s, 'order_events', [{ org_id: o!.org_id, order_id: o!.id, actor_id: me, ...e }])
  if (fn === 'refund_order') {
    if (!o || !['owner', 'admin'].includes(String(role))) return no('not_allowed')
    const amount = Number(a.p_amount)
    const over = o.status === 'cancelled' ? paid : Math.max(0, paid - total)
    const left = o.status === 'delivered' ? Math.max(0, Math.min(paid, total) - gone) : 0
    if (!(amount > 0) || amount > over + left) return no('too_much')
    const fromOver = Math.min(amount, over)
    insertRows(s, 'payments', [{ org_id: o.org_id, customer_id: o.customer_id, order_id: o.id, amount_pence: -amount, sale_refund_pence: amount - fromOver, method: a.p_method, note: a.p_note, created_by: me }])
    o.refunded_pence = gone + amount - fromOver
    if (fromOver) { const p = paid - fromOver; Object.assign(o, { paid_pence: p, payment_status: p <= 0 ? 'unpaid' : p >= total ? 'paid' : 'part_paid', ...(p <= 0 ? { paid_at: null } : {}) }) }
    event({ type: 'refund', note: `${fmt(amount)} by ${String(a.p_method).replace('_', ' ')}${a.p_note ? `: ${a.p_note}` : ''}` })
    return { data: null, error: null }
  }
  if (!o || !role || role === 'driver') return no('not_allowed')
  if (o.status !== 'delivered') return no('not_delivered')
  if (gone) return no('has_refund')
  const door = s.tables.payments.filter((p) => p.order_id === o.id && p.received_at === o.delivered_at)
  const undo = a.p_undo_payment ? Math.min(paid, door.reduce((n, p) => n + Number(p.amount_pence), 0)) : 0
  if (undo > 0) insertRows(s, 'payments', [{ ...door.find((p) => Number(p.amount_pence) > 0)!, id: randomUUID(), amount_pence: -undo, note: 'Correction: delivery undone', created_by: me }])
  const to = o.driver_id ? 'assigned' : 'received'
  Object.assign(o, { status: to, delivery_date: a.p_date, delivered_at: null, signed_name: '', signature_data: null, empties_back: null, completed_by: null, failed_reason: '' })
  if (undo > 0) Object.assign(o, { paid_pence: paid - undo, payment_status: paid - undo <= 0 ? 'unpaid' : 'part_paid', payment_method: '', payment_method_title: '', paid_at: null })
  event({ type: 'status', from_status: 'delivered', to_status: to, note: `Delivered undone${undo > 0 ? `: ${fmt(undo)} payment taken out` : ''}` })
  return { data: null, error: null }
}

/** Looks enough like a SupabaseClient for this app's server code. */
export function createDemoClient() {
  const s = store()
  return {
    from: (table: string) => new Query(s, table),
    rpc: async (fn: string, a: Row) => demoRpc(s, fn, a),
    auth: {
      getClaims: async () => {
        // Demo session: the cookie holds the signed-in member's user id (demo sign-in or "View as")
        const { cookies } = await import('next/headers')
        const as = (await cookies()).get(DEMO_AS_COOKIE)?.value
        const m = as ? s.tables.memberships.find((x) => x.user_id === as && x.active) : null
        if (!m) return { data: { claims: null }, error: null }
        return { data: { claims: { sub: String(m.user_id), email: String(m.email) } }, error: null }
      },
      admin: {
        createUser: async ({ email }: { email: string }) => {
          if (s.tables.memberships.some((m) => String(m.email).toLowerCase() === email.toLowerCase())) return { data: { user: null }, error: { message: 'A user with this email address has already been registered' } }
          return { data: { user: { id: randomUUID(), email } }, error: null }
        },
        updateUserById: async (id: string) => ({ data: { user: { id } }, error: null }),
        deleteUser: async () => ({ data: {}, error: null }),
      },
      signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
        const m = s.tables.memberships.find((x) => String(x.email).toLowerCase() === email.trim().toLowerCase() && x.active)
        if (!m || password !== demoPassword()) return { data: {}, error: { message: 'Invalid login credentials' } }
        const { cookies } = await import('next/headers')
        ;(await cookies()).set(DEMO_AS_COOKIE, String(m.user_id), { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 30 })
        return { data: {}, error: null }
      },
      signOut: async () => {
        const { cookies } = await import('next/headers')
        ;(await cookies()).delete(DEMO_AS_COOKIE)
        return { error: null }
      },
    },
    removeChannel: async () => undefined,
  }
}
