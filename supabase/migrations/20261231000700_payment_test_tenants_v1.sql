-- The QR payment simulator (PAYMENT_DEV_TOOLS_ENABLED, bank sandbox) marked payments PAID with no money
-- behind them, and any store admin could use it; each simulated payment entered the settlement ledger
-- as a SALE and would be paid out to the store. Now:
--   * tenants.payment_test marks the stores allowed to simulate payments (set by FastPay, never by a store);
--   * the API refuses the simulator for other stores (unless the environment allows every store: staging);
--   * payments of a test store never enter the settlement ledger.
alter table public.tenants add column if not exists payment_test boolean not null default false;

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
  -- A test store's payments are simulated (bank sandbox): no money arrived, nothing to pay out.
  if exists (select 1 from public.tenants t where t.id = new.tenant_id and t.payment_test) then return new; end if;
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
     and not exists (select 1 from public.courier_driver_payout_items i where i.delivery_id = d.id)
     -- A test store's QR payments are simulated: its deliveries earn nothing to pay out.
     and not exists (select 1 from public.tenants t where t.id = a.tenant_id and t.payment_test);

revoke all on public.driver_earnings_pending from anon, authenticated;
