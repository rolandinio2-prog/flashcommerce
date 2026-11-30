-- R4e: commission billing. Each product has a commission rate on online sales (COMMERCE 6%, LIVE 7.5%),
-- which a business can have overridden. A sale counts as LIVE when the order carries the live session it
-- came from (auction orders, or a purchase started from the live page). Once a month closes, a statement
-- per billed business freezes the sales and the commission; it is due 10 days later and, unpaid past the
-- grace period, suspends the business like an unpaid subscription.

alter table public.platform_product_prices
  add column commission_rate numeric(5, 2) not null default 0,
  add constraint platform_product_prices_commission_check check (commission_rate between 0 and 50);
update public.platform_product_prices set commission_rate = 6 where product = 'COMMERCE';
update public.platform_product_prices set commission_rate = 7.5 where product = 'LIVE';

alter table public.tenant_subscriptions
  add column commerce_commission_override numeric(5, 2),
  add column live_commission_override numeric(5, 2),
  add constraint tenant_subscriptions_commerce_commission_check
    check (commerce_commission_override is null or commerce_commission_override between 0 and 50),
  add constraint tenant_subscriptions_live_commission_check
    check (live_commission_override is null or live_commission_override between 0 and 50);

alter table public.orders add column live_session_id uuid references public.live_sessions (id) on delete set null;
update public.orders o set live_session_id = a.session_id
  from public.live_auctions a where a.order_id = o.id and o.live_session_id is null;
create index idx_orders_tenant_paid_created on public.orders (tenant_id, created_at) where payment_status = 'PAID';

create table public.tenant_commission_statements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  period date not null,
  order_count integer not null,
  store_sales numeric(12, 2) not null,
  live_sales numeric(12, 2) not null,
  store_rate numeric(5, 2) not null,
  live_rate numeric(5, 2) not null,
  store_commission numeric(12, 2) not null,
  live_commission numeric(12, 2) not null,
  total_commission numeric(12, 2) not null,
  currency char(3) not null default 'BOB',
  status varchar(10) not null,
  due_date date not null,
  paid_at timestamptz,
  method varchar(20),
  reference varchar(120),
  resolved_by_platform_user_id uuid references public.platform_users (id) on delete set null,
  waive_reason varchar(300),
  created_at timestamptz not null default now(),
  unique (tenant_id, period),
  constraint tenant_commission_statements_period_check check (extract(day from period) = 1),
  constraint tenant_commission_statements_status_check check (status in ('DUE', 'PAID', 'WAIVED')),
  constraint tenant_commission_statements_method_check
    check (method is null or method in ('CASH', 'TRANSFER', 'QR', 'OTHER'))
);
create index idx_tenant_commission_statements_due on public.tenant_commission_statements (due_date) where status = 'DUE';

alter table public.tenant_commission_statements enable row level security;
revoke all on public.tenant_commission_statements from anon, authenticated;
