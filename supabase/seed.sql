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
