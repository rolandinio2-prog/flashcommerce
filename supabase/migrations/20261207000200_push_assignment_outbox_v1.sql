-- M2: every new driver assignment (from Ops or from the database auto-dispatch) queues one
-- "Nuevo envío asignado" push. The API drains push_outbox every few seconds and sends it after the
-- assignment is committed. Only drivers with an active push device are queued.

create table public.push_outbox (
  id bigserial primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  branch_id uuid not null,
  driver_id uuid not null references public.delivery_drivers (id) on delete cascade,
  delivery_id uuid not null,
  kind varchar(40) not null,
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  constraint push_outbox_kind_check check (kind in ('DELIVERY_ASSIGNED'))
);
create index idx_push_outbox_pending on public.push_outbox (id) where processed_at is null;

alter table public.push_outbox enable row level security;
revoke all on public.push_outbox from anon, authenticated;

create or replace function public.flashdelivery_push_on_assignment_v1()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (
    select 1 from public.push_devices pd
     where pd.tenant_id = new.tenant_id and pd.driver_id = new.driver_id and pd.status = 'ACTIVE'
  ) then
    insert into public.push_outbox (tenant_id, branch_id, driver_id, delivery_id, kind)
    values (new.tenant_id, new.branch_id, new.driver_id, new.delivery_id, 'DELIVERY_ASSIGNED');
  end if;
  return new;
end;
$$;

revoke all on function public.flashdelivery_push_on_assignment_v1() from public, anon, authenticated;

create trigger trg_flashdelivery_push_on_assignment_v1
after insert on public.delivery_assignments
for each row
when (new.status = 'ASSIGNED')
execute function public.flashdelivery_push_on_assignment_v1();
