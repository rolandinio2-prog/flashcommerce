-- A1 «Crear mi tienda» (design/signup/PLAN.md): sellers create their store themselves.
-- Plans are named bundles of products with a monthly price; the platform console edits them.
-- A signup waits for the email confirmation; only then are the business, branch and admin created.

create table public.platform_plans (
  code varchar(20) primary key,
  name varchar(60) not null,
  description varchar(160) not null,
  products text[] not null,
  monthly_price numeric(12, 2) not null,
  sort smallint not null default 0,
  updated_at timestamptz not null default now(),
  constraint platform_plans_code_check check (code in ('TIENDA', 'TIENDA_ENVIOS', 'COMPLETO')),
  constraint platform_plans_price_check check (monthly_price > 0),
  constraint platform_plans_products_check check (products <@ array['COMMERCE', 'DELIVERY', 'LIVE']::text[] and cardinality(products) > 0)
);

insert into public.platform_plans (code, name, description, products, monthly_price, sort) values
  ('TIENDA', 'Tienda', 'Para vender con tu catálogo y cobrar con QR.', array['COMMERCE'], 150, 1),
  ('TIENDA_ENVIOS', 'Tienda + Envíos', 'Para llevar los pedidos a la puerta.', array['COMMERCE', 'DELIVERY'], 250, 2),
  ('COMPLETO', 'Completo', 'Para vender en vivo y con subastas.', array['COMMERCE', 'DELIVERY', 'LIVE'], 350, 3);

-- One row: the free days before the first payment of a self-created store.
create table public.platform_signup_settings (
  id boolean primary key default true,
  trial_days smallint not null default 30,
  updated_at timestamptz not null default now(),
  constraint platform_signup_settings_single check (id),
  constraint platform_signup_settings_trial_check check (trial_days between 0 and 90)
);
insert into public.platform_signup_settings (id) values (true);

create table public.seller_signups (
  id uuid primary key default gen_random_uuid(),
  email varchar(160) not null,
  token_hash char(64) not null unique,
  expires_at timestamptz not null,
  plan_code varchar(20) not null references public.platform_plans(code),
  business_name varchar(150) not null,
  business_category varchar(30) not null,
  city varchar(60) not null,
  subdomain varchar(40) not null,
  first_name varchar(80) not null,
  last_name varchar(80) not null,
  password_hash text not null,
  status varchar(12) not null default 'PENDING',
  tenant_id uuid references public.tenants(id) on delete set null,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  constraint seller_signups_status_check check (status in ('PENDING', 'CONFIRMED')),
  constraint seller_signups_email_check check (email = lower(email))
);
create index seller_signups_email_idx on public.seller_signups (email, created_at desc);
create index seller_signups_subdomain_idx on public.seller_signups (subdomain) where status = 'PENDING';

alter table public.platform_plans enable row level security;
alter table public.platform_signup_settings enable row level security;
alter table public.seller_signups enable row level security;
