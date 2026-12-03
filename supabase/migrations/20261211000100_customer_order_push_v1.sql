-- Etapa 4: push notifications to the customer about their order. Customers have no account, so a phone
-- subscribes per order (when the order is placed or its tracking is opened in the FastPay app). Order
-- and delivery status changes queue a notice in push_outbox for the subscribed phones; the API sends it.

-- A customer phone is not tied to one business: tenant_id stays empty for CUSTOMER devices.
alter table public.push_devices alter column tenant_id drop not null;
alter table public.push_devices drop constraint push_devices_audience_check;
alter table public.push_devices add constraint push_devices_audience_check check (audience in ('DRIVER', 'CUSTOMER'));
alter table public.push_devices add constraint push_devices_tenant_check check (audience <> 'DRIVER' or tenant_id is not null);

create table public.push_order_subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  device_id uuid not null references public.push_devices (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint uq_push_order_subscription unique (order_id, device_id)
);
create index idx_push_order_subscriptions_device on public.push_order_subscriptions (device_id);

alter table public.push_order_subscriptions enable row level security;
revoke all on public.push_order_subscriptions from anon, authenticated;

-- The outbox carries order notices too: no driver or delivery, an order and the status reached.
alter table public.push_outbox alter column driver_id drop not null;
alter table public.push_outbox alter column delivery_id drop not null;
alter table public.push_outbox add column order_id uuid references public.orders (id) on delete cascade;
alter table public.push_outbox add column order_status varchar(30);
alter table public.push_outbox drop constraint push_outbox_kind_check;
alter table public.push_outbox add constraint push_outbox_kind_check check (
  (kind = 'DELIVERY_ASSIGNED' and driver_id is not null and delivery_id is not null)
  or (kind = 'ORDER_STATUS' and order_id is not null and order_status is not null)
);

create or replace function public.flash_push_queue_order_status_v1(p_order_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.push_outbox (tenant_id, branch_id, order_id, order_status, kind)
  select o.tenant_id, o.branch_id, o.id, p_status, 'ORDER_STATUS'
    from public.orders o
   where o.id = p_order_id
     and exists (
       select 1 from public.push_order_subscriptions s
         join public.push_devices d on d.id = s.device_id and d.status = 'ACTIVE'
        where s.order_id = o.id
     );
end;
$$;

-- Order milestones the customer cares about.
create or replace function public.flash_push_on_order_status_v1()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status in ('CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED') then
    perform public.flash_push_queue_order_status_v1(new.id, new.status);
  end if;
  return new;
end;
$$;

create trigger trg_flash_push_on_order_status_v1
after update of status on public.orders
for each row
when (new.status is distinct from old.status)
execute function public.flash_push_on_order_status_v1();

-- Delivery milestones: on the way and arrived (the order itself stays READY meanwhile).
create or replace function public.flash_push_on_delivery_status_v1()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status in ('EN_ROUTE', 'ARRIVED') and new.order_id is not null then
    perform public.flash_push_queue_order_status_v1(new.order_id, 'DELIVERY_' || new.status);
  end if;
  return new;
end;
$$;

create trigger trg_flash_push_on_delivery_status_v1
after update of status on public.deliveries
for each row
when (new.status is distinct from old.status)
execute function public.flash_push_on_delivery_status_v1();

revoke all on function public.flash_push_queue_order_status_v1(uuid, text) from public, anon, authenticated;
revoke all on function public.flash_push_on_order_status_v1() from public, anon, authenticated;
revoke all on function public.flash_push_on_delivery_status_v1() from public, anon, authenticated;
