-- V6: a store on the plan Tienda (no FastPay drivers) delivers with its own delivery (Yango, PedidosYa,
-- its own motos). Its delivery orders keep their delivery row (address, zone, fee, ETA) but the row is
-- marked carrier STORE: FastPay never dispatches it, and Ops records the company and marks it on the way
-- and delivered. A store with FastPay drivers (Tienda + Envíos) may still send one order with its own
-- delivery. Cash on delivery needs FastPay drivers (the driver collects it).

create or replace function public.tenant_platform_delivery_v1(p_tenant_id uuid)
returns boolean
language sql
stable
set search_path to ''
as $$
  select exists (
    select 1 from public.tenant_products tp
     where tp.tenant_id = p_tenant_id and tp.product = 'DELIVERY' and tp.status = 'ACTIVE'
  );
$$;

alter table public.deliveries
  add column if not exists carrier varchar(10) not null default 'FASTPAY',
  add column if not exists store_carrier_name varchar(40),
  add column if not exists store_driver varchar(80),
  add column if not exists store_tracking_url varchar(500),
  add column if not exists store_sent_at timestamptz;

alter table public.deliveries
  add constraint deliveries_carrier_check check (carrier in ('FASTPAY', 'STORE'));

-- A store without FastPay drivers: its new deliveries go with its own delivery.
create or replace function public.deliveries_default_carrier_v1()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if new.carrier = 'FASTPAY' and not public.tenant_platform_delivery_v1(new.tenant_id) then
    new.carrier := 'STORE';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_deliveries_default_carrier_v1 on public.deliveries;
create trigger trg_deliveries_default_carrier_v1
before insert on public.deliveries
for each row execute function public.deliveries_default_carrier_v1();

-- The dispatcher (READY trigger, waiting queue, bundle re-evaluation) never takes a store delivery.
create or replace function public.flashdelivery_bundle_dispatchable_v1(
    p_tenant_id uuid,
    p_branch_id uuid,
    p_delivery_id uuid
)
returns boolean
language plpgsql
stable
set search_path to ''
as $function$
declare
    v_open_member_count integer;
    v_blocking_member_count integer;
begin
    if exists (
        select 1 from public.deliveries d
         where d.tenant_id = p_tenant_id and d.branch_id = p_branch_id
           and d.id = p_delivery_id and d.carrier = 'STORE'
    ) then
        return false;
    end if;

    select count(*)::integer
    into v_open_member_count
    from public.delivery_order_memberships m
    where m.tenant_id = p_tenant_id
      and m.branch_id = p_branch_id
      and m.delivery_id = p_delivery_id
      and m.membership_status in ('PENDING', 'ACTIVE');

    if v_open_member_count = 0 then
        return false;
    end if;

    select count(*)::integer
    into v_blocking_member_count
    from public.delivery_order_memberships m
    inner join public.orders o
      on o.tenant_id = m.tenant_id
     and o.branch_id = m.branch_id
     and o.id = m.order_id
    where m.tenant_id = p_tenant_id
      and m.branch_id = p_branch_id
      and m.delivery_id = p_delivery_id
      and m.membership_status in ('PENDING', 'ACTIVE')
      and (
          m.membership_status = 'PENDING'
          or o.status <> 'READY'
          or not (
              o.payment_status in ('PAID', 'NOT_REQUIRED')
              or (
                  m.role = 'PRIMARY'
                  and o.payment_status = 'AWAITING_CONFIRMATION'
                  and exists (
                      select 1
                      from public.order_payments p
                      where p.tenant_id = o.tenant_id
                        and p.branch_id = o.branch_id
                        and p.order_id = o.id
                        and p.method = 'CASH'
                        and p.provider = 'DRIVER_COD'
                        and p.status = 'AWAITING_CONFIRMATION'
                  )
              )
          )
      );

    return v_blocking_member_count = 0;
end;
$function$;

-- Moving up to a plan with FastPay drivers is active as soon as the store pays the difference for the
-- days left of the month it already paid (an UPGRADE payment does not move paid_until).
alter table public.tenant_plan_payments
  add column if not exists kind varchar(10) not null default 'MONTH';
alter table public.tenant_plan_payments
  add constraint tenant_plan_payments_kind_check check (kind in ('MONTH', 'UPGRADE'));
alter table public.tenant_subscription_payments
  drop constraint tenant_subscription_payments_months_check;
alter table public.tenant_subscription_payments
  add constraint tenant_subscription_payments_months_check check (months between 0 and 24);
