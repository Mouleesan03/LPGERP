# HertsGas LPG ERP: Architecture & Build Plan

> Client: HertsGas (hertsgas.co.uk), Hemel Hempstead HP1 3BP
> Stack: Next.js · Supabase · Vercel
> Reference product: getbottle.app (UK gas delivery software)
> தேதி: 05 Dec 2026 · Version: 0.2 (SaaS-ready, security, premium UI)

---

## 1. கட்டமைப்பு வரிசை (Client கேட்ட order)

| Phase | Module | குறிப்பு |
|---|---|---|
| **Phase 1** | Foundation + **Customers** + **Products** + **Orders** + **WooCommerce Sync (orders & customers)** | Website orders தானாக வரும், manual orders-உம் உள்ளிடலாம் |
| **Phase 2** | **Delivery Planning** + **Driver Web View (PWA)** | Driver-க்கு jobs ஒதுக்குதல், stop வரிசை, delivered / failed பதிவு |
| **Phase 3** | **Finance / Collections** | Payments, driver cash handover, balances, CSV export |
| **Phase 4** | பிற (future, தனி estimate) | Cylinder stock, SMS/email, invoices, tracking link, Xero |

> ⚠️ **Scope குறிப்பு:** Quotation-இல் WooCommerce import **optional (+$150)** ஆக உள்ளது. Client அதை Phase 1-இல் கேட்கிறார், மேலும் **customers sync**-உம் கேட்கிறார் (quotation-இல் orders import மட்டுமே உள்ளது). இதை client-உடன் எழுத்துமூலம் உறுதிப்படுத்துங்கள்: +$150 approve ஆகிறதா, customer sync அதற்குள் அடங்குமா?

---

## 2. System overview

```
                ┌───────────────────────────┐
                │ hertsgas.co.uk            │
                │ WordPress + WooCommerce   │
                └──────┬──────────────▲─────┘
       webhook (order  │              │ REST API pull
       created/updated)│              │ (every 15 min backup sync
                       ▼              │  + manual "Sync now")
┌──────────────────────────────────────────────────────────┐
│                 Next.js app (Vercel)                     │
│                                                          │
│  /admin/*   Super Admin dashboard (desktop-first)        │
│  /driver/*  Driver PWA (mobile-first, installable)       │
│  /api/webhooks/woocommerce  → verify HMAC → queue        │
│  /api/cron/woo-sync         → Vercel Cron (reconcile)    │
│  Server Actions             → all writes (zod-validated) │
└───────────────┬──────────────────────────────────────────┘
                │ supabase-js (server + client)
                ▼
┌──────────────────────────────────────────────────────────┐
│ Supabase                                                 │
│  Postgres (+ RLS)  ·  Auth (email/password)              │
│  Realtime (driver updates → admin live)                  │
│  Storage (Phase 4: delivery photos)                      │
└──────────────────────────────────────────────────────────┘
                │
                ▼
        postcodes.io (free UK postcode → lat/lng)
        OpenStreetMap tiles (free map, Leaflet)
```

### Tech choices

| பகுதி | தேர்வு | காரணம் |
|---|---|---|
| Framework | **Next.js 15 (App Router) + TypeScript** | Server Actions, Vercel-இல் native |
| UI | **Tailwind CSS + shadcn/ui** | வேகமாக உருவாக்கலாம், accessible, தோற்றம் சீராக இருக்கும் |
| Tables | **TanStack Table** | Orders/customers lists-இல் filter, sort, pagination |
| Forms | **react-hook-form + zod** | Server-இலும் client-இலும் ஒரே validation |
| DB / Auth | **Supabase** (Postgres, Auth, RLS, Realtime) | Driver-க்கு database மட்டத்திலேயே பாதுகாப்பு |
| Maps | **Leaflet + OpenStreetMap** | இலவசம், API key தேவையில்லை |
| Geocoding | **postcodes.io** | இலவச UK postcode → lat/lng (paid API தேவையில்லை) |
| Distance | **Haversine + nearest-neighbour** (depot HP1 3BP-இலிருந்து) | Quotation-இல் சொன்னபடி "straight-line suggestion" |
| Driver app | **PWA** (manifest + service worker) | Home screen-இல் install செய்யலாம், native app தேவையில்லை |
| Dates | **date-fns-tz**, Europe/London | 2 PM cut-off, BST/GMT கணக்கு |
| Money | **integer pence** (`amount_pence`) | Float பிழைகள் வராது |
| Hosting | Vercel **Pro** + Supabase **Pro** (பரிந்துரை) | Hobby plan வணிக பயன்பாட்டுக்கு அனுமதி இல்லை; Supabase free-இல் pause & backup பிரச்சனை |

---

## 3. Folder structure

```
hertsgas-erp/
├─ app/
│  ├─ (auth)/login/
│  ├─ admin/
│  │  ├─ layout.tsx            ← sidebar + topbar
│  │  ├─ page.tsx              ← "Today" dashboard
│  │  ├─ orders/               ← list, [id], new
│  │  ├─ customers/            ← list, [id], new
│  │  ├─ products/
│  │  ├─ planning/             ← Phase 2
│  │  ├─ drivers/              ← Phase 2
│  │  ├─ finance/              ← Phase 3
│  │  └─ settings/             ← business, users, integrations (Woo)
│  ├─ driver/                  ← Phase 2 (PWA)
│  │  ├─ page.tsx              ← today's stops
│  │  └─ stop/[id]/
│  └─ api/
│     ├─ webhooks/woocommerce/route.ts
│     └─ cron/woo-sync/route.ts
├─ components/ (ui/ = shadcn, shared/)
├─ features/                   ← domain logic per module
│  ├─ customers/ (actions.ts, queries.ts, schema.ts, components/)
│  ├─ orders/
│  ├─ products/
│  ├─ woocommerce/ (client.ts, mapper.ts, sync.ts, verify.ts)
│  ├─ delivery/
│  └─ finance/
├─ lib/ (supabase/, money.ts, postcode.ts, geo.ts, dates.ts)
├─ supabase/
│  ├─ migrations/              ← SQL, version controlled
│  └─ seed.sql                 ← HertsGas products (website price list)
└─ docs/
```

---

## 4. Data model (Supabase / Postgres)

### Phase 1 tables

```
profiles            (id = auth.users.id, full_name, phone, role: 'admin'|'driver', active)

customers           id, customer_no (HG-C-00001), type: 'domestic'|'trade'
                    first_name, last_name, company_name,
                    email, phone, phone_normalized (+44…),
                    is_trade_account (credit allowed), 
                    delivery_instructions, internal_notes,
                    woo_customer_id (nullable, unique), source: 'manual'|'woocommerce',
                    created_at, updated_at

customer_addresses  id, customer_id, label ('Home','Site 2'), line1, line2, town,
                    county, postcode, lat, lng, is_default, access_notes (gate code, safe place)

products            id, sku, name, category: 'propane'|'butane'|'bbq_patio'|'accessory',
                    gas_type, size_kg, is_cylinder,
                    price_exchange_pence, cylinder_charge_pence (+£50 new cylinder),
                    vat_rate (5 | 20), woo_product_id, woo_variation_ids[], active, sort_order

orders              id, order_no (HG-10001), customer_id, address_id (snapshot below),
                    source: 'manual'|'phone'|'woocommerce'|'whatsapp',
                    woo_order_id (unique), woo_order_number,
                    status: received|assigned|out_for_delivery|delivered|failed|cancelled,
                    payment_status: unpaid|part_paid|paid,
                    prepaid_online (bool; Woo paid orders),
                    requested_date, delivery_date,
                    delivery_address_snapshot (jsonb), delivery_notes,
                    subtotal_pence, vat_pence, total_pence,
                    created_by, created_at, updated_at

order_items         id, order_id, product_id, description, quantity,
                    cylinder_option: 'exchange'|'new'|null,
                    unit_price_pence, cylinder_charge_pence, vat_rate, line_total_pence

order_events        id, order_id, type ('created','status_changed','edited','synced'),
                    from_status, to_status, note, actor_id, created_at   ← audit trail

woo_sync_events     id, topic, woo_id, payload jsonb, signature_ok, status:
                    pending|processed|failed|skipped, error, attempts, received_at
integration_settings key, value jsonb   (woo url, last_synced_at; secrets in env vars only)
```

### Phase 2 tables

```
delivery_runs       id, run_date, driver_id, status: planned|sent|in_progress|completed,
                    start_lat/lng (depot), notes

deliveries          id, order_id, run_id, sequence, suggested_sequence,
                    status: pending|delivered|failed|rescheduled,
                    failure_reason: not_home|no_access|unsafe_location|dog|refused|other,
                    empties_returned (int), completed_at, driver_notes,
                    rescheduled_to (date)
```
> ஒரு order-க்கு பல delivery attempts இருக்கலாம் (failed ஆனால் மறுநாள் புதிய attempt). Order status என்பது கடைசி attempt-இன் நிலை.

### Phase 3 tables

```
payments            id, order_id, delivery_id, customer_id,
                    method: cash|card|bank_transfer|online_prepaid|on_account,
                    amount_pence, collected_by (driver), recorded_by, recorded_at, reference,
                    handover_id (cash only)

cash_handovers      id, driver_id, amount_pence, received_by (admin), handed_at, notes
```
**Customer balance** = Σ order totals (delivered, not cancelled) − Σ payments. Postgres **view** `customer_balances` மூலம் கணக்கிடப்படும், stored column அல்ல, அதனால் எப்போதும் சரியாக இருக்கும்.

### முக்கிய வணிக விதிகள் (DB / logic-இல்)
- **Exchange vs New cylinder:** `cylinder_option = 'new'` ஆனால் `cylinder_charge_pence` (£50) சேர்க்கப்படும்.
  Driver "empties returned" எண்ணிக்கையைப் பதிவு செய்வார். Exchange lines-ஐ விட empties குறைவாக இருந்தால் admin-க்கு **flag** வரும் (auto-charge இல்லை, admin முடிவு செய்வார்).
- **2 PM cut-off:** புதிய order-இன் default delivery date = 14:00-க்கு முன் வந்தால் இன்று, பின் வந்தால் அடுத்த working day (Europe/London நேரப்படி).
- **Order number:** Postgres sequence, `HG-10001`. Woo order number தனி column-இல் இருக்கும்.
- **Prices VAT உட்பட்டவை** (website Terms-இல் சொன்னபடி). Product-வாரியாக VAT rate (domestic LPG 5%, accessories 20%) எடுத்து VAT பிரித்துக் காட்டப்படும்.

---

## 5. WooCommerce sync (Phase 1)

### Flow
1. **Webhook (real-time):** Woo admin-இல் `order.created`, `order.updated`, `customer.created`, `customer.updated` webhooks அமைக்கப்படும் → `/api/webhooks/woocommerce`
   - `X-WC-Webhook-Signature` (HMAC-SHA256, base64) verify செய்யப்படும். தவறான signature என்றால் 401.
   - Raw payload `woo_sync_events`-இல் சேமிக்கப்பட்டு உடனே **200** பதில் அனுப்பப்படும் (Woo timeout வராமல் இருக்க). அதன்பின் process செய்யப்படும்.
2. **Reconcile cron (backup):** Vercel Cron ஒவ்வொரு 15 நிமிடமும் `GET /wp-json/wc/v3/orders?modified_after=<last_synced_at>` அழைக்கும். தவறவிட்ட webhooks-ஐ இது பிடித்துவிடும். Failed events-ஐ retry செய்யும் (அதிகபட்சம் 5 முறை).
3. **Initial import:** Go-live-இன்போது கடந்த X மாத customers + pending orders ஒருமுறை import செய்யப்படும் (client முடிவு செய்ய வேண்டும்).

### Mapping
| Woo | ERP |
|---|---|
| `billing` / `shipping` | customer + customer_address (shipping இல்லையென்றால் billing) |
| `customer_id = 0` (guest) | email → phone → (postcode + last name) மூலம் match, இல்லையென்றால் புதிய customer |
| `line_items[].product_id / variation_id` | `products.woo_product_id` / variation → **exchange / new** option |
| `status: processing / on-hold` | `received` (paid ஆனால் `prepaid_online = true`) |
| `status: cancelled / refunded` | `cancelled` |
| `customer_note` | `delivery_notes` |
| `meta_data` (delivery date plugin இருந்தால்) | `requested_date` |

### Duplicate தடுப்பு
- `orders.woo_order_id` **UNIQUE** + upsert → அதே webhook இருமுறை வந்தாலும் ஒரே order தான் உருவாகும்.
- Customer matching-க்கு phone-ஐ E.164 format-ஆகவும் (`+447…`) email-ஐ lowercase-ஆகவும் normalize செய்யப்படும்.
- Admin edit செய்த order-ஐ Woo `order.updated` மீண்டும் overwrite செய்யாது. Woo-இலிருந்து status/cancel மாற்றம் மட்டுமே எடுக்கப்படும், மற்ற மாற்றங்கள் `order_events`-இல் குறிப்பாகச் சேர்க்கப்படும்.
- **One-way only** (Woo → ERP). Delivered status-ஐ Woo-க்குத் திருப்பி அனுப்புவது Phase 4.

---

## 6. Security (RLS)

| Role | அனுமதி |
|---|---|
| **admin** | எல்லா tables-இலும் full access |
| **driver** | தன் `delivery_runs` (`driver_id = auth.uid()`), அந்த runs-இல் உள்ள deliveries, அவற்றுக்குரிய orders/items/customer contact/address மட்டும் **read**. Finance totals, பிற drivers-இன் தரவு, customers list ஆகியவற்றுக்கு அனுமதி இல்லை. |

- Driver writes **RPC மூலம் மட்டுமே** (`complete_delivery(delivery_id, status, reason, empties, notes, payment)`). Driver நேரடியாக tables-ஐ update செய்ய முடியாது, அதனால் price போன்ற fields-ஐ மாற்ற வாய்ப்பில்லை.
- Woo API keys, webhook secret, Supabase service role key ஆகியவை **Vercel env vars**-இல் மட்டுமே இருக்கும்.
- GDPR: customer தரவு UK/EU region-இல் சேமிக்கப்படும் (Supabase **London `eu-west-2`** region).

---

## 7. UI plan

### Design direction
- **Admin:** சுத்தமான, அடர்த்தியான (dense) data UI. இடப்பக்கம் sidebar. Desktop-first, ஆனால் tablet/phone-இலும் வேலை செய்யும்.
- **Driver:** பெரிய தொடு பொத்தான்கள் (min 48px), ஒரு கையால் பயன்படுத்தலாம், வெயிலில் படிக்கக்கூடிய உயர் contrast.
- **Brand:** HertsGas logo + நிறங்கள். Status நிறங்கள் எல்லா screens-இலும் ஒன்றே:
  received = slate · assigned = blue · out for delivery = amber · delivered = green · failed = red · cancelled = gray
- Source badge: `WEB` (Woo) / `PHONE` / `MANUAL`. எந்த order website-இலிருந்து வந்தது என்று ஒரே பார்வையில் தெரியும்.

### Admin navigation
```
┌──────────────┐
│ HertsGas     │
│──────────────│
│ ◉ Today      │  ← dashboard
│ ▤ Orders     │  (badge: new web orders)
│ ☺ Customers  │
│ ▣ Products   │
│──────────────│  Phase 2
│ ⇄ Planning   │
│ 🚚 Drivers    │
│──────────────│  Phase 3
│ £ Finance    │
│──────────────│
│ ⚙ Settings   │  (Business, Users, WooCommerce)
└──────────────┘
```

### Screen 1: Today (dashboard), getbottle "Your day" pattern
```
┌─────────────────────────────────────────────────────────────────┐
│ Today · Fri 5 Dec                           [+ New order]  🔍    │
├───────────┬───────────┬───────────┬───────────┬─────────────────┤
│ New       │ To assign │ Out now   │ Delivered │ Failed          │
│  7  (3web)│    4      │    9      │   12      │   1             │
├───────────┴───────────┴───────────┴───────────┴─────────────────┤
│ Needs attention                                                  │
│  ⚠ 4 orders for today have no driver            → Assign         │
│  ⚠ 1 failed delivery to reschedule              → Review         │
│  ⚠ 2 deliveries: empties missing (+£50?)        → Review         │
│  ⚠ 1 Woo sync error                             → Settings       │
│  £ £273.60 cash to collect from drivers (Ph3)   → Finance        │
├─────────────────────────────────────────────────────────────────┤
│ Recent orders                                    [View all →]    │
│  HG-10231  WEB   J. Smith   HP2 4AB  2× 19kg Propane  £146  New  │
└─────────────────────────────────────────────────────────────────┘
```
Phase 1-இல் orders & sync பகுதிகள் மட்டும் இருக்கும். Phase 2 / 3 lines அந்தந்த phase-இல் சேர்க்கப்படும்.

### Screen 2: Orders list
```
[All] [Received 7] [Assigned] [Out] [Delivered] [Failed] [Cancelled]
🔍 order no, name, phone, postcode   Date ▾   Source ▾   Driver ▾
┌────────┬──────┬────────────┬────────┬──────────────────┬───────┬──────────┐
│ Order  │ Src  │ Customer   │Postcode│ Items            │ Total │ Status   │
├────────┼──────┼────────────┼────────┼──────────────────┼───────┼──────────┤
│HG-10231│ WEB  │ J. Smith   │ HP2 4AB│ 2×19kg P (exch)  │ £146  │ Received │
│HG-10230│PHONE │ Gade Farm… │ HP1 3BP│ 1×47kg P (new)   │ £172  │ Assigned │
└────────┴──────┴────────────┴────────┴──────────────────┴───────┴──────────┘
```

### Screen 3: New / Edit order (ஒரே பக்கம், வேகமான phone entry)
```
Customer   [🔍 phone / name / postcode……]  [+ New customer]
           → J. Smith · 07700 900123 · Trade ✗ · Balance £0.00
Address    (•) 12 High St, Hemel Hempstead HP2 4AB  ( ) + new address
           Gate code 1234 · leave by side gate
Items      Product              Option             Qty  Price   Line
           19kg Propane ▾       (•)Exchange ( )New  2   £73.00  £146.00
           Propane Reg 27mm ▾   –                   1   £18.99  £18.99
           [+ Add item]
Delivery   Date [Today ▾] (after 2 PM → next working day)   Source [Phone ▾]
Notes      [....................................]
                                        Subtotal £137.33 · VAT £27.66
                                        Total    £164.99
                                   [Save]  [Save & add another]
```
- Customer search-இல் phone எண் தட்டச்சு செய்தவுடன் match வரும். புதிய customer-ஐ **dialog-இலேயே** உருவாக்கலாம் (பக்கத்தை விட்டு வெளியேற வேண்டியதில்லை).
- Postcode உள்ளிட்டவுடன் postcodes.io மூலம் town/lat-lng தானாக நிரப்பப்படும். Service area-க்கு வெளியே இருந்தால் எச்சரிக்கை வரும்.

### Screen 4: Customer detail
```
J. Smith  · Domestic · 07700 900123 · j@x.com            [Edit] [+ Order]
┌─────────────┬─────────────┬──────────────┬─────────────┐
│ Orders  14  │ Last order  │ Outstanding  │ Empties out │
│             │ 28 Nov      │ £0.00 (Ph3)  │ 0           │
└─────────────┴─────────────┴──────────────┴─────────────┘
[Orders] [Addresses] [Payments (Ph3)] [Notes]
Delivery instructions: Side gate, dog in garden
Internal notes: Prefers morning, pays cash
```

### Screen 5: Products
Website விலைப் பட்டியலிலிருந்து seed செய்யப்படும். Table-இல் உள்ள columns:
Size, Gas type, Exchange price, New cylinder charge, VAT, Woo link status (✓ linked / ⚠ not mapped).
Woo mapping இல்லாத product-ஐக் கொண்ட order வந்தால் "unmapped product" எச்சரிக்கை காட்டப்படும்.

### Screen 6: Settings → WooCommerce
Connection status · Last sync time · [Sync now] · webhook health · சமீபத்திய 50 sync events (failed ஆனவற்றை retry செய்யும் பொத்தானுடன்).

### Phase 2: Planning
```
Date [Fri 5 Dec ▾]
┌──────────────────┬───────────────────────────┬───────────────────────┐
│ Unassigned (4)   │ Driver: Dave  (6 stops)   │  🗺 Map (Leaflet)      │
│ □ HG-10231 HP2   │ 1 HG-10220 HP1  ⋮⋮        │   depot ● → 1 → 2 → … │
│ □ HG-10229 AL3   │ 2 HG-10225 HP3  ⋮⋮        │                       │
│ [Assign to ▾]    │ [Suggest order] [Send ▶]  │                       │
└──────────────────┴───────────────────────────┴───────────────────────┘
```
Drag & drop மூலம் order-ஐ driver-க்கு ஒதுக்கலாம். "Suggest order" depot-இலிருந்து nearest-neighbour வரிசையைக் கணக்கிடும். ⋮⋮ handle மூலம் கையால் வரிசை மாற்றலாம்.

### Phase 2: Driver PWA
```
┌───────────────────────┐   ┌───────────────────────┐   ┌───────────────────────┐
│ Today · 4 of 11 done  │   │ Stop 5 · HG-10225     │   │ Complete stop         │
│ ███████░░░░░░░░       │   │ J. Smith              │   │ ( ) Delivered         │
│ ✓ 1 HP1 Gade Farm     │   │ 12 High St, HP2 4AB   │   │ ( ) Failed  [reason▾] │
│ ✓ 2 …                 │   │ [📞 Call] [🧭 Navigate]│   │ ( ) Reschedule [date] │
│ ▶ 5 HP2 J. Smith  £0  │   │ 2× 19kg Propane EXCH  │   │ Empties back  [- 2 +] │
│   6 AL3 …       £72   │   │ ⚠ Side gate, dog      │   │ Payment (Ph3) Cash ▾  │
│   ⋮⋮ (drag reorder)   │   │ To collect: £0 (paid) │   │ Amount        £____   │
│                       │   │ [   Complete ▶   ]    │   │ Note [...........]    │
└───────────────────────┘   └───────────────────────┘   │ [   Confirm   ]       │
                                                        └───────────────────────┘
```
"Navigate" பொத்தான் Google Maps / Waze-ஐ postcode உடன் திறக்கும். Prepaid (website) orders-இல் "To collect: £0 (paid)" என்று காட்டப்படும், அதனால் driver மீண்டும் பணம் கேட்க மாட்டார்.

### Phase 3: Finance
Date range, driver, method வாரியான filters. Totals cards (Cash / Card / Bank / Online / On account). Driver-wise collections table, **cash handover confirm**, outstanding balances list, CSV export.

---

## 8. Timeline (4 வாரம், client வரிசைப்படி)

| வாரம் | வேலை |
|---|---|
| **Week 1** | Project setup, Supabase schema + RLS, auth (admin/driver), admin layout, **Products** (seed), **Customers** (CRUD, search, addresses, postcode lookup) |
| **Week 2** | **Orders** (create/edit/list/detail, statuses, audit), Today dashboard, **WooCommerce sync** (webhook + cron + mapping + initial import) |
| **Week 3** | **Delivery planning** (assign, runs, suggested order, map), **Driver PWA** (stops, complete, failed reasons, empties) |
| **Week 4** | **Finance** (payments, handovers, balances, CSV), end-to-end testing, client UAT, production deploy |

> Week 2-இன் இறுதியில் client demo: customers + orders + website orders live-ஆக வருவதைக் காட்டலாம். Client முதலில் பார்க்க விரும்புவது இதுதான்.

---

## 9. Client-இடம் கேட்க வேண்டிய கேள்விகள்

1. WooCommerce sync (+$150) approve ஆகிறதா? **Customers sync**-உம் அதற்குள் அடங்குமா?
2. Woo admin access / REST API keys. Delivery date plugin ஏதேனும் பயன்படுத்தப்படுகிறதா?
3. Website-இல் payment gateway எது (Stripe / PayPal / COD)? எந்த Woo status = "paid"?
4. Initial import: பழைய customers எத்தனை? Orders-ஐ எத்தனை மாதம் பின்னோக்கி import செய்ய வேண்டும்?
5. Drivers எத்தனை பேர், vans எத்தனை? Admin users எத்தனை?
6. Trade customers யார்? Credit terms என்ன?
7. Empty cylinder திரும்பக் கிடைக்கவில்லையென்றால் £50 தானாகச் சேர்க்க வேண்டுமா, அல்லது admin முடிவு செய்ய வேண்டுமா?
8. Bulk discount (10+ bottles) விதிகள் என்ன?
9. Service area postcodes (HP, AL, SG, WD, LU…?)
10. Hosting accounts (Vercel / Supabase) யாருடைய பெயரில் இருக்கும்? 3 மாதத்துக்குப் பிறகு கட்டணத்தை யார் செலுத்துவார்கள்?

---

## 10. Phase 4 (future ideas, getbottle.app-இலிருந்து)
- Cylinder stock: depot full/empty, van stock, customer holdings
- Customer tracking link + delivery ETA email/SMS
- Proof of delivery (photo / signature)
- Offline driver mode (queue + sync)
- Invoices + Xero sync, trade account statements
- Regular / repeat orders (auto-create)
- WhatsApp order intake
- Two-way Woo sync (delivered → Woo "completed")

---

## 11. SaaS-ready அடித்தளம் (இப்போதே, குறைந்த செலவில்)

HertsGas முதல் வாடிக்கையாளர். பின்னர் இதையே பிற UK gas distributors-க்கு SaaS ஆக விற்கலாம். அதனால் **முதல் நாளிலிருந்தே multi-tenant data model** வைத்தால், பின்னால் rewrite செய்யத் தேவையில்லை. இதற்கு கூடுதல் செலவு ~1 நாள் வேலை மட்டுமே.

| இப்போது (v1-இல் சேர்க்கப்படும்) | பின்னர் (SaaS launch, தனி estimate) |
|---|---|
| `organizations` table; **எல்லா tables-இலும் `org_id`** | Self sign-up, onboarding wizard |
| `memberships (user_id, org_id, role)`: owner / admin / office / driver | Stripe subscription billing (vans / users அடிப்படையில்) |
| RLS: `org_id = auth.jwt() ->> 'org_id'` (custom access token hook மூலம் JWT-இல் org) | Custom domain / subdomain per tenant (`hertsgas.app.com`) |
| Org settings: பெயர், logo, accent நிறம், depot location, cut-off நேரம், VAT rates, cylinder charge | Org-வாரி WooCommerce / Shopify connectors |
| Order / customer numbers org-வாரியாக (`HG-10001`) | Usage limits, plan feature flags |
| Woo credentials org-வாரியாக, encrypted (Supabase Vault) | Super-admin console (எல்லா tenants-ஐயும் நிர்வகிக்க) |

> ⚠️ $1,500 quotation-இல் இருப்பது single-business system மட்டுமே. SaaS features (billing, sign-up, multi-domain) அதற்குள் அடங்காது. ஆனால் `org_id` அடித்தளத்தை இப்போதே இலவசமாகச் சேர்ப்பது நல்ல முதலீடு.

---

## 12. வேகம் (Performance)

| இலக்கு | எப்படி |
|---|---|
| முதல் பக்கம் < **1.5s** (iPad, 4G) | Next.js **Server Components** + streaming (`loading.tsx` skeletons); client JS குறைவாக |
| List / search < **200ms** | Postgres indexes: `orders(org_id, delivery_date, status)`, `customers(org_id, phone_normalized)`, **`pg_trgm`** index (name/postcode fuzzy search) |
| பெரிய lists | **Keyset pagination** (offset அல்ல), 50 rows per page |
| Region latency | Supabase **London (eu-west-2)** + Vercel functions **`lhr1`**: DB-க்கும் server-க்கும் இடையே <5ms |
| உடனடி உணர்வு | Order status, stop complete ஆகியவற்றுக்கு **optimistic UI**; Realtime-இல் பிற users-க்கு live update |
| Driver signal இல்லாத இடம் | PWA service worker: round-ஐ cache செய்யும்; actions offline queue → online ஆனதும் sync (Phase 4-இல் முழுமையாக) |
| Bundle | Route-வாரி code splitting, charts lazy-load, icons tree-shaken (lucide), fonts self-hosted (`next/font`) |
| கண்காணிப்பு | Vercel Speed Insights + Sentry performance; slow queries-க்கு Supabase query performance report |

---

## 13. பாதுகாப்பு (Security)

**Data access**
- **RLS எல்லா tables-இலும் கட்டாயம்.** RLS இல்லாத table இருந்தால் CI fail ஆகும் (`supabase db lint`).
- Driver-க்கு RPC functions மட்டும் (`complete_delivery`). Driver tables-இல் நேரடியாக எழுத முடியாது.
- `service_role` key **server-இல் மட்டும்** (webhook / cron). Browser-க்கு ஒருபோதும் போகாது.

**Login**
- Admin / owner: email + password + **MFA (TOTP)** கட்டாயம்.
- Drivers: phone-இல் magic link அல்லது PIN. Session 12 மணி நேரம்.
- **Shared office iPad:** 4-digit PIN மூலம் விரைவான user switch + 10 நிமிடம் idle ஆனால் auto-lock. Audit log-இல் சரியான நபர் பெயர் வரும்.

**Inputs & integrations**
- எல்லா server actions-இலும் **zod validation**. பணம் integer pence; விலை server-இலேயே கணக்கிடப்படும், client அனுப்பும் விலை நம்பப்படாது.
- Woo webhook: HMAC signature verify, timestamp check, **rate limit** (Upstash), idempotent upsert.
- Secrets: Vercel encrypted env + Supabase Vault. Repo-வில் ஒருபோதும் இருக்காது.

**Headers & app**
- Strict **CSP**, HSTS, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` (`next.config` headers).
- CSRF: Server Actions (same-origin) + SameSite=Lax cookies.
- Dependencies: Dependabot + `npm audit` CI-இல்.

**Audit & recovery**
- `audit_log`: யார், எப்போது, எதை மாற்றினார்கள் (orders, payments, prices). Payments delete செய்ய முடியாது, reverse entry மட்டும்.
- Supabase **Point-in-Time Recovery** (Pro plan) + தினசரி backup. மாதம் ஒருமுறை restore test.
- GDPR: UK region-இல் data, customer data export/delete, privacy notice, data retention policy.

---

## 14. Design system (premium UI)

Mockup: HertsGas ERP UI Mockup (claude.ai artifact). BoardUI பாணி ideas அடிப்படையில்.

| Token | மதிப்பு |
|---|---|
| Font | Inter 400/500/600; titles 32/40 semibold, tracking −0.025em; tabular numbers |
| Canvas / card | `#F4F4F5` / `#FFFFFF`, card radius 20, border `rgba(10,10,10,.06)`, shadow `0 1px 2px rgba(10,10,10,.04)` |
| Text | primary `#0A0A0A`, secondary `#737373`, body `#404040` |
| Accent | flame orange gradient `#C2410C → #A3360A` (white text 5.2:1) |
| Status pills | dot + halo: green `#ECFDF3/#067647`, blue `#EFF4FF/#1849A9`, orange `#FFF4ED/#B93815`, red `#FEF3F2/#B42318` |
| Controls | segmented control (sliding white pill), 44px touch targets, inputs 16px on touch devices |
| Glass | `rgba(255,255,255,.72)` + `backdrop-filter: saturate(180%) blur(24px)`, inner highlight |

**Navigation:**
- Desktop (≥1200px): floating sidebar. Workspace switcher, ⌘K search, count badges, sync status, user.
- iPad / phone (<1200px): top bar (search, notifications, avatar) + **iOS-style glass bottom tab bar** (Today, Orders, **+ New order**, Planning, Customers).
- Focused flows (New order, driver stop): tab bar மறைந்து, glass action bar வரும் (Total + Save).

**SaaS UX features:** ⌘K command palette, notification centre, Today/Week/Month switch, KPI sparklines, bar-list charts, skeleton loaders, toast + Undo, dark mode (Phase 4).

**Implementation:** Tailwind v4 CSS variables (semantic tokens → பின்னர் dark mode ஒரு class மூலம்) + shadcn/ui (Radix) components, எங்கள் tokens-இல் restyle செய்யப்படும்.
