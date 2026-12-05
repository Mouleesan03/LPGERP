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
