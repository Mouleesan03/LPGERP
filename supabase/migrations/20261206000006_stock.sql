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
