-- FastPay Envíos E4 (design/envios/PLAN.md «E4, contrato entre tienda y flota»).
-- A fleet (a business with the DELIVERY product) publishes itself in the directory with a base and its zones as
-- tariff. A store branch requests a contract accepting that tariff; the fleet accepts or rejects it. When the
-- fleet's zones change, the tariff version goes up and the store must accept it again before deliveries pass.
-- A store delivery that its own drivers do not take passes to the fleet as a courier request in the fleet's
-- tenant (same dispatch, driver app and POD); its status is mirrored back to the store delivery.

create table if not exists public.delivery_fleet_profiles (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  base_branch_id uuid not null,
  listed boolean not null default false,
  description text check (description is null or char_length(description) <= 300),
  tariff_version integer not null default 1 check (tariff_version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, base_branch_id) references public.branches(tenant_id, id)
);

create table if not exists public.delivery_fleet_contracts (
  id uuid primary key default gen_random_uuid(),
  store_tenant_id uuid not null references public.tenants(id) on delete cascade,
  store_branch_id uuid not null,
  fleet_tenant_id uuid not null references public.tenants(id) on delete cascade,
  status text not null check (status in ('REQUESTED', 'ACTIVE', 'REJECTED', 'CANCELLED', 'ENDED')),
  tariff jsonb not null,
  tariff_version integer not null check (tariff_version > 0),
  courier_client_id uuid,
  requested_at timestamptz not null default now(),
  responded_at timestamptz,
  ended_at timestamptz,
  updated_at timestamptz not null default now(),
  foreign key (store_tenant_id, store_branch_id) references public.branches(tenant_id, id) on delete cascade,
  check (store_tenant_id <> fleet_tenant_id)
);

create unique index if not exists delivery_fleet_contracts_open_branch_v1
  on public.delivery_fleet_contracts (store_branch_id) where status in ('REQUESTED', 'ACTIVE');
create index if not exists delivery_fleet_contracts_fleet_v1
  on public.delivery_fleet_contracts (fleet_tenant_id, status);

alter table public.delivery_fleet_profiles enable row level security;
alter table public.delivery_fleet_contracts enable row level security;
revoke all on public.delivery_fleet_profiles from anon, authenticated;
revoke all on public.delivery_fleet_contracts from anon, authenticated;

-- Store delivery handed to a fleet, and the fleet's copy pointing back.
alter table public.deliveries
  add column if not exists fleet_contract_id uuid references public.delivery_fleet_contracts(id),
  add column if not exists fleet_delivery_id uuid,
  add column if not exists source_delivery_id uuid,
  add column if not exists fleet_handoff_at timestamptz,
  add column if not exists fleet_handoff_error text;

alter table public.deliveries drop constraint if exists deliveries_carrier_check;
alter table public.deliveries add constraint deliveries_carrier_check
  check (carrier in ('FASTPAY', 'STORE', 'FLEET'));

create index if not exists deliveries_source_delivery_v1 on public.deliveries (source_delivery_id)
  where source_delivery_id is not null;

-- A change in the fleet's zones is a new tariff.
create or replace function public.delivery_fleet_tariff_bump_v1()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.delivery_fee is not distinct from old.delivery_fee
     and new.status is not distinct from old.status and new.name is not distinct from old.name
     and new.eta_min_minutes is not distinct from old.eta_min_minutes
     and new.eta_max_minutes is not distinct from old.eta_max_minutes
     and gis.ST_Equals(new.area::gis.geometry, old.area::gis.geometry) then
    return null;
  end if;
  update public.delivery_fleet_profiles
     set tariff_version = tariff_version + 1, updated_at = now()
   where base_branch_id = coalesce(new.branch_id, old.branch_id);
  return null;
end $$;

drop trigger if exists trg_delivery_fleet_tariff_bump_v1 on public.delivery_zones;
create trigger trg_delivery_fleet_tariff_bump_v1
  after insert or update or delete on public.delivery_zones
  for each row execute function public.delivery_fleet_tariff_bump_v1();

-- Fleet copy → store delivery: same status; delivered completes the store order; a cancelled or failed copy
-- gives the delivery back to the store (it does not pass to the fleet again by itself).
create or replace function public.delivery_fleet_mirror_v1()
returns trigger language plpgsql security definer set search_path = public as $$
declare src public.deliveries%rowtype;
begin
  if new.source_delivery_id is null or new.status is not distinct from old.status then return null; end if;
  select * into src from public.deliveries where id = new.source_delivery_id for update;
  if not found or src.status in ('DELIVERED', 'CANCELLED', 'FAILED') or src.fleet_delivery_id is distinct from new.id then
    return null;
  end if;
  if new.status in ('ASSIGNED', 'ACCEPTED', 'PICKED_UP', 'EN_ROUTE', 'ARRIVED', 'DELIVERED') then
    update public.deliveries set status = new.status, updated_at = now() where id = src.id;
    if new.status = 'DELIVERED' then
      update public.orders set status = 'COMPLETED', updated_at = now()
       where tenant_id = src.tenant_id and id = src.order_id and status = 'READY';
    end if;
  elsif new.status in ('CANCELLED', 'FAILED') then
    update public.deliveries
       set status = 'WAITING_ASSIGNMENT',
           carrier = case when public.tenant_platform_delivery_v1(src.tenant_id) then 'FASTPAY' else 'STORE' end,
           fleet_delivery_id = null,
           fleet_handoff_error = 'FLEET_' || new.status, updated_at = now()
     where id = src.id;
  end if;
  return null;
end $$;

drop trigger if exists trg_delivery_fleet_mirror_v1 on public.deliveries;
create trigger trg_delivery_fleet_mirror_v1
  after update of status on public.deliveries
  for each row execute function public.delivery_fleet_mirror_v1();

-- Store delivery cancelled (the store order was cancelled) → cancel the fleet's copy through its order.
create or replace function public.delivery_fleet_cancel_copy_v1()
returns trigger language plpgsql security definer set search_path = public as $$
declare copy public.deliveries%rowtype;
begin
  if new.fleet_delivery_id is null or new.status <> 'CANCELLED' or old.status = 'CANCELLED' then return null; end if;
  select * into copy from public.deliveries where id = new.fleet_delivery_id;
  if found and copy.status not in ('DELIVERED', 'CANCELLED', 'FAILED') then
    update public.orders set status = 'CANCELLED', updated_at = now()
     where tenant_id = copy.tenant_id and id = copy.order_id and status <> 'CANCELLED';
  end if;
  return null;
end $$;

drop trigger if exists trg_delivery_fleet_cancel_copy_v1 on public.deliveries;
create trigger trg_delivery_fleet_cancel_copy_v1
  after update of status on public.deliveries
  for each row execute function public.delivery_fleet_cancel_copy_v1();

revoke all on function public.delivery_fleet_tariff_bump_v1() from public, anon, authenticated;
revoke all on function public.delivery_fleet_mirror_v1() from public, anon, authenticated;
revoke all on function public.delivery_fleet_cancel_copy_v1() from public, anon, authenticated;
