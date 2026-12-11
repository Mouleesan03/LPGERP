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
