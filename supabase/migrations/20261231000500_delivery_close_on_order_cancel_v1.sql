-- When an order is cancelled, close the delivery that only carried that order, if the driver has
-- not picked it up yet. Before this, a cancelled order left its delivery open forever.
-- After pickup (PICKED_UP, EN_ROUTE, ARRIVED) the goods are with the driver: the delivery stays
-- open so Ops closes it by hand. A delivery that carries other live orders also stays open.
create or replace function public.delivery_close_on_order_cancel_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_delivery_id uuid;
begin
  if new.status <> 'CANCELLED' or old.status = 'CANCELLED' then
    return new;
  end if;

  for v_delivery_id in
    select d.id
    from public.deliveries d
    where d.tenant_id = new.tenant_id
      and d.status in ('CREATED', 'WAITING_ASSIGNMENT', 'ASSIGNED', 'ACCEPTED')
      and (
        d.order_id = new.id
        or exists (
          select 1 from public.delivery_order_memberships m
          where m.delivery_id = d.id and m.order_id = new.id and m.membership_status = 'ACTIVE'
        )
      )
      and not exists (
        select 1
        from public.delivery_order_memberships m
        join public.orders o on o.id = m.order_id
        where m.delivery_id = d.id
          and m.membership_status = 'ACTIVE'
          and o.id <> new.id
          and o.status <> 'CANCELLED'
      )
    for update of d
  loop
    update public.delivery_assignments
       set status = 'CANCELLED', updated_at = now()
     where delivery_id = v_delivery_id
       and status in ('ASSIGNED', 'ACCEPTED');

    update public.deliveries
       set status = 'CANCELLED', updated_at = now()
     where id = v_delivery_id;
  end loop;

  return new;
end;
$$;

revoke all on function public.delivery_close_on_order_cancel_v1() from public;

drop trigger if exists trg_delivery_close_on_order_cancel_v1 on public.orders;
create trigger trg_delivery_close_on_order_cancel_v1
after update of status on public.orders
for each row
when (new.status = 'CANCELLED' and old.status is distinct from 'CANCELLED')
execute function public.delivery_close_on_order_cancel_v1();
