-- Customer tracking in real time. The database sends a signal without data on the private topic
-- «track:<order id>» when the order, its delivery, its driver's location, its refund or its
-- shipment changes; the tracking page then reads the change from the API with its tracking token.
-- The page listens with a short-lived pass from the API (claim track_topic); there is no insert
-- policy, so nobody but the database sends on these topics. Same pattern as live_realtime_private_v1.

create or replace function public.flash_track_signal_v1(p_order uuid, p_what text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_order is null then return; end if;
  perform realtime.send(jsonb_build_object('what', p_what), 'CHANGED', 'track:' || p_order::text, true);
exception when others then
  -- A missed signal only delays the page until its next safety refresh: never fail the write.
  raise warning 'track signal failed: %', sqlerrm;
end;
$$;

revoke all on function public.flash_track_signal_v1(uuid, text) from public, anon, authenticated;

-- Every order a delivery carries (its primary order and the active members).
create or replace function public.flash_track_signal_delivery_v1(p_delivery uuid, p_what text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order uuid;
begin
  for v_order in
    select d.order_id from public.deliveries d where d.id = p_delivery
    union
    select m.order_id from public.delivery_order_memberships m
     where m.delivery_id = p_delivery and m.membership_status = 'ACTIVE'
  loop
    perform public.flash_track_signal_v1(v_order, p_what);
  end loop;
end;
$$;

revoke all on function public.flash_track_signal_delivery_v1(uuid, text) from public, anon, authenticated;

create or replace function public.flash_track_on_change_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'orders' then
    perform public.flash_track_signal_v1(new.id, 'order');
  elsif tg_table_name = 'deliveries' then
    perform public.flash_track_signal_delivery_v1(new.id, 'delivery');
  elsif tg_table_name = 'delivery_assignments' then
    perform public.flash_track_signal_delivery_v1((to_jsonb(new)->>'delivery_id')::uuid, 'delivery');
  elsif tg_table_name = 'delivery_driver_locations' then
    perform public.flash_track_signal_delivery_v1((to_jsonb(new)->>'delivery_id')::uuid, 'location');
  else
    -- order_refunds, order_shipments
    perform public.flash_track_signal_v1((to_jsonb(new)->>'order_id')::uuid, 'order');
  end if;
  return new;
end;
$$;

revoke all on function public.flash_track_on_change_v1() from public, anon, authenticated;

drop trigger if exists trg_flash_track_order_v1 on public.orders;
create trigger trg_flash_track_order_v1
after update of status, payment_status on public.orders
for each row
when (new.status is distinct from old.status or new.payment_status is distinct from old.payment_status)
execute function public.flash_track_on_change_v1();

drop trigger if exists trg_flash_track_delivery_v1 on public.deliveries;
create trigger trg_flash_track_delivery_v1
after insert or update of status on public.deliveries
for each row execute function public.flash_track_on_change_v1();

drop trigger if exists trg_flash_track_assignment_v1 on public.delivery_assignments;
create trigger trg_flash_track_assignment_v1
after insert or update of status on public.delivery_assignments
for each row execute function public.flash_track_on_change_v1();

drop trigger if exists trg_flash_track_location_v1 on public.delivery_driver_locations;
create trigger trg_flash_track_location_v1
after insert on public.delivery_driver_locations
for each row execute function public.flash_track_on_change_v1();

drop trigger if exists trg_flash_track_refund_v1 on public.order_refunds;
create trigger trg_flash_track_refund_v1
after insert or update on public.order_refunds
for each row execute function public.flash_track_on_change_v1();

drop trigger if exists trg_flash_track_shipment_v1 on public.order_shipments;
create trigger trg_flash_track_shipment_v1
after insert or update on public.order_shipments
for each row execute function public.flash_track_on_change_v1();

drop policy if exists track_realtime_receive_v1 on realtime.messages;
create policy track_realtime_receive_v1
on realtime.messages
for select
to authenticated
using (
  (select realtime.topic()) like 'track:%'
  and (select realtime.topic()) = (select auth.jwt()->>'track_topic')
  and realtime.messages.topic = realtime.topic()
  and realtime.messages.extension in ('broadcast')
);
