-- LQ1 + LQ2 (option B): customers pay by QR into FastPay's BCP account; FastPay keeps a ledger per
-- business ("saldo por depositar", not a wallet) and deposits the net to the business's own bank the
-- next morning, after two platform users approve the daily cut.

-- Every QR payment confirmed as PAID becomes two ledger entries: the sale (+amount paid) and
-- FastPay's commission (− rate × products net of discounts, same base as R4e). Cash never enters.
create table public.tenant_ledger_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  order_id uuid references public.orders (id) on delete set null,
  order_payment_id uuid references public.order_payments (id) on delete set null,
  kind varchar(12) not null,
  amount numeric(12, 2) not null,
  sale_date date not null,
  payout_item_id uuid,
  created_at timestamptz not null default now(),
  constraint tenant_ledger_entries_kind_check check (kind in ('SALE', 'COMMISSION', 'ADJUSTMENT')),
  constraint uq_tenant_ledger_payment_kind unique (order_payment_id, kind)
);
create index idx_tenant_ledger_open on public.tenant_ledger_entries (tenant_id, sale_date) where payout_item_id is null;
create index idx_tenant_ledger_order on public.tenant_ledger_entries (order_id);
create index idx_tenant_ledger_tenant_date on public.tenant_ledger_entries (tenant_id, sale_date desc);

-- The account where a business receives its deposits; FastPay confirms it before paying.
create table public.tenant_bank_accounts (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  bank varchar(80) not null,
  account_type varchar(10) not null,
  account_number varchar(30) not null,
  holder_name varchar(120) not null,
  holder_document varchar(20) not null,
  status varchar(10) not null default 'PENDING',
  reject_reason varchar(300),
  reviewed_by_platform_user_id uuid references public.platform_users (id) on delete set null,
  reviewed_at timestamptz,
  updated_by_staff_user_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenant_bank_accounts_type_check check (account_type in ('SAVINGS', 'CHECKING')),
  constraint tenant_bank_accounts_status_check check (status in ('PENDING', 'CONFIRMED', 'REJECTED')),
  constraint tenant_bank_accounts_number_check check (account_number ~ '^[0-9-]{5,30}$'),
  constraint tenant_bank_accounts_document_check check (holder_document ~ '^[0-9A-Za-z-]{4,20}$')
);

-- A daily cut: every open ledger entry up to cut_date of businesses with a confirmed account.
-- Two different platform users approve it; only then the bank file is downloaded and it is marked paid.
create table public.payout_batches (
  id uuid primary key default gen_random_uuid(),
  cut_date date not null unique,
  status varchar(12) not null default 'APPROVING',
  first_approved_by uuid not null references public.platform_users (id),
  first_approved_at timestamptz not null default now(),
  second_approved_by uuid references public.platform_users (id),
  second_approved_at timestamptz,
  downloaded_at timestamptz,
  downloaded_by uuid references public.platform_users (id),
  paid_at timestamptz,
  paid_by uuid references public.platform_users (id),
  created_at timestamptz not null default now(),
  constraint payout_batches_status_check check (status in ('APPROVING', 'APPROVED', 'PAID')),
  constraint payout_batches_two_people_check check (second_approved_by is null or second_approved_by <> first_approved_by)
);

create table public.payout_items (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.payout_batches (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  sales numeric(12, 2) not null,
  commission numeric(12, 2) not null,
  amount numeric(12, 2) not null,
  bank varchar(80) not null,
  account_type varchar(10) not null,
  account_number varchar(30) not null,
  holder_name varchar(120) not null,
  holder_document varchar(20) not null,
  unique (batch_id, tenant_id),
  constraint payout_items_amount_check check (amount > 0)
);
alter table public.tenant_ledger_entries
  add constraint tenant_ledger_entries_payout_item_fk foreign key (payout_item_id) references public.payout_items (id) on delete set null;

-- Effective commission rate of a business for a channel (its override, else the product price).
create or replace function public.settlement_commission_rate(p_tenant uuid, p_live boolean)
returns numeric language sql stable as $$
  select coalesce(
    case when p_live then s.live_commission_override else s.commerce_commission_override end,
    (select commission_rate from public.platform_product_prices where product = case when p_live then 'LIVE' else 'COMMERCE' end),
    0)
  from (select 1) x left join public.tenant_subscriptions s on s.tenant_id = p_tenant
$$;

create or replace function public.settlement_record_qr_payment()
returns trigger language plpgsql as $$
declare
  o record;
  rate numeric;
  fee numeric;
  day date;
begin
  if new.status <> 'PAID' or new.method <> 'QR' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'PAID' then return new; end if;
  select id, subtotal, discount_total, live_session_id into o from public.orders where id = new.order_id;
  if not found then return new; end if;
  day := (coalesce(new.paid_at, now()) at time zone 'America/La_Paz')::date;
  rate := public.settlement_commission_rate(new.tenant_id, o.live_session_id is not null);
  fee := least(new.amount, round(greatest(o.subtotal - o.discount_total, 0) * rate / 100, 2));
  insert into public.tenant_ledger_entries (tenant_id, order_id, order_payment_id, kind, amount, sale_date)
    values (new.tenant_id, o.id, new.id, 'SALE', new.amount, day)
    on conflict (order_payment_id, kind) do nothing;
  if fee > 0 then
    insert into public.tenant_ledger_entries (tenant_id, order_id, order_payment_id, kind, amount, sale_date)
      values (new.tenant_id, o.id, new.id, 'COMMISSION', -fee, day)
      on conflict (order_payment_id, kind) do nothing;
  end if;
  return new;
end $$;

create trigger trg_order_payments_settlement
  after insert or update of status on public.order_payments
  for each row execute function public.settlement_record_qr_payment();

alter table public.tenant_ledger_entries enable row level security;
alter table public.tenant_bank_accounts enable row level security;
alter table public.payout_batches enable row level security;
alter table public.payout_items enable row level security;
revoke all on public.tenant_ledger_entries, public.tenant_bank_accounts, public.payout_batches, public.payout_items from anon, authenticated;
