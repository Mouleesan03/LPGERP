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
