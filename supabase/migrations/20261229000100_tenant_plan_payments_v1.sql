-- A4 self-signup: «Mi plan». The store's plan lives on its subscription; a change made after the first
-- payment waits in next_plan_code until the next payment. The seller pays a month with a QR of FastPay.
alter table public.tenant_subscriptions
  add column if not exists plan_code varchar(20) references public.platform_plans (code),
  add column if not exists next_plan_code varchar(20) references public.platform_plans (code);

update public.tenant_subscriptions ts set plan_code = ss.plan_code
  from public.seller_signups ss
 where ss.tenant_id = ts.tenant_id and ss.status = 'CONFIRMED' and ts.plan_code is null;

create table public.tenant_plan_payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  plan_code varchar(20) not null references public.platform_plans (code),
  amount numeric(12, 2) not null check (amount > 0),
  currency char(3) not null default 'BOB',
  period_from date not null,
  period_to date not null,
  provider varchar(20) not null,
  provider_payment_id varchar(120),
  external_reference varchar(60) not null unique,
  qr_payload text,
  qr_content_type varchar(20),
  qr_mime_type varchar(20),
  status varchar(10) not null default 'CREATED' check (status in ('CREATED','PAID','EXPIRED','CANCELLED')),
  expires_at timestamptz not null,
  paid_at timestamptz,
  subscription_payment_id uuid references public.tenant_subscription_payments (id),
  created_by_staff_user_id uuid,
  created_at timestamptz not null default now()
);
create index tenant_plan_payments_tenant_idx on public.tenant_plan_payments (tenant_id, created_at desc);
-- At most one open QR per store.
create unique index tenant_plan_payments_open_idx on public.tenant_plan_payments (tenant_id) where status = 'CREATED';

alter table public.tenant_plan_payments enable row level security;
revoke all on public.tenant_plan_payments from anon, authenticated;
