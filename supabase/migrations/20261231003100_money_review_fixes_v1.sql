-- 1) 20261231002500 recreated driver_earnings_pending without the rule of 20261231000700: a test store's QR
--    payments are simulated, so its deliveries earn nothing to pay out. Both views get the rule back, also
--    for deliveries a fleet carries (either side being a test store means no money arrived).
-- 2) Plan payments: a QR closed here may still be paid at the bank. The API keeps asking until the bank says
--    the QR can no longer be paid (provider_closed_at).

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
                      where e.tenant_id = sd.tenant_id and e.fleet_delivery_id = sd.id and e.kind = 'FLEET_FEE')
     and not exists (select 1 from public.tenants t
                      where t.id in (sd.tenant_id, cd.tenant_id) and t.payment_test);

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
     and not exists (select 1 from public.courier_driver_payout_items i where i.delivery_id = d.id)
     and not exists (select 1 from public.tenants t where t.id = a.tenant_id and t.payment_test)
     and not exists (select 1 from public.deliveries s join public.tenants t on t.id = s.tenant_id
                      where s.id = d.source_delivery_id and t.payment_test);

revoke all on public.fleet_settlement_pending, public.driver_earnings_pending from anon, authenticated;

alter table public.tenant_plan_payments
  add column provider_checked_at timestamptz,
  add column provider_closed_at timestamptz;

-- Payments closed before this change are not reopened on their own: FastPay may already have recorded
-- them by hand in the console, and a second record would give the store another month.
update public.tenant_plan_payments set provider_closed_at = now() where status in ('EXPIRED', 'CANCELLED');

create index tenant_plan_payments_unsettled_idx on public.tenant_plan_payments (provider_checked_at nulls first)
  where status <> 'PAID' and provider_closed_at is null and provider_payment_id is not null;
