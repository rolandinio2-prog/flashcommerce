-- V5 «Envío a todo el país»: the shop sends paid orders to customers in other cities through a courier
-- company («encomienda»). The shop sets a price per city and turns off the cities it does not serve. The
-- customer pays garments and shipping with QR before dispatch, gives name, CI, phone and city, and picks
-- the parcel up at the courier office. The shop marks it shipped with company, waybill and receipt photo.

create table public.branch_shipping_settings (
  branch_id uuid primary key,
  tenant_id uuid not null,
  enabled boolean not null default false,
  carrier varchar(60),
  dispatch_eta varchar(40),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, branch_id) references public.branches (tenant_id, id) on delete cascade
);

create table public.branch_shipping_cities (
  tenant_id uuid not null,
  branch_id uuid not null,
  city_code varchar(12) not null,
  price numeric(10,2) not null,
  eta varchar(40) not null,
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (branch_id, city_code),
  constraint branch_shipping_cities_city_check check (city_code in
    ('LPZ', 'EAL', 'CBB', 'ORU', 'PTS', 'SUC', 'TJA', 'SCZ', 'TDD', 'CIJ')),
  constraint branch_shipping_cities_price_check check (price >= 0 and price <= 1000),
  foreign key (tenant_id, branch_id) references public.branches (tenant_id, id) on delete cascade
);

create table public.order_shipments (
  order_id uuid primary key,
  tenant_id uuid not null,
  branch_id uuid not null,
  city_code varchar(12) not null,
  city_name varchar(40) not null,
  price numeric(10,2) not null,
  eta varchar(40) not null,
  recipient_name varchar(80) not null,
  recipient_document varchar(20) not null,
  recipient_phone varchar(20) not null,
  status varchar(20) not null default 'PENDING',
  carrier varchar(60),
  waybill varchar(40),
  receipt_type varchar(20),
  receipt bytea,
  shipped_at timestamptz,
  shipped_by_staff_user_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_shipments_status_check check (status in ('PENDING', 'SHIPPED')),
  constraint order_shipments_shipped_check check (
    status = 'PENDING' or (carrier is not null and waybill is not null and receipt is not null and shipped_at is not null)),
  foreign key (tenant_id, order_id) references public.orders (tenant_id, id) on delete cascade
);
create index idx_order_shipments_branch on public.order_shipments (tenant_id, branch_id, status, created_at desc);

-- Customer notices: a shipped order reaches COMPLETED when the shop marks it sent; the customer reads
-- «enviado» instead of «entregado», and is not told to pick it up at the store when it is READY.
create or replace function public.flash_push_on_order_status_v1()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  shipped boolean := exists (select 1 from public.order_shipments s where s.order_id = new.id);
begin
  if shipped and new.status = 'READY' then
    return new;
  end if;
  if new.status in ('CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED') then
    perform public.flash_push_queue_order_status_v1(
      new.id, case when shipped and new.status = 'COMPLETED' then 'SHIPPED' else new.status end);
  end if;
  return new;
end;
$$;
revoke all on function public.flash_push_on_order_status_v1() from public, anon, authenticated;

alter table public.branch_shipping_settings enable row level security;
alter table public.branch_shipping_cities enable row level security;
alter table public.order_shipments enable row level security;
revoke all on public.branch_shipping_settings from public, anon, authenticated;
revoke all on public.branch_shipping_cities from public, anon, authenticated;
revoke all on public.order_shipments from public, anon, authenticated;
