-- FastPay Envíos E2: driver shifts (design/envios/PLAN.md «E2, turnos»).
-- A person is in shift with one fleet at a time. Auto-dispatch and the waiting queue offer a delivery
-- only to a driver whose shift is ACTIVE and who has no delivery in progress anywhere.
-- While in shift only the last position is kept here; the route is still stored only during a delivery.

-- 1. Shifts ----------------------------------------------------------------------------------------------------

create table public.delivery_driver_shifts (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.delivery_driver_people(id) on delete cascade,
  tenant_id uuid not null,
  driver_id uuid not null references public.delivery_drivers(id) on delete cascade,
  status text not null check (status in ('ACTIVE', 'PAUSED', 'ENDED')),
  started_at timestamptz not null default now(),
  paused_at timestamptz,
  ended_at timestamptz,
  end_reason text check (end_reason in ('MANUAL', 'NO_SIGNAL', 'SWITCHED_FLEET', 'LEFT_FLEET', 'SIGNED_OUT', 'DRIVER_INACTIVE')),
  last_seen_at timestamptz not null default now(),
  last_latitude double precision check (last_latitude between -90 and 90),
  last_longitude double precision check (last_longitude between -180 and 180),
  last_accuracy_meters numeric check (last_accuracy_meters >= 0),
  last_location_at timestamptz,
  check ((status = 'ENDED') = (ended_at is not null)),
  check ((status = 'ENDED') = (end_reason is not null)),
  check ((status = 'PAUSED') = (paused_at is not null))
);

-- One open shift per person, whatever the fleet.
create unique index delivery_driver_shifts_one_open_per_person
  on public.delivery_driver_shifts (person_id) where status <> 'ENDED';
create index delivery_driver_shifts_open_by_tenant
  on public.delivery_driver_shifts (tenant_id, driver_id) where status <> 'ENDED';
create index delivery_driver_shifts_by_driver
  on public.delivery_driver_shifts (driver_id, started_at desc);

-- 2. Availability ---------------------------------------------------------------------------------------------

create or replace function public.delivery_driver_available_v1(p_driver_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
      select 1 from public.delivery_driver_shifts s
       where s.driver_id = p_driver_id and s.status = 'ACTIVE')
     and not exists (
      select 1 from public.delivery_assignments a
       where a.driver_id = p_driver_id and a.status in ('ASSIGNED', 'ACCEPTED'))
     and public.delivery_driver_free_v1(p_driver_id);
$$;
revoke all on function public.delivery_driver_available_v1(uuid) from public, anon, authenticated;

-- Auto-dispatch: E1 appended the free check to the single driver pick; E2 asks for an available driver instead.
do $$
declare
  v_def text;
  v_marker constant text := 'and public.delivery_driver_free_v1(drv.id)';
begin
  select pg_get_functiondef('public.flashdelivery_attempt_auto_dispatch_v1(uuid,uuid,uuid,uuid,bigint,text)'::regprocedure)
    into v_def;
  if (length(v_def) - length(replace(v_def, v_marker, ''))) / length(v_marker) <> 1 then
    raise exception 'auto dispatch: expected one free-driver check';
  end if;
  execute replace(v_def, v_marker, 'and public.delivery_driver_available_v1(drv.id)');
end $$;

-- 3. Access ---------------------------------------------------------------------------------------------------

alter table public.delivery_driver_shifts enable row level security;
revoke all on public.delivery_driver_shifts from anon, authenticated;
