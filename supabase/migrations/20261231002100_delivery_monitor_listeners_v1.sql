-- FastPay Envíos E0 (design/envios/PLAN.md): the delivery monitor's Realtime, made safe to grow.
-- 1. A failed Realtime send never fails the write: the GPS point and the delivery status are saved anyway
--    (the monitor reloads its snapshot on reconnect).
-- 2. Messages go only to sessions with the monitor open: the API registers a listener when it signs a
--    Realtime pass (5 min, renewed by the page before it expires), instead of every staff session of the branch.
--    Expired listeners are removed by the API when it signs the next pass.
-- 3. The GPS path locks only those listener rows, never staff_sessions/staff_users/staff_user_branches.
--    Logout, a disabled user or a retired membership deletes the listeners (triggers below); the delete waits for
--    an in-flight publication and no later publication finds the session, the same guarantee as the SHARE locks
--    of 20261005000100. The restrictive receive policy is unchanged.

create table public.delivery_monitor_listeners (
  session_id uuid primary key references public.staff_sessions(id) on delete cascade,
  tenant_id uuid not null,
  branch_id uuid not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index delivery_monitor_listeners_branch_idx on public.delivery_monitor_listeners (tenant_id, branch_id, expires_at);
alter table public.delivery_monitor_listeners enable row level security;
revoke all on public.delivery_monitor_listeners from anon, authenticated;

-- Listeners stop with the session, the user or the membership.
create or replace function public.delivery_monitor_drop_listeners_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'staff_sessions' then
    if new.revoked_at is not null or new.expires_at <= clock_timestamp() then
      delete from public.delivery_monitor_listeners where session_id = new.id;
    end if;
  elsif tg_table_name = 'staff_users' then
    if new.status <> 'ACTIVE' or new.password_change_required then
      delete from public.delivery_monitor_listeners l using public.staff_sessions s
       where s.id = l.session_id and s.user_id = new.id;
    end if;
  else
    if new.status <> 'ACTIVE' or new.role not in ('ADMIN', 'MANAGER', 'CASHIER') then
      delete from public.delivery_monitor_listeners l using public.staff_sessions s
       where s.id = l.session_id and s.user_id = new.user_id and s.branch_id = new.branch_id;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.delivery_monitor_drop_listeners_v1() from public, anon, authenticated;

create trigger delivery_monitor_drop_listeners_v1 after update of revoked_at, expires_at on public.staff_sessions
for each row execute function public.delivery_monitor_drop_listeners_v1();
create trigger delivery_monitor_drop_listeners_v1 after update of status, password_change_required on public.staff_users
for each row execute function public.delivery_monitor_drop_listeners_v1();
create trigger delivery_monitor_drop_listeners_v1 after update of status, role on public.staff_user_branches
for each row execute function public.delivery_monitor_drop_listeners_v1();

-- GPS point: only open monitors, no locks on the staff tables, never fails the insert.
create or replace function public.flashdelivery_delivery_monitor_broadcast_location_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  recipient record;
  v_payload jsonb;
begin
  v_payload := jsonb_build_object(
    'version', 'delivery-monitor.movement.v1',
    'event', 'LOCATION_UPDATED',
    'deliveryId', new.delivery_id::text,
    'driverId', new.driver_id::text,
    'latitude', gis.ST_Y(new.position::gis.geometry),
    'longitude', gis.ST_X(new.position::gis.geometry),
    'accuracyM', case when new.accuracy_meters is null then null else new.accuracy_meters::double precision end,
    'capturedAt', new.captured_at,
    'sequence', floor(extract(epoch from new.received_at) * 1000000)::bigint
  );

  for recipient in
    select l.session_id
      from public.delivery_monitor_listeners l
      join public.staff_sessions s on s.id = l.session_id
     where l.tenant_id = new.tenant_id and l.branch_id = new.branch_id
       and l.expires_at > clock_timestamp()
       and s.revoked_at is null and s.expires_at > clock_timestamp()
     order by l.session_id
     for share of l
  loop
    begin
      perform realtime.send(v_payload, 'LOCATION_UPDATED',
        'delivery-monitor:' || new.tenant_id::text || ':' || new.branch_id::text
          || ':session:' || recipient.session_id::text, true);
    exception when others then
      raise warning 'delivery monitor location signal failed: %', sqlerrm;
    end;
  end loop;
  return new;
exception when others then
  raise warning 'delivery monitor location broadcast failed: %', sqlerrm;
  return new;
end;
$$;
revoke all on function public.flashdelivery_delivery_monitor_broadcast_location_v1() from public;

-- Delivery and assignment status: same recipients, never fails the status change.
create or replace function public.delivery_monitor_broadcast_status_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  recipient record;
  v_delivery_id uuid;
  v_payload jsonb;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;

  -- Read the id from jsonb: plpgsql fails on new.delivery_id for a deliveries row.
  v_delivery_id := case when tg_table_name = 'delivery_assignments'
    then (to_jsonb(new)->>'delivery_id')::uuid else new.id end;

  v_payload := jsonb_build_object(
    'version', 'delivery-monitor.status.v1',
    'event', 'DELIVERY_CHANGED',
    'deliveryId', v_delivery_id::text,
    'source', case when tg_table_name = 'delivery_assignments' then 'ASSIGNMENT' else 'DELIVERY' end,
    'status', new.status,
    'changedAt', clock_timestamp()
  );

  for recipient in
    select l.session_id
      from public.delivery_monitor_listeners l
      join public.staff_sessions s on s.id = l.session_id
     where l.tenant_id = new.tenant_id and l.branch_id = new.branch_id
       and l.expires_at > clock_timestamp()
       and s.revoked_at is null and s.expires_at > clock_timestamp()
     order by l.session_id
     for share of l
  loop
    begin
      perform realtime.send(v_payload, 'DELIVERY_CHANGED',
        'delivery-monitor:' || new.tenant_id::text || ':' || new.branch_id::text
          || ':session:' || recipient.session_id::text, true);
    exception when others then
      raise warning 'delivery monitor status signal failed: %', sqlerrm;
    end;
  end loop;
  return new;
exception when others then
  raise warning 'delivery monitor status broadcast failed: %', sqlerrm;
  return new;
end;
$$;
revoke all on function public.delivery_monitor_broadcast_status_v1() from public;
