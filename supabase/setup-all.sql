-- HertsGas ERP: full database setup (migrations 001-009 + seed). Paste into Supabase → SQL Editor → Run, once, on a new project.

-- ════════ migrations/20261205000001_init.sql ════════
-- HertsGas ERP: Phase 1 schema (SaaS-ready: every business table carries org_id)
-- Run in Supabase SQL editor (or `supabase db push`). Region: London (eu-west-2).

create extension if not exists pg_trgm;
create extension if not exists citext;

create schema if not exists private;

-- ───────────────────────── Types ─────────────────────────
create type public.member_role as enum ('owner', 'admin', 'office', 'driver');
create type public.customer_type as enum ('domestic', 'trade');
create type public.record_source as enum ('manual', 'phone', 'woocommerce', 'whatsapp');
create type public.order_status as enum ('received', 'assigned', 'out_for_delivery', 'delivered', 'failed', 'cancelled');
create type public.payment_status as enum ('unpaid', 'part_paid', 'paid');
create type public.payment_plan as enum ('driver_collects', 'prepaid', 'on_account');
create type public.cylinder_option as enum ('exchange', 'new');
create type public.product_category as enum ('propane', 'butane', 'bbq_patio', 'forklift', 'accessory');
create type public.sync_status as enum ('pending', 'processed', 'failed', 'skipped');

-- ───────────────────────── Tenancy ─────────────────────────
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  name text not null,
  order_prefix text not null default 'HG',
  next_order_no integer not null default 10001,
  next_customer_no integer not null default 1,
  -- depot, cut-off and pricing rules live here so each tenant can differ
  settings jsonb not null default jsonb_build_object(
    'timezone', 'Europe/London',
    'cutoff', '14:00',
    'depot_postcode', 'HP1 3BP',
    'depot_lat', 51.7807,
    'depot_lng', -0.5196,
    'cylinder_charge_pence', 5000,
    'working_days', jsonb_build_array(1, 2, 3, 4, 5)
  ),
  woo_last_synced_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.memberships (
  user_id uuid not null references auth.users (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  role public.member_role not null default 'office',
  full_name text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (user_id, org_id)
);

-- ───────────────────────── Customers ─────────────────────────
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  customer_no text not null,
  type public.customer_type not null default 'domestic',
  first_name text not null default '',
  last_name text not null default '',
  company_name text not null default '',
  email citext,
  phone text not null default '',
  phone_normalized text not null default '',
  is_trade_account boolean not null default false,
  delivery_instructions text not null default '',
  internal_notes text not null default '',
  source public.record_source not null default 'manual',
  woo_customer_id bigint,
  search text generated always as (
    lower(first_name || ' ' || last_name || ' ' || company_name || ' ' || coalesce(email::text, '') || ' ' || phone_normalized || ' ' || customer_no)
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, customer_no),
  unique (org_id, woo_customer_id)
);
create index customers_org_phone on public.customers (org_id, phone_normalized);
create index customers_org_email on public.customers (org_id, email);
create index customers_search_trgm on public.customers using gin (search gin_trgm_ops);

create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  label text not null default 'Home',
  line1 text not null,
  line2 text not null default '',
  town text not null default '',
  county text not null default '',
  postcode text not null,
  lat double precision,
  lng double precision,
  access_notes text not null default '',
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create index customer_addresses_customer on public.customer_addresses (customer_id);
create index customer_addresses_postcode on public.customer_addresses (org_id, postcode);

-- ───────────────────────── Products ─────────────────────────
create table public.products (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  sku text not null default '',
  name text not null,
  category public.product_category not null,
  size_kg numeric(6, 2),
  is_cylinder boolean not null default true,
  price_pence integer not null check (price_pence >= 0),            -- refill / exchange price, inc. VAT
  cylinder_charge_pence integer not null default 0 check (cylinder_charge_pence >= 0), -- added when "new cylinder"
  vat_rate numeric(4, 2) not null default 5,
  woo_product_id bigint,
  woo_variation_ids bigint[] not null default '{}',
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index products_org on public.products (org_id, active, sort_order);
create index products_woo on public.products (org_id, woo_product_id);

-- ───────────────────────── Orders ─────────────────────────
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  order_no text not null,
  customer_id uuid not null references public.customers (id),
  address_id uuid references public.customer_addresses (id) on delete set null,
  delivery_address jsonb not null default '{}',   -- snapshot at order time
  source public.record_source not null default 'manual',
  woo_order_id bigint,
  woo_order_number text,
  status public.order_status not null default 'received',
  payment_plan public.payment_plan not null default 'driver_collects',
  payment_status public.payment_status not null default 'unpaid',
  delivery_date date,
  delivery_notes text not null default '',
  subtotal_pence integer not null default 0,
  vat_pence integer not null default 0,
  total_pence integer not null default 0,
  has_unmapped_items boolean not null default false,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, order_no),
  unique (org_id, woo_order_id)
);
create index orders_org_date_status on public.orders (org_id, delivery_date, status);
create index orders_org_created on public.orders (org_id, created_at desc);
create index orders_customer on public.orders (customer_id, created_at desc);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  product_id uuid references public.products (id),
  description text not null,
  quantity integer not null check (quantity > 0),
  cylinder_option public.cylinder_option,
  unit_price_pence integer not null,
  cylinder_charge_pence integer not null default 0,
  vat_rate numeric(4, 2) not null default 5,
  line_total_pence integer not null,
  woo_line_id bigint
);
create index order_items_order on public.order_items (order_id);

-- append-only history of everything that happens to an order (audit trail)
create table public.order_events (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  type text not null,
  from_status public.order_status,
  to_status public.order_status,
  note text not null default '',
  actor_id uuid references auth.users (id),
  created_at timestamptz not null default now()
);
create index order_events_order on public.order_events (order_id, created_at);

-- ───────────────────────── WooCommerce sync + alerts ─────────────────────────
create table public.woo_sync_events (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  delivery_id text,
  topic text not null,
  woo_id bigint,
  payload jsonb not null,
  status public.sync_status not null default 'pending',
  error text,
  attempts integer not null default 0,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (org_id, delivery_id)
);
create index woo_sync_events_status on public.woo_sync_events (org_id, status, received_at);

create table public.notifications (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  type text not null,                 -- new_order | unmapped_product | sync_error
  title text not null,
  body text not null default '',
  link text not null default '',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_org on public.notifications (org_id, created_at desc);

-- ───────────────────────── Helpers ─────────────────────────
-- Is the signed-in user an active member of this org with one of these roles?
create or replace function private.has_org_role(p_org uuid, p_roles public.member_role[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.user_id = (select auth.uid()) and m.org_id = p_org and m.active and m.role = any (p_roles)
  );
$$;

create or replace function private.is_staff(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_org_role(p_org, array['owner', 'admin', 'office']::public.member_role[]);
$$;

create or replace function private.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create trigger customers_touch before update on public.customers for each row execute function private.touch_updated_at();
create trigger products_touch before update on public.products for each row execute function private.touch_updated_at();
create trigger orders_touch before update on public.orders for each row execute function private.touch_updated_at();

-- Atomic per-org numbering: HG-10001, HG-C-00001
create or replace function private.assign_order_no()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_prefix text; v_no integer;
begin
  if new.order_no is null or new.order_no = '' then
    update public.organizations set next_order_no = next_order_no + 1
      where id = new.org_id returning order_prefix, next_order_no - 1 into v_prefix, v_no;
    new.order_no := v_prefix || '-' || v_no;
  end if;
  return new;
end $$;
create trigger orders_number before insert on public.orders for each row execute function private.assign_order_no();

create or replace function private.assign_customer_no()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_prefix text; v_no integer;
begin
  if new.customer_no is null or new.customer_no = '' then
    update public.organizations set next_customer_no = next_customer_no + 1
      where id = new.org_id returning order_prefix, next_customer_no - 1 into v_prefix, v_no;
    new.customer_no := v_prefix || '-C-' || lpad(v_no::text, 5, '0');
  end if;
  return new;
end $$;
create trigger customers_number before insert on public.customers for each row execute function private.assign_customer_no();

-- New website order → in-app alert (picked up live by Supabase Realtime)
create or replace function private.notify_new_order()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if new.source = 'woocommerce' then
    select trim(coalesce(nullif(c.company_name, ''), c.first_name || ' ' || c.last_name)) into v_name
      from public.customers c where c.id = new.customer_id;
    insert into public.notifications (org_id, type, title, body, link)
    values (new.org_id, 'new_order',
            'New website order ' || new.order_no,
            coalesce(v_name, 'Customer') || ' · £' || to_char(new.total_pence / 100.0, 'FM999G990D00'),
            '/orders/' || new.id);
  end if;
  return new;
end $$;
create trigger orders_notify after insert on public.orders for each row execute function private.notify_new_order();

-- Outstanding balance per customer (always computed, never stored)
create or replace view public.customer_balances with (security_invoker = true) as
select c.id as customer_id, c.org_id,
       count(o.id) filter (where o.status <> 'cancelled') as order_count,
       coalesce(sum(o.total_pence) filter (where o.status not in ('cancelled', 'failed')), 0) as total_spent_pence,
       max(o.created_at) as last_order_at
from public.customers c
left join public.orders o on o.customer_id = c.id
group by c.id, c.org_id;

-- ════════ migrations/20261205000002_rls.sql ════════
-- Row Level Security: every table is locked down. Staff (owner/admin/office) of an org
-- see only that org's rows. Drivers get access in Phase 2 through RPC functions only.
-- The WooCommerce webhook and cron run server-side with the service role (bypasses RLS)
-- and always set org_id explicitly.

alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.customers enable row level security;
alter table public.customer_addresses enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_events enable row level security;
alter table public.woo_sync_events enable row level security;
alter table public.notifications enable row level security;

-- organizations: members can read their org; owners/admins can edit settings
create policy org_read on public.organizations for select to authenticated
  using (private.has_org_role(id, array['owner', 'admin', 'office', 'driver']::public.member_role[]));
create policy org_update on public.organizations for update to authenticated
  using (private.has_org_role(id, array['owner', 'admin']::public.member_role[]))
  with check (private.has_org_role(id, array['owner', 'admin']::public.member_role[]));

-- memberships: see your own rows; owners/admins see and manage the team
create policy members_read on public.memberships for select to authenticated
  using (user_id = (select auth.uid()) or private.has_org_role(org_id, array['owner', 'admin']::public.member_role[]));
create policy members_manage on public.memberships for all to authenticated
  using (private.has_org_role(org_id, array['owner', 'admin']::public.member_role[]))
  with check (private.has_org_role(org_id, array['owner', 'admin']::public.member_role[]));

-- staff tables: one policy each for read/insert/update; no deletes from the app
do $$
declare t text;
begin
  foreach t in array array['customers', 'customer_addresses', 'products', 'orders', 'order_items'] loop
    execute format('create policy %1$s_read on public.%1$s for select to authenticated using (private.is_staff(org_id))', t);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated with check (private.is_staff(org_id))', t);
    execute format('create policy %1$s_update on public.%1$s for update to authenticated using (private.is_staff(org_id)) with check (private.is_staff(org_id))', t);
  end loop;
end $$;

-- order items can be replaced while an order is being edited
create policy order_items_delete on public.order_items for delete to authenticated using (private.is_staff(org_id));
-- addresses can be removed by staff
create policy customer_addresses_delete on public.customer_addresses for delete to authenticated using (private.is_staff(org_id));

-- audit trail: read + append only
create policy order_events_read on public.order_events for select to authenticated using (private.is_staff(org_id));
create policy order_events_insert on public.order_events for insert to authenticated
  with check (private.is_staff(org_id) and actor_id = (select auth.uid()));

-- sync log: staff can read (settings page); only the server writes
create policy woo_sync_events_read on public.woo_sync_events for select to authenticated using (private.is_staff(org_id));

-- alerts: staff read and mark as read
create policy notifications_read on public.notifications for select to authenticated using (private.is_staff(org_id));
create policy notifications_update on public.notifications for update to authenticated
  using (private.is_staff(org_id)) with check (private.is_staff(org_id));

-- balances view runs with the caller's rights (security_invoker) so RLS above applies

-- Live alerts: stream new notification rows to signed-in staff (RLS applies to Realtime)
alter publication supabase_realtime add table public.notifications;
alter publication supabase_realtime add table public.orders;

-- Lock down helper schema
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

-- ════════ migrations/20261205000003_product_images.sql ════════
-- Product photos: one public image per product, stored in Supabase Storage.
-- Files live at product-images/<org_id>/<product_id>-<timestamp>.webp so every business has its own folder.

alter table public.products add column if not exists image_url text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 2097152, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

-- Anyone may view (bucket is public: product photos are not secret).
-- Only staff of the business that owns the folder may add, change or remove files.
create policy product_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and private.is_staff(((storage.foldername(name))[1])::uuid));
create policy product_images_update on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and private.is_staff(((storage.foldername(name))[1])::uuid));
create policy product_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and private.is_staff(((storage.foldername(name))[1])::uuid));

-- ════════ migrations/20261205000004_invoice_payment_signature.sql ════════
-- Phase 1 extras: product descriptions, how/when an order was paid, delivery time slot,
-- proof of delivery (customer signature) for the PDF invoice.

alter table public.products
  add column if not exists description text not null default '';

alter table public.orders
  add column if not exists payment_method text not null default '',        -- e.g. stripe, cod, bacs, cash, card, bank_transfer
  add column if not exists payment_method_title text not null default '',  -- what the customer saw, e.g. "Credit / debit card (Stripe)"
  add column if not exists paid_at timestamptz,
  add column if not exists delivery_slot text not null default '',         -- e.g. "Morning (8am–12pm)"
  add column if not exists delivered_at timestamptz,
  add column if not exists signed_name text not null default '',
  add column if not exists signature_data text,                            -- small PNG data URL from the tablet/phone pad
  add constraint orders_signature_size check (signature_data is null or length(signature_data) < 300000);

-- ════════ migrations/20261205000005_reports_expenses.sql ════════
-- Reports: what each product costs HertsGas (for gross profit) and day-to-day business
-- expenses (for net profit). Only owners and admins can see or change expenses.

alter table public.products
  add column if not exists cost_pence integer not null default 0 check (cost_pence >= 0); -- buy price per unit, ex VAT

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  spent_on date not null default current_date,
  category text not null check (category in ('fuel', 'wages', 'vehicle', 'rent', 'insurance', 'stock', 'marketing', 'other')),
  description text not null default '' check (length(description) <= 200),
  amount_pence integer not null check (amount_pence > 0 and amount_pence <= 100000000), -- ex VAT
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists expenses_org_day on public.expenses (org_id, spent_on);

alter table public.expenses enable row level security;
create policy expenses_read on public.expenses for select to authenticated
  using (private.has_org_role(org_id, array['owner', 'admin']::public.member_role[]));
create policy expenses_insert on public.expenses for insert to authenticated
  with check (private.has_org_role(org_id, array['owner', 'admin']::public.member_role[]) and created_by = (select auth.uid()));
create policy expenses_delete on public.expenses for delete to authenticated
  using (private.has_org_role(org_id, array['owner', 'admin']::public.member_role[]));

-- ════════ migrations/20261206000006_stock.sql ════════
-- Stock: one count of full cylinders / items per product, kept in step with the website.
-- Taken when an order is placed, given back when it is cancelled, fails or is deleted before delivery.

alter table public.products
  add column if not exists stock_qty integer,                                          -- null = not counted
  add column if not exists low_stock_at integer not null default 5 check (low_stock_at >= 0);

-- Orders that hold stock while open. Delivered orders are final: editing their items does not move stock.
create or replace function private.stock_open(s public.order_status)
returns boolean language sql immutable set search_path = '' as $$
  select s in ('received', 'assigned', 'out_for_delivery')
$$;

create or replace function private.order_item_stock()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_status public.order_status;
begin
  if tg_op in ('DELETE', 'UPDATE') and old.product_id is not null then
    select status into v_status from public.orders where id = old.order_id;
    if v_status is not null and private.stock_open(v_status) then
      update public.products set stock_qty = stock_qty + old.quantity where id = old.product_id and stock_qty is not null;
    end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.product_id is not null then
    select status into v_status from public.orders where id = new.order_id;
    if v_status is not null and private.stock_open(v_status) then
      update public.products set stock_qty = stock_qty - new.quantity where id = new.product_id and stock_qty is not null;
    end if;
  end if;
  return null;
end $$;

drop trigger if exists order_items_stock on public.order_items;
create trigger order_items_stock after insert or delete or update of quantity, product_id on public.order_items
  for each row execute function private.order_item_stock();

-- Status changes: cancelled / failed gives the stock back; reopening takes it again.
create or replace function private.order_status_stock()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_dir integer := 0;
begin
  if private.stock_open(old.status) and new.status in ('cancelled', 'failed') then v_dir := 1;
  elsif old.status in ('cancelled', 'failed') and private.stock_open(new.status) then v_dir := -1;
  end if;
  if v_dir <> 0 then
    update public.products p set stock_qty = p.stock_qty + v_dir * i.qty
      from (select product_id, sum(quantity) as qty from public.order_items where order_id = new.id and product_id is not null group by product_id) i
     where p.id = i.product_id and p.stock_qty is not null;
  end if;
  return null;
end $$;

drop trigger if exists orders_status_stock on public.orders;
create trigger orders_status_stock after update of status on public.orders
  for each row when (old.status is distinct from new.status) execute function private.order_status_stock();

-- Deleting an open order gives its stock back (its items are removed by the cascade afterwards).
create or replace function private.order_delete_stock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if private.stock_open(old.status) then
    update public.products p set stock_qty = p.stock_qty + i.qty
      from (select product_id, sum(quantity) as qty from public.order_items where order_id = old.id and product_id is not null group by product_id) i
     where p.id = i.product_id and p.stock_qty is not null;
  end if;
  return old;
end $$;

drop trigger if exists orders_delete_stock on public.orders;
create trigger orders_delete_stock before delete on public.orders
  for each row execute function private.order_delete_stock();

-- Low stock → in-app alert, once each time the count drops to the warning level.
create or replace function private.low_stock_alert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.stock_qty is not null and new.active and new.stock_qty <= new.low_stock_at
     and (old.stock_qty is null or old.stock_qty > new.low_stock_at) then
    insert into public.notifications (org_id, type, title, body, link)
    values (new.org_id, 'low_stock',
            case when new.stock_qty <= 0 then 'Out of stock: ' else 'Low stock: ' end || new.name,
            new.stock_qty || ' left (warning at ' || new.low_stock_at || ')',
            '/products');
  end if;
  return null;
end $$;

drop trigger if exists products_low_stock on public.products;
create trigger products_low_stock after update of stock_qty, low_stock_at on public.products
  for each row execute function private.low_stock_alert();

-- ════════ migrations/20261211000007_drivers_finance.sql ════════
-- Phase 2: drivers and finance.
--  * Drivers sign in and see only the jobs assigned to them (read only).
--  * Every money-in is a row in payments (the ledger). Marking an order paid adds one automatically.
--  * Trade account payments are recorded against the customer and settle the oldest account orders first.
--  * End-of-day cash handover per driver; expenses get a VAT amount for the VAT return.
-- Safe to run more than once.

-- ───────── Team ─────────
alter table public.memberships add column if not exists email text not null default '';
alter table public.memberships add column if not exists phone text not null default '';

-- ───────── Orders: driver + how much is paid ─────────
alter table public.orders add column if not exists driver_id uuid references auth.users (id) on delete set null;
alter table public.orders add column if not exists paid_pence integer not null default 0 check (paid_pence >= 0);
create index if not exists orders_driver_day on public.orders (driver_id, delivery_date) where driver_id is not null;

-- ───────── Payments ledger ─────────
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  customer_id uuid references public.customers (id) on delete set null,
  order_id uuid references public.orders (id) on delete cascade,
  amount_pence integer not null check (amount_pence > 0 and amount_pence <= 100000000),
  method text not null default 'other' check (length(method) <= 40),   -- cash, card, bank_transfer, online, cheque, other
  received_at timestamptz not null default now(),
  driver_id uuid references auth.users (id) on delete set null,          -- who collected it (cash handover)
  note text not null default '' check (length(note) <= 300),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists payments_org_time on public.payments (org_id, received_at desc);
create index if not exists payments_customer on public.payments (customer_id, received_at);
create index if not exists payments_order on public.payments (order_id);

-- An order that becomes paid (delivery, Mark paid, website) writes the missing amount into the ledger.
create or replace function private.order_paid_ledger()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.payment_status = 'paid' and coalesce(new.paid_pence, 0) < new.total_pence
     and (tg_op = 'INSERT' or old.payment_status is distinct from 'paid') then
    insert into public.payments (org_id, customer_id, order_id, amount_pence, method, received_at, driver_id, created_by)
    values (new.org_id, new.customer_id, new.id, new.total_pence - coalesce(new.paid_pence, 0),
            case when new.payment_method in ('cash', 'card', 'bank_transfer', 'cheque') then new.payment_method
                 when new.payment_method = '' then 'other' else 'online' end,
            coalesce(new.paid_at, now()),
            case when new.payment_method in ('cash', 'card') then new.driver_id end, auth.uid());
    new.paid_pence := new.total_pence;
  end if;
  return new;
end $$;

drop trigger if exists orders_paid_ledger on public.orders;
create trigger orders_paid_ledger before insert or update of payment_status on public.orders
  for each row execute function private.order_paid_ledger();

-- Existing paid orders go into the ledger once (with the date they were paid).
insert into public.payments (org_id, customer_id, order_id, amount_pence, method, received_at, driver_id)
select o.org_id, o.customer_id, o.id, o.total_pence,
       case when o.payment_method in ('cash', 'card', 'bank_transfer', 'cheque') then o.payment_method
            when o.payment_method = '' then 'other' else 'online' end,
       coalesce(o.paid_at, o.delivered_at, o.created_at), case when o.payment_method in ('cash', 'card') then o.driver_id end
  from public.orders o
 where o.payment_status = 'paid' and o.total_pence > 0 and o.paid_pence = 0
   and not exists (select 1 from public.payments p where p.order_id = o.id);
update public.orders set paid_pence = total_pence where payment_status = 'paid' and paid_pence = 0;

-- ───────── Cash handover ─────────
create table if not exists public.cash_handovers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  driver_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  expected_pence integer not null default 0,
  counted_pence integer not null default 0 check (counted_pence >= 0),
  note text not null default '' check (length(note) <= 300),
  received_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (org_id, driver_id, day)
);

-- ───────── Expenses: VAT paid, for the VAT return ─────────
alter table public.expenses add column if not exists vat_pence integer not null default 0 check (vat_pence >= 0);

-- ───────── Row security ─────────
alter table public.payments enable row level security;
alter table public.cash_handovers enable row level security;

drop policy if exists payments_read on public.payments;
drop policy if exists payments_insert on public.payments;
drop policy if exists payments_delete on public.payments;
create policy payments_read on public.payments for select to authenticated using (private.is_staff(org_id));
create policy payments_insert on public.payments for insert to authenticated with check (private.is_staff(org_id));
create policy payments_delete on public.payments for delete to authenticated
  using (private.has_org_role(org_id, array['owner', 'admin']::public.member_role[]));

drop policy if exists cash_handovers_read on public.cash_handovers;
drop policy if exists cash_handovers_write on public.cash_handovers;
create policy cash_handovers_read on public.cash_handovers for select to authenticated using (private.is_staff(org_id));
create policy cash_handovers_write on public.cash_handovers for all to authenticated
  using (private.is_staff(org_id)) with check (private.is_staff(org_id));

-- Drivers: read only, and only their own jobs (plus the customer, address and items on them).
drop policy if exists orders_driver_read on public.orders;
drop policy if exists order_items_driver_read on public.order_items;
drop policy if exists customers_driver_read on public.customers;
drop policy if exists customer_addresses_driver_read on public.customer_addresses;
create policy orders_driver_read on public.orders for select to authenticated
  using (driver_id = (select auth.uid()) and private.has_org_role(org_id, array['driver']::public.member_role[]));
create policy order_items_driver_read on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_items.order_id and o.driver_id = (select auth.uid())));
create policy customers_driver_read on public.customers for select to authenticated
  using (exists (select 1 from public.orders o where o.customer_id = customers.id and o.driver_id = (select auth.uid())));
create policy customer_addresses_driver_read on public.customer_addresses for select to authenticated
  using (exists (select 1 from public.orders o where o.address_id = customer_addresses.id and o.driver_id = (select auth.uid())));

-- Shows a result row when everything above worked.
select 'Migration 007 done' as result,
       (select count(*) from public.payments) as payments_in_ledger,
       (select count(*) from public.orders where driver_id is not null) as orders_with_driver;

-- ════════ migrations/20261219000008_driver_delivery.sql ════════
-- HertsGas ERP: migration 008. Drivers complete their own stops, a safe payment ledger, failure reasons and empties.
-- Run after 007 in Supabase → SQL Editor. Safe to run twice.

-- ───────────────────────── What the driver records at the door ─────────────────────────
alter table public.orders add column if not exists empties_back smallint check (empties_back is null or empties_back between 0 and 200);
alter table public.orders add column if not exists failed_reason text not null default '' check (length(failed_reason) <= 300);
-- Who marked it delivered or failed (driver or office), for the office to see.
alter table public.orders add column if not exists completed_by uuid references auth.users (id) on delete set null;

-- ───────────────────────── Fix: orders created as already paid ─────────────────────────
-- 007 wrote the payment in a BEFORE INSERT trigger, when the order row does not exist yet, so the
-- payments → orders foreign key failed (website prepaid orders, phone orders taken as paid).
-- Now: BEFORE UPDATE keeps working as before; new paid orders write their payment AFTER INSERT.
create or replace function private.order_paid_ledger()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.payment_status = 'paid' and coalesce(new.paid_pence, 0) < new.total_pence
     and old.payment_status is distinct from 'paid' then
    insert into public.payments (org_id, customer_id, order_id, amount_pence, method, received_at, driver_id, created_by)
    values (new.org_id, new.customer_id, new.id, new.total_pence - coalesce(new.paid_pence, 0),
            case when new.payment_method in ('cash', 'card', 'bank_transfer', 'cheque') then new.payment_method
                 when new.payment_method = '' then 'other' else 'online' end,
            coalesce(new.paid_at, now()),
            case when new.payment_method in ('cash', 'card') then new.driver_id end, auth.uid());
    new.paid_pence := new.total_pence;
  end if;
  return new;
end $$;

create or replace function private.order_paid_ledger_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.payment_status = 'paid' and coalesce(new.paid_pence, 0) < new.total_pence then
    insert into public.payments (org_id, customer_id, order_id, amount_pence, method, received_at, driver_id, created_by)
    values (new.org_id, new.customer_id, new.id, new.total_pence - coalesce(new.paid_pence, 0),
            case when new.payment_method in ('cash', 'card', 'bank_transfer', 'cheque') then new.payment_method
                 when new.payment_method = '' then 'other' else 'online' end,
            coalesce(new.paid_at, now()),
            case when new.payment_method in ('cash', 'card') then new.driver_id end, auth.uid());
    update public.orders set paid_pence = new.total_pence where id = new.id;
  end if;
  return null;
end $$;

drop trigger if exists orders_paid_ledger on public.orders;
create trigger orders_paid_ledger before update of payment_status on public.orders
  for each row execute function private.order_paid_ledger();
drop trigger if exists orders_paid_ledger_insert on public.orders;
create trigger orders_paid_ledger_insert after insert on public.orders
  for each row execute function private.order_paid_ledger_insert();

-- ───────────────────────── Payments can never be deleted ─────────────────────────
-- No delete rule for anyone, and an order that has money against it cannot be deleted (cancel it instead).
drop policy if exists payments_delete on public.payments;
alter table public.payments drop constraint if exists payments_order_id_fkey;
alter table public.payments add constraint payments_order_id_fkey
  foreign key (order_id) references public.orders (id) on delete restrict;

-- Driver writes go through the app server after it checks the job is theirs (lib/delivery-complete.ts);
-- drivers still have no write rule on any table.

select 'Migration 008 done' as result;

-- ════════ migrations/20261226000009_refunds_security.sql ════════
-- HertsGas ERP: migration 009. Refunds, undo a wrong "Delivered", and tighter access rules.
-- Run after 008 in Supabase → SQL Editor, once the new app version is live. Safe to run twice.

-- ───────────────────────── Refunds in the payment ledger ─────────────────────────
-- Money back is a minus row, so the original payment is never changed or deleted.
-- sale_refund_pence: the part of a refund that also reduces the sale (goods already delivered), for profit and VAT.
alter table public.payments add column if not exists sale_refund_pence integer not null default 0;
alter table public.payments drop constraint if exists payments_amount_pence_check;
alter table public.payments drop constraint if exists payments_amount_ok;
alter table public.payments add constraint payments_amount_ok
  check (amount_pence <> 0 and abs(amount_pence) <= 100000000 and sale_refund_pence >= 0 and sale_refund_pence <= greatest(0, -amount_pence));
alter table public.orders add column if not exists refunded_pence integer not null default 0 check (refunded_pence >= 0);

-- Minus rows only come from the two functions below, never straight from a signed-in user.
drop policy if exists payments_insert on public.payments;
create policy payments_insert on public.payments for insert to authenticated
  with check (private.is_staff(org_id) and amount_pence > 0);

-- Owner/admin: give money back. First anything overpaid (or everything, on a cancelled order), then the sale itself.
create or replace function public.refund_order(p_order uuid, p_amount integer, p_method text, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_over integer; v_sale_left integer; v_from_over integer; v_paid integer;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null or not private.has_org_role(o.org_id, array['owner', 'admin']::public.member_role[]) then
    raise exception 'not_allowed';
  end if;
  if p_method not in ('cash', 'card', 'bank_transfer', 'online', 'cheque') then raise exception 'bad_method'; end if;
  v_over := case when o.status = 'cancelled' then o.paid_pence else greatest(0, o.paid_pence - o.total_pence) end;
  v_sale_left := case when o.status = 'delivered' then greatest(0, least(o.paid_pence, o.total_pence) - o.refunded_pence) else 0 end;
  if p_amount is null or p_amount <= 0 or p_amount > v_over + v_sale_left then raise exception 'too_much'; end if;
  v_from_over := least(p_amount, v_over);
  v_paid := o.paid_pence - v_from_over;

  insert into public.payments (org_id, customer_id, order_id, amount_pence, sale_refund_pence, method, note, created_by)
  values (o.org_id, o.customer_id, o.id, -p_amount, p_amount - v_from_over, p_method, left(coalesce(p_note, ''), 300), auth.uid());

  update public.orders set refunded_pence = refunded_pence + (p_amount - v_from_over) where id = o.id;
  if v_from_over > 0 then
    update public.orders set paid_pence = v_paid,
      payment_status = (case when v_paid <= 0 then 'unpaid' when v_paid >= total_pence then 'paid' else 'part_paid' end)::public.payment_status,
      paid_at = case when v_paid <= 0 then null else paid_at end
     where id = o.id;
  end if;
  insert into public.order_events (org_id, order_id, type, note, actor_id)
  values (o.org_id, o.id, 'refund', '£' || to_char(p_amount / 100.0, 'FM999999990.00') || ' by ' || replace(p_method, '_', ' ') || case when coalesce(p_note, '') <> '' then ': ' || left(p_note, 300) else '' end, auth.uid());
end $$;

-- Staff: a stop was marked Delivered by mistake. It goes back on the road. Stock does not move: it was
-- taken when the order was placed and stays taken. Money recorded with that delivery can be taken out again.
create or replace function public.reopen_delivery(p_order uuid, p_date date, p_undo_payment boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_undo integer := 0; v_to public.order_status;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null or not private.is_staff(o.org_id) then raise exception 'not_allowed'; end if;
  if o.status <> 'delivered' then raise exception 'not_delivered'; end if;
  if o.refunded_pence > 0 then raise exception 'has_refund'; end if;
  if p_date is null then raise exception 'bad_date'; end if;

  if p_undo_payment and o.delivered_at is not null then
    select coalesce(sum(amount_pence), 0) into v_undo from public.payments where order_id = o.id and received_at = o.delivered_at;
    v_undo := least(v_undo, o.paid_pence);
    if v_undo > 0 then
      -- Same time, method and driver, so that day's driver cash is right again.
      insert into public.payments (org_id, customer_id, order_id, amount_pence, method, received_at, driver_id, note, created_by)
      select p.org_id, p.customer_id, p.order_id, -v_undo, p.method, p.received_at, p.driver_id, 'Correction: delivery undone', auth.uid()
        from public.payments p where p.order_id = o.id and p.received_at = o.delivered_at and p.amount_pence > 0 order by p.created_at desc limit 1;
    end if;
  end if;

  v_to := case when o.driver_id is null then 'received' else 'assigned' end;
  update public.orders set status = v_to, delivery_date = p_date, delivered_at = null, signed_name = '', signature_data = null,
         empties_back = null, completed_by = null, failed_reason = ''
   where id = o.id;
  if v_undo > 0 then
    update public.orders set paid_pence = o.paid_pence - v_undo,
      payment_status = (case when o.paid_pence - v_undo <= 0 then 'unpaid' else 'part_paid' end)::public.payment_status,
      payment_method = '', payment_method_title = '', paid_at = null
     where id = o.id;
  end if;
  insert into public.order_events (org_id, order_id, type, from_status, to_status, note, actor_id)
  values (o.org_id, o.id, 'status', 'delivered', v_to, 'Delivered undone' || case when v_undo > 0 then ': £' || to_char(v_undo / 100.0, 'FM999999990.00') || ' payment taken out' else '' end, auth.uid());
end $$;

revoke all on function public.refund_order(uuid, integer, text, text) from public, anon;
revoke all on function public.reopen_delivery(uuid, date, boolean) from public, anon;
grant execute on function public.refund_order(uuid, integer, text, text) to authenticated;
grant execute on function public.reopen_delivery(uuid, date, boolean) to authenticated;

-- ───────────────────────── Tighter access ─────────────────────────
-- Team changes only go through the app server, which checks the role: an admin can no longer make themselves owner.
drop policy if exists members_manage on public.memberships;

-- Drivers have no direct read of any customer or order table. Their jobs page is built on the app server,
-- which sends only the name, phone, address and items of their own stops.
drop policy if exists orders_driver_read on public.orders;
drop policy if exists order_items_driver_read on public.order_items;
drop policy if exists customers_driver_read on public.customers;
drop policy if exists customer_addresses_driver_read on public.customer_addresses;

-- Tell the API about the new columns and functions straight away.
notify pgrst, 'reload schema';

select 'Migration 009 done' as result;

-- ════════ seed.sql ════════
-- HertsGas tenant + product catalogue (prices from hertsgas.co.uk, Dec 2026, inc. VAT).
-- After running: create your user in Supabase Auth, then run the membership insert at the bottom.

insert into public.organizations (slug, name, order_prefix)
values ('hertsgas', 'HertsGas', 'HG')
on conflict (slug) do nothing;

with org as (select id from public.organizations where slug = 'hertsgas')
insert into public.products (org_id, sku, name, category, size_kg, is_cylinder, price_pence, cylinder_charge_pence, vat_rate, sort_order)
select org.id, p.sku, p.name, p.category::public.product_category, p.size_kg, p.is_cyl, p.price, p.charge, p.vat, p.sort
from org, (values
  ('HG-PROPANE-3.9KG', '3.9kg Propane',          'propane',   3.9,  true, 3899, 5000, 5,  10),
  ('HG-PROPANE-6KG',   '6kg Leisure Propane',    'propane',   6,    true, 4100, 5000, 5,  20),
  ('HG-PROPANE-11KG',  '11kg Leisure Propane',   'propane',   11,   true, 5900, 5000, 5,  30),
  ('HG-PROPANE-19KG',  '19kg Propane',           'propane',   19,   true, 7300, 5000, 5,  40),
  ('HG-PROPANE-47KG',  '47kg Propane',           'propane',   47,   true, 12200, 5000, 5, 50),
  ('HG-FLT-18KG',      '18kg Forklift (FLT) Gas','forklift',  18,   true, 6050, 5000, 5,  60),
  ('HG-BUTANE-4.5KG',  '4.5kg Butane',           'butane',    4.5,  true, 3899, 5000, 5,  70),
  ('HG-BUTANE-7KG',    '7kg Butane',             'butane',    7,    true, 4300, 5000, 5,  80),
  ('HG-BUTANE-13KG',   '13kg Butane',            'butane',    13,   true, 6350, 5000, 5,  90),
  ('HG-GASLIGHT-5KG',  '5kg Gaslight',           'bbq_patio', 5,    true, 4550, 5000, 5, 100),
  ('HG-PATIO-6KG',     '6kg BBQ & Patio Gas',    'bbq_patio', 6,    true, 4300, 5000, 5, 110),
  ('HG-GASLIGHT-10KG', '10kg Gaslight',          'bbq_patio', 10,   true, 6300, 5000, 5, 120),
  ('HG-PATIO-11KG',    '11kg BBQ & Patio Gas',   'bbq_patio', 11,   true, 6350, 5000, 5, 130),
  ('HG-HOSE-2M',       '2M BBQ / Patio Hose Kit','accessory', null, false, 2899, 0, 20, 200),
  ('HG-REG-BUT-21',    'Butane Regulator 21mm Clip-On','accessory', null, false, 1899, 0, 20, 210),
  ('HG-REG-CAMPINGAZ', 'Campingaz Regulator',    'accessory', null, false, 1899, 0, 20, 220),
  ('HG-REG-COMM',      'Commercial Propane Regulator','accessory', null, false, 2899, 0, 20, 230),
  ('HG-REG-HP',        'High Pressure Propane Regulator','accessory', null, false, 2899, 0, 20, 240),
  ('HG-REG-PROP-27',   'Propane Regulator 27mm Clip-On','accessory', null, false, 1899, 0, 20, 250),
  ('HG-REG-37MBAR',    'Propane Regulator 37mbar','accessory', null, false, 1899, 0, 20, 260),
  ('HG-SPANNER',       'Heavy Duty Spanner',     'accessory', null, false, 1599, 0, 20, 270)
) as p(sku, name, category, size_kg, is_cyl, price, charge, vat, sort)
where not exists (select 1 from public.products x where x.org_id = org.id and x.sku = p.sku);

-- Link each product to its hertsgas.co.uk WooCommerce product (website orders + photo import match on this).
update public.products p set woo_product_id = w.woo_id
from public.organizations o, (values
  ('HG-SPANNER', 988561),
  ('HG-REG-37MBAR', 988560),
  ('HG-REG-PROP-27', 988559),
  ('HG-REG-HP', 988558),
  ('HG-REG-COMM', 988557),
  ('HG-REG-CAMPINGAZ', 988556),
  ('HG-REG-BUT-21', 988555),
  ('HG-HOSE-2M', 988554),
  ('HG-GASLIGHT-5KG', 988516),
  ('HG-PATIO-6KG', 988515),
  ('HG-GASLIGHT-10KG', 988514),
  ('HG-PATIO-11KG', 988507),
  ('HG-BUTANE-4.5KG', 988506),
  ('HG-BUTANE-7KG', 988505),
  ('HG-BUTANE-13KG', 988504),
  ('HG-FLT-18KG', 988503),
  ('HG-PROPANE-3.9KG', 988502),
  ('HG-PROPANE-6KG', 988501),
  ('HG-PROPANE-11KG', 988321),
  ('HG-PROPANE-19KG', 988320),
  ('HG-PROPANE-47KG', 988319)
) as w(sku, woo_id)
where o.slug = 'hertsgas' and p.org_id = o.id and p.sku = w.sku and p.woo_product_id is null;

-- Make yourself the owner (replace the email):
-- insert into public.memberships (user_id, org_id, role, full_name)
-- select u.id, o.id, 'owner', 'Office admin'
-- from auth.users u, public.organizations o
-- where u.email = 'you@example.com' and o.slug = 'hertsgas';
