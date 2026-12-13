-- LQ4a: the driver registers, in the driver app, the account where FastPay deposits what they earn
-- for deliveries of QR-paid orders. FastPay checks it once (holder, CI and its photos) before paying.
-- The photos are private: only the driver and the platform operators read them, through the API.
create table public.driver_payout_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  driver_id uuid not null references public.delivery_drivers (id) on delete cascade,
  content_type varchar(40) not null,
  byte_size integer not null check (byte_size > 0 and byte_size <= 5242880),
  sha256 char(64) not null,
  bytes bytea not null,
  created_at timestamptz not null default now()
);
create index driver_payout_documents_driver_idx on public.driver_payout_documents (driver_id);

create table public.driver_bank_accounts (
  driver_id uuid primary key references public.delivery_drivers (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  bank varchar(80) not null,
  account_type varchar(10) not null,
  account_number varchar(30) not null,
  holder_name varchar(120) not null,
  holder_document varchar(20) not null,
  document_issued_in varchar(20) not null,
  front_document_id uuid not null references public.driver_payout_documents (id),
  back_document_id uuid not null references public.driver_payout_documents (id),
  status varchar(10) not null default 'PENDING',
  correction_field varchar(20),
  correction_reason varchar(300),
  reviewed_by_platform_user_id uuid references public.platform_users (id) on delete set null,
  reviewed_at timestamptz,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint driver_bank_accounts_type_check check (account_type in ('SAVINGS', 'CHECKING')),
  constraint driver_bank_accounts_status_check check (status in ('PENDING', 'CONFIRMED', 'CORRECTION')),
  constraint driver_bank_accounts_number_check check (account_number ~ '^[0-9-]{5,30}$'),
  constraint driver_bank_accounts_document_check check (holder_document ~ '^[0-9A-Z-]{4,20}$'),
  constraint driver_bank_accounts_field_check
    check (correction_field is null or correction_field in ('DOCUMENT', 'FRONT_PHOTO', 'BACK_PHOTO', 'BANK_ACCOUNT', 'HOLDER'))
);
create index driver_bank_accounts_pending_idx on public.driver_bank_accounts (submitted_at) where status = 'PENDING';
create index driver_bank_accounts_tenant_idx on public.driver_bank_accounts (tenant_id);

alter table public.driver_payout_documents enable row level security;
alter table public.driver_bank_accounts enable row level security;
revoke all on public.driver_payout_documents, public.driver_bank_accounts from anon, authenticated;
