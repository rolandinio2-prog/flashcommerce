-- V3 «Lo quiero»: during a live a customer reserves the pinned garment (size and colour) for a few minutes.
-- Each customer has one pending order per live (origin LIVE_HOLD); every reserved garment is a line of it
-- and its unit is held with the existing stock reservations until the shared deadline. If the order is not
-- paid by then the API cancels it and the stock trigger returns the units. The shop can give more time or
-- confirm without payment from the control room.

alter table public.live_sessions
  add column hold_minutes integer not null default 10,
  add constraint live_sessions_hold_minutes_check check (hold_minutes between 5 and 30);

alter table public.orders drop constraint orders_origin_check;
alter table public.orders add constraint orders_origin_check check (order_origin in (
  'LEGACY', 'PUBLIC_MENU', 'TABLE_QR', 'BRANCH_QR', 'OPS_STAFF',
  'RESERVATION_PREORDER', 'RESERVATION_CHECKIN', 'COURIER_REQUEST', 'LIVE_AUCTION', 'LIVE_HOLD'));
alter table public.orders add constraint orders_live_hold_type_check
  check (order_origin <> 'LIVE_HOLD' or order_type = 'TAKEAWAY');

create table public.live_hold_orders (
  order_id uuid primary key,
  tenant_id uuid not null,
  branch_id uuid not null,
  session_id uuid not null,
  holder_hash char(64) not null,
  customer_name varchar(80) not null,
  customer_phone varchar(20) not null,
  deadline timestamptz not null,
  status varchar(20) not null default 'HELD',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint live_hold_orders_status_check check (status in ('HELD', 'PAID', 'CONFIRMED', 'EXPIRED')),
  foreign key (tenant_id, order_id) references public.orders (tenant_id, id) on delete cascade,
  foreign key (session_id) references public.live_sessions (id) on delete cascade
);
-- One open order per customer and live.
create unique index uq_live_hold_orders_open on public.live_hold_orders (session_id, holder_hash) where status = 'HELD';
create index idx_live_hold_orders_session on public.live_hold_orders (session_id, created_at desc);
create index idx_live_hold_orders_due on public.live_hold_orders (deadline) where status = 'HELD';

alter table public.live_hold_orders enable row level security;
revoke all on public.live_hold_orders from public, anon, authenticated;
