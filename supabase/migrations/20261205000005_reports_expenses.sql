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

