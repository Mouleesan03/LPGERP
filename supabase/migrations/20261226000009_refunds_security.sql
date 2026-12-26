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
