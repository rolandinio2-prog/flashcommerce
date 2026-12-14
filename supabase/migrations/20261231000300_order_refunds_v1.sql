-- LQ5: returns of QR-paid orders. Only the business registers one (Ops), up to 7 days after the
-- order was delivered or completed; one per order. FastPay transfers the amount to the customer's
-- bank in the daily cut and takes it from the business balance (REFUND, negative), giving back the
-- proportional part of its commission (REFUND_FEE, positive). The delivery fee is never returned and
-- the driver's earning is not touched.

create table public.order_refunds (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  amount numeric(12, 2) not null,
  commission_returned numeric(12, 2) not null default 0,
  reason varchar(120) not null,
  items jsonb not null,
  bank varchar(80) not null,
  account_type varchar(10) not null,
  account_number varchar(30) not null,
  holder_name varchar(120) not null,
  holder_document varchar(20) not null,
  refund_date date not null,
  payout_item_id uuid references public.payout_items (id) on delete set null,
  created_by_staff_user_id uuid,
  created_by_name varchar(120),
  created_at timestamptz not null default now(),
  constraint order_refunds_one_per_order unique (order_id),
  constraint order_refunds_amount_check check (amount > 0 and commission_returned >= 0 and commission_returned <= amount),
  constraint order_refunds_type_check check (account_type in ('SAVINGS', 'CHECKING')),
  constraint order_refunds_number_check check (account_number ~ '^[0-9-]{5,30}$'),
  constraint order_refunds_document_check check (holder_document ~ '^[0-9A-Za-z -]{4,20}$')
);
create index idx_order_refunds_open on public.order_refunds (refund_date) where payout_item_id is null;
create index idx_order_refunds_tenant on public.order_refunds (tenant_id, created_at desc);

-- The business side of a return.
alter table public.tenant_ledger_entries drop constraint tenant_ledger_entries_kind_check;
alter table public.tenant_ledger_entries add constraint tenant_ledger_entries_kind_check
  check (kind in ('SALE', 'COMMISSION', 'ADJUSTMENT', 'DRIVER_PAY', 'DRIVER_CASH', 'REFUND', 'REFUND_FEE'));
alter table public.tenant_ledger_entries add column refund_id uuid
  references public.order_refunds (id) on delete cascade;
create unique index uq_tenant_ledger_refund on public.tenant_ledger_entries (refund_id, kind) where refund_id is not null;

-- A cut also transfers returns to customers: one item per return (tenant_id = the business).
alter table public.payout_items add column refund_id uuid references public.order_refunds (id) on delete cascade;
drop index public.uq_payout_items_business;
create unique index uq_payout_items_business on public.payout_items (batch_id, tenant_id) where driver_id is null and refund_id is null;
create unique index uq_payout_items_refund on public.payout_items (refund_id) where refund_id is not null;

alter table public.order_refunds enable row level security;
revoke all on public.order_refunds from anon, authenticated;
