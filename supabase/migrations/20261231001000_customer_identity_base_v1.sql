-- Buyer account, stage 2 (design/auth/PLAN.md): one FastPay customer for every store, with its ways to
-- sign in and its sessions. Nothing signs in with it yet: the phone code (stage 3) and Google/Apple
-- (stage 4) create the rows. customer_accounts stays per store and gets an optional link.

create table public.fastpay_customers (
  id uuid primary key default gen_random_uuid(),
  status varchar(16) not null default 'ACTIVE',
  first_name varchar(60),
  last_name varchar(60),
  -- Same local form as customer_accounts.phone_normalized: 8 digits, starts with 6 or 7.
  phone_normalized varchar(15),
  phone_verified_at timestamptz,
  email varchar(254),
  terms_version varchar(20),
  terms_accepted_at timestamptz,
  marketing_accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint fastpay_customers_status_check check (status in ('ACTIVE', 'DELETED')),
  constraint fastpay_customers_phone_check check (phone_normalized is null or phone_normalized ~ '^[67][0-9]{7}$'),
  -- An active customer always has a name, a phone proven to be theirs and the terms they accepted.
  constraint fastpay_customers_active_check check (
    status <> 'ACTIVE' or (
      btrim(coalesce(first_name, '')) <> '' and btrim(coalesce(last_name, '')) <> ''
      and phone_normalized is not null and phone_verified_at is not null
      and terms_version is not null and terms_accepted_at is not null
      and deleted_at is null
    )
  ),
  -- A deleted customer keeps no personal data.
  constraint fastpay_customers_deleted_check check (
    status <> 'DELETED' or (
      deleted_at is not null and first_name is null and last_name is null
      and phone_normalized is null and email is null
    )
  )
);

-- A verified phone belongs to one customer. The email is not unique: it never identifies anyone.
create unique index uq_fastpay_customers_phone
  on public.fastpay_customers (phone_normalized) where phone_normalized is not null;

create trigger trg_fastpay_customers_updated_at
before update on public.fastpay_customers
for each row execute function public.set_updated_at();

create table public.fastpay_customer_identities (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.fastpay_customers(id) on delete cascade,
  provider varchar(10) not null,
  subject varchar(255) not null,
  email varchar(254),
  created_at timestamptz not null default now(),
  constraint fastpay_customer_identities_provider_check check (provider in ('GOOGLE', 'APPLE')),
  constraint fastpay_customer_identities_subject_check check (btrim(subject) <> ''),
  constraint uq_fastpay_customer_identities_subject unique (provider, subject),
  constraint uq_fastpay_customer_identities_customer unique (customer_id, provider)
);

create table public.fastpay_customer_sessions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.fastpay_customers(id) on delete cascade,
  token_hash char(64) not null,
  device_label varchar(60) not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  constraint uq_fastpay_customer_sessions_token unique (token_hash),
  constraint fastpay_customer_sessions_expiry_check check (expires_at > created_at)
);

create index idx_fastpay_customer_sessions_open
  on public.fastpay_customer_sessions (customer_id, last_seen_at desc) where revoked_at is null;

alter table public.customer_accounts
  add column fastpay_customer_id uuid references public.fastpay_customers(id) on delete set null;

create unique index uq_customer_accounts_fastpay_customer
  on public.customer_accounts (tenant_id, fastpay_customer_id) where fastpay_customer_id is not null;
create index idx_customer_accounts_fastpay_customer
  on public.customer_accounts (fastpay_customer_id) where fastpay_customer_id is not null;

-- Only the API reads these tables.
alter table public.fastpay_customers enable row level security;
alter table public.fastpay_customer_identities enable row level security;
alter table public.fastpay_customer_sessions enable row level security;
revoke all on public.fastpay_customers from anon, authenticated;
revoke all on public.fastpay_customer_identities from anon, authenticated;
revoke all on public.fastpay_customer_sessions from anon, authenticated;
