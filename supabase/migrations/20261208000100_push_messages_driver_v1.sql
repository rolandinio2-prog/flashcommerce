-- M2+: the driver app shows its own notice history ("Avisos"). A phone (push_devices row) can change
-- driver when someone else signs in on it, so each message records the driver it was meant for.
-- Existing rows are backfilled from their device's current driver (best effort).

alter table public.push_messages
  add column driver_id uuid references public.delivery_drivers (id) on delete cascade;

update public.push_messages m
   set driver_id = d.driver_id
  from public.push_devices d
 where d.id = m.device_id and m.driver_id is null;

create index idx_push_messages_driver_created
  on public.push_messages (tenant_id, driver_id, created_at desc);
