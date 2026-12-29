-- Order review fixes (2026-12-29).
--
-- 1. A live auction holds one unit of its garment while it runs; the winner's order takes it over.
-- 2. Two orders in one delivery: delivering it completes both, and cancelling one never leaves the other stuck.
-- 3. Management may unlock a delivery code that the driver got wrong five times, up to three times.

-- 1. True while the auction itself holds the unit (from the start until it closes or is cancelled).
alter table public.live_auctions add column stock_held boolean not null default false;

-- 2a. Every order that travelled in the delivery is completed with it. The delivery's own order is completed
-- by whoever closes the delivery (driver code, fleet mirror).
create or replace function public.delivery_complete_members_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.orders o
     set status = 'COMPLETED', updated_at = now()
    from public.delivery_order_memberships m
   where m.tenant_id = new.tenant_id
     and m.branch_id = new.branch_id
     and m.delivery_id = new.id
     and m.membership_status = 'ACTIVE'
     and m.order_id <> new.order_id
     and o.tenant_id = m.tenant_id
     and o.branch_id = m.branch_id
     and o.id = m.order_id
     and o.status = 'READY';
  return null;
end;
$$;
revoke all on function public.delivery_complete_members_v1() from public, anon, authenticated;

create trigger trg_delivery_complete_members_v1
after update of status on public.deliveries
for each row
when (new.status = 'DELIVERED' and old.status is distinct from 'DELIVERED')
execute function public.delivery_complete_members_v1();

-- 2b. Before pickup, a cancelled order leaves its delivery. If it was the only one, the delivery closes as
-- before. If another order travels with it, that one stays; when the cancelled order was the delivery's own
-- order, the oldest of the others takes its place.
create or replace function public.delivery_close_on_order_cancel_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  d record;
  v_next uuid;
begin
  if new.status <> 'CANCELLED' or old.status = 'CANCELLED' then
    return new;
  end if;

  for d in
    select x.id, x.order_id
    from public.deliveries x
    where x.tenant_id = new.tenant_id
      and x.status in ('CREATED', 'WAITING_ASSIGNMENT', 'ASSIGNED', 'ACCEPTED')
      and (
        x.order_id = new.id
        or exists (
          select 1 from public.delivery_order_memberships m
          where m.delivery_id = x.id and m.order_id = new.id and m.membership_status in ('PENDING', 'ACTIVE')
        )
      )
    for update of x
  loop
    v_next := null;
    select m.order_id
      into v_next
      from public.delivery_order_memberships m
      join public.orders o on o.id = m.order_id
     where m.delivery_id = d.id
       and m.membership_status in ('PENDING', 'ACTIVE')
       and o.id <> new.id
       and o.status <> 'CANCELLED'
     order by (m.membership_status = 'ACTIVE') desc, m.joined_at, m.id
     limit 1;

    if v_next is null then
      update public.delivery_assignments
         set status = 'CANCELLED', updated_at = now()
       where delivery_id = d.id
         and status in ('ASSIGNED', 'ACCEPTED');

      update public.deliveries
         set status = 'CANCELLED', updated_at = now()
       where id = d.id;
      continue;
    end if;

    if d.order_id = new.id then
      -- An additional order never pays cash on delivery, so there is nothing left to collect.
      update public.deliveries
         set order_id = v_next, collect_amount = 0, updated_at = now()
       where id = d.id;
    end if;

    update public.delivery_order_memberships
       set role = 'ADDITIONAL', membership_status = 'RELEASED', released_at = now(),
           release_reason = 'ORDER_CANCELLED', updated_at = now()
     where delivery_id = d.id
       and order_id = new.id
       and membership_status in ('PENDING', 'ACTIVE');

    if d.order_id = new.id then
      update public.delivery_order_memberships
         set role = 'PRIMARY', membership_status = 'ACTIVE', updated_at = now()
       where delivery_id = d.id
         and order_id = v_next;
    end if;
  end loop;

  return new;
end;
$$;
revoke all on function public.delivery_close_on_order_cancel_v1() from public, anon, authenticated;

-- 3. LOCKED stops being the end: it opens again only by counting one more unlock.
alter table public.delivery_pod_challenges
  add column unlock_count integer not null default 0,
  add constraint delivery_pod_challenges_unlock_check check (unlock_count between 0 and 3);

create or replace function public.flashdelivery_protect_pod_challenge_v1()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_unlock boolean := old.status = 'LOCKED'
    and new.status = 'ACTIVE'
    and new.failed_attempts = 0
    and new.unlock_count = old.unlock_count + 1;
begin
  if new.tenant_id is distinct from old.tenant_id
     or new.branch_id is distinct from old.branch_id
     or new.delivery_id is distinct from old.delivery_id
  then
    raise exception 'POD challenge identity is immutable';
  end if;

  if new.unlock_count is distinct from old.unlock_count and not v_unlock then
    raise exception 'POD unlocks are counted only when a locked challenge opens';
  end if;

  if new.failed_attempts < old.failed_attempts and not v_unlock then
    raise exception 'POD failed attempts cannot decrease';
  end if;

  if old.status = 'LOCKED' and new.status <> 'LOCKED' and not v_unlock then
    raise exception 'Locked POD challenge cannot be reactivated';
  end if;

  if old.status = 'VERIFIED' and new.status <> 'VERIFIED' then
    raise exception 'Verified POD challenge cannot be reverted';
  end if;

  if old.status = 'VERIFIED'
     and (
       new.failed_attempts is distinct from old.failed_attempts
       or new.verified_at is distinct from old.verified_at
       or new.verified_by_driver_id is distinct from old.verified_by_driver_id
     )
  then
    raise exception 'Verified POD challenge is immutable';
  end if;

  return new;
end;
$function$;
