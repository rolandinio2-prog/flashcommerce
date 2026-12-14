-- Ops delivery monitor: broadcast delivery and assignment status changes in real time.
-- Same per-session private topics and receive policies as LOCATION_UPDATED
-- (20261005000100). The payload only says which delivery changed; the monitor
-- reloads its snapshot, so no order data travels through Realtime.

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
    select s.id
    from public.staff_sessions s
    join public.staff_users u on u.id = s.user_id and u.tenant_id = s.tenant_id
    join public.staff_user_branches ub on ub.user_id = s.user_id
      and ub.tenant_id = s.tenant_id and ub.branch_id = s.branch_id
    where s.tenant_id = new.tenant_id and s.branch_id = new.branch_id
      and s.revoked_at is null and s.expires_at > clock_timestamp()
      and u.status = 'ACTIVE' and not u.password_change_required
      and ub.status = 'ACTIVE' and ub.role in ('ADMIN','MANAGER','CASHIER')
  loop
    perform realtime.send(v_payload, 'DELIVERY_CHANGED',
      'delivery-monitor:' || new.tenant_id::text || ':' || new.branch_id::text
        || ':session:' || recipient.id::text, true);
  end loop;

  return new;
end;
$$;

revoke all on function public.delivery_monitor_broadcast_status_v1() from public;

drop trigger if exists delivery_monitor_broadcast_status_v1 on public.deliveries;
create trigger delivery_monitor_broadcast_status_v1
after insert or update of status on public.deliveries
for each row execute function public.delivery_monitor_broadcast_status_v1();

drop trigger if exists delivery_monitor_broadcast_status_v1 on public.delivery_assignments;
create trigger delivery_monitor_broadcast_status_v1
after insert or update of status on public.delivery_assignments
for each row execute function public.delivery_monitor_broadcast_status_v1();

