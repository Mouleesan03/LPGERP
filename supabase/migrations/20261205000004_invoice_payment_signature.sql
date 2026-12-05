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
