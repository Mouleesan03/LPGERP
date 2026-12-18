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
