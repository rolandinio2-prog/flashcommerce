-- LQ4b: FastPay pays drivers from the business balance. For each delivery of a QR-paid order the
-- driver earns per their pay rule (delivery_drivers.pay_mode / pay_value); the business ledger gets the
-- same amount as DRIVER_PAY (negative). At the daily cut, COD cash the driver did not hand in is taken
-- from their earnings (whole collections, oldest first) and credited to the business as DRIVER_CASH;
-- the collection is recorded as remitted, so «Efectivo de conductores» no longer asks for it. While
-- cash the earnings cannot cover remains, the driver's deposit is held and the debt carries over.

create table public.driver_ledger_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  driver_id uuid not null references public.delivery_drivers (id) on delete cascade,
  kind varchar(8) not null,
  amount numeric(12, 2) not null,
  entry_date date not null,
  delivery_id uuid references public.deliveries (id) on delete set null,
  cash_collection_id uuid references public.delivery_cash_collections (id) on delete set null,
  payout_item_id uuid references public.payout_items (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint driver_ledger_entries_kind_check check (kind in ('EARNING', 'CASH')),
  constraint driver_ledger_entries_sign_check check ((kind = 'EARNING' and amount > 0) or (kind = 'CASH' and amount < 0))
);
create unique index uq_driver_ledger_delivery on public.driver_ledger_entries (delivery_id) where kind = 'EARNING';
create unique index uq_driver_ledger_cash on public.driver_ledger_entries (cash_collection_id) where kind = 'CASH';
create index idx_driver_ledger_open on public.driver_ledger_entries (driver_id, entry_date) where payout_item_id is null;
create index idx_driver_ledger_tenant_date on public.driver_ledger_entries (tenant_id, entry_date desc);

-- The business side of each driver entry.
alter table public.tenant_ledger_entries drop constraint tenant_ledger_entries_kind_check;
alter table public.tenant_ledger_entries add constraint tenant_ledger_entries_kind_check
  check (kind in ('SALE', 'COMMISSION', 'ADJUSTMENT', 'DRIVER_PAY', 'DRIVER_CASH'));
alter table public.tenant_ledger_entries add column driver_entry_id uuid
  references public.driver_ledger_entries (id) on delete cascade;
create unique index uq_tenant_ledger_driver_entry on public.tenant_ledger_entries (driver_entry_id) where driver_entry_id is not null;

-- A cut deposits to businesses and, now, to drivers (sales = earnings, commission = cash taken).
alter table public.payout_items add column driver_id uuid references public.delivery_drivers (id) on delete cascade;
alter table public.payout_items drop constraint payout_items_batch_id_tenant_id_key;
create unique index uq_payout_items_business on public.payout_items (batch_id, tenant_id) where driver_id is null;
create unique index uq_payout_items_driver on public.payout_items (batch_id, driver_id) where driver_id is not null;

-- What a driver earns for one delivery under a pay rule (per-delivery rules only).
create or replace function public.driver_delivery_pay(p_mode varchar, p_value numeric, p_fee numeric)
returns numeric language sql immutable as $$
  select case p_mode
    when 'FIXED_PER_DELIVERY' then round(p_value, 2)
    when 'PERCENT_OF_FEE' then round(coalesce(p_fee, 0) * p_value / 100, 2)
    else 0 end
$$;

-- Deliveries of QR-paid orders not yet in the driver ledger (nor paid by hand in Courier), up to a day.
create or replace view public.driver_earnings_pending as
  select a.tenant_id, a.driver_id, d.id as delivery_id, o.order_number,
         (a.completed_at at time zone coalesce(b.timezone, 'America/La_Paz'))::date as entry_date,
         a.completed_at,
         public.driver_delivery_pay(dr.pay_mode, dr.pay_value, d.quoted_delivery_fee) as amount
    from public.delivery_assignments a
    join public.deliveries d on d.tenant_id = a.tenant_id and d.id = a.delivery_id
    join public.orders o on o.tenant_id = d.tenant_id and o.id = d.order_id
    join public.branches b on b.id = a.branch_id
    join public.delivery_drivers dr on dr.id = a.driver_id
   where a.status = 'COMPLETED' and d.status = 'DELIVERED'
     and dr.pay_mode in ('FIXED_PER_DELIVERY', 'PERCENT_OF_FEE')
     and exists (select 1 from public.order_payments p
                  where p.order_id = o.id and p.method = 'QR' and p.status = 'PAID')
     and not exists (select 1 from public.driver_ledger_entries e where e.delivery_id = d.id and e.kind = 'EARNING')
     and not exists (select 1 from public.courier_driver_payout_items i where i.delivery_id = d.id);

-- COD cash a driver collected and has not handed in (nor had taken from a deposit).
create or replace view public.driver_cash_unremitted as
  select c.id, c.tenant_id, c.branch_id, c.driver_id, c.amount, c.currency, c.collected_at, o.order_number,
         (c.collected_at at time zone coalesce(b.timezone, 'America/La_Paz'))::date as collected_date
    from public.delivery_cash_collections c
    join public.order_payments p on p.id = c.payment_id
    join public.orders o on o.id = c.order_id
    join public.branches b on b.id = c.branch_id
   where p.method = 'CASH' and p.provider = 'DRIVER_COD' and p.status = 'PAID' and c.currency = 'BOB'
     and not exists (select 1 from public.delivery_cash_settlement_items si
                      where si.tenant_id = c.tenant_id and si.branch_id = c.branch_id and si.collection_id = c.id);

alter table public.driver_ledger_entries enable row level security;
revoke all on public.driver_ledger_entries from anon, authenticated;
revoke all on public.driver_earnings_pending, public.driver_cash_unremitted from anon, authenticated;
