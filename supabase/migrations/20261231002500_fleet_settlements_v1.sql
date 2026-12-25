-- FastPay Envíos E5 (design/envios/PLAN.md «E5, cobros a través de FastPay»).
-- 1) Each delivery a fleet carried for a store: the zone tariff leaves the store's balance and enters the
--    fleet's (FLEET_FEE); cash the fleet's driver collected for the store enters the store's balance and
--    leaves the fleet's (FLEET_CASH). Recorded at the daily cut, idempotent per store delivery.
-- 2) The fleet pays its drivers by its LQ4 rule for these deliveries, whatever the store's payment method.
-- 3) The store order's cash-on-delivery payment is settled when the fleet's copy is delivered with its
--    cash collected.

alter table public.tenant_ledger_entries drop constraint tenant_ledger_entries_kind_check;
alter table public.tenant_ledger_entries add constraint tenant_ledger_entries_kind_check
  check (kind in ('SALE', 'COMMISSION', 'ADJUSTMENT', 'DRIVER_PAY', 'DRIVER_CASH', 'REFUND', 'REFUND_FEE',
                  'FLEET_FEE', 'FLEET_CASH'));
alter table public.tenant_ledger_entries add column fleet_delivery_id uuid
  references public.deliveries (id) on delete set null;
create unique index uq_tenant_ledger_fleet on public.tenant_ledger_entries (tenant_id, fleet_delivery_id, kind)
  where fleet_delivery_id is not null;

-- Store deliveries carried by a fleet and delivered, not yet in the ledger. fleet_delivery_id is the
-- store's delivery; fee is the fleet copy's quoted fee; cash is the COD the fleet's driver collected.
create or replace view public.fleet_settlement_pending as
  select sd.id as store_delivery_id, sd.tenant_id as store_tenant_id, cd.tenant_id as fleet_tenant_id,
         so.order_number, coalesce(z.name, '') as zone_name,
         (a.completed_at at time zone coalesce(b.timezone, 'America/La_Paz'))::date as entry_date,
         a.completed_at,
         coalesce(cd.quoted_delivery_fee, 0) as fee,
         coalesce((select sum(p.amount) from public.order_payments p
                    where p.order_id = cd.order_id and p.method = 'CASH' and p.provider = 'DRIVER_COD'
                      and p.status = 'PAID'), 0) as cash
    from public.deliveries sd
    join public.deliveries cd on cd.id = sd.fleet_delivery_id and cd.source_delivery_id = sd.id
    join public.orders so on so.id = sd.order_id
    join public.branches b on b.id = cd.branch_id
    join lateral (select x.completed_at from public.delivery_assignments x
                   where x.tenant_id = cd.tenant_id and x.delivery_id = cd.id and x.status = 'COMPLETED'
                   order by x.completed_at desc limit 1) a on true
    left join public.delivery_zones z on z.id = cd.zone_id
   where sd.carrier = 'FLEET' and sd.status = 'DELIVERED' and cd.status = 'DELIVERED'
     and not exists (select 1 from public.tenant_ledger_entries e
                      where e.tenant_id = sd.tenant_id and e.fleet_delivery_id = sd.id and e.kind = 'FLEET_FEE');

-- Fleet copies count for driver pay even though the fleet's order has no QR payment.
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
     and (d.source_delivery_id is not null
          or exists (select 1 from public.order_payments p
                      where p.order_id = o.id and p.method = 'QR' and p.status = 'PAID'))
     and not exists (select 1 from public.driver_ledger_entries e where e.delivery_id = d.id and e.kind = 'EARNING')
     and not exists (select 1 from public.courier_driver_payout_items i where i.delivery_id = d.id);

revoke all on public.fleet_settlement_pending, public.driver_earnings_pending from anon, authenticated;

-- Mirror: as before, plus the store's cash-on-delivery payment is paid when the copy's cash was collected.
create or replace function public.delivery_fleet_mirror_v1()
returns trigger language plpgsql security definer set search_path = public as $$
declare src public.deliveries%rowtype;
begin
  if new.source_delivery_id is null or new.status is not distinct from old.status then return null; end if;
  select * into src from public.deliveries where id = new.source_delivery_id for update;
  if not found or src.status in ('DELIVERED', 'CANCELLED', 'FAILED') or src.fleet_delivery_id is distinct from new.id then
    return null;
  end if;
  if new.status in ('ASSIGNED', 'ACCEPTED', 'PICKED_UP', 'EN_ROUTE', 'ARRIVED', 'DELIVERED') then
    update public.deliveries set status = new.status, updated_at = now() where id = src.id;
    if new.status = 'DELIVERED' then
      if exists (select 1 from public.order_payments p
                  where p.order_id = new.order_id and p.method = 'CASH' and p.provider = 'DRIVER_COD' and p.status = 'PAID') then
        update public.order_payments
           set status = 'PAID', paid_at = coalesce(paid_at, now()), updated_at = now()
         where tenant_id = src.tenant_id and order_id = src.order_id
           and method = 'CASH' and provider = 'DRIVER_COD' and status = 'AWAITING_CONFIRMATION';
        update public.orders set payment_status = 'PAID', updated_at = now()
         where tenant_id = src.tenant_id and id = src.order_id and payment_status = 'AWAITING_CONFIRMATION';
      end if;
      update public.orders set status = 'COMPLETED', updated_at = now()
       where tenant_id = src.tenant_id and id = src.order_id and status = 'READY';
    end if;
  elsif new.status in ('CANCELLED', 'FAILED') then
    update public.deliveries
       set status = 'WAITING_ASSIGNMENT',
           carrier = case when public.tenant_platform_delivery_v1(src.tenant_id) then 'FASTPAY' else 'STORE' end,
           fleet_delivery_id = null,
           fleet_handoff_error = 'FLEET_' || new.status, updated_at = now()
     where id = src.id;
  end if;
  return null;
end $$;
