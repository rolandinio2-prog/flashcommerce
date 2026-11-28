-- R5b: auctions inside a live session. Server time decides: an auction ends at ends_at, extended when a bid
-- arrives in the last seconds. Bids must beat the current price by the minimum increment, so the earliest
-- bid at a price always wins a tie. The winner gets a TAKEAWAY order at the winning price (origin
-- LIVE_AUCTION) and pays it with the existing QR flow before the payment deadline; otherwise the auction is
-- marked UNPAID and the business decides (it is not offered to the next bidder automatically).

alter table public.orders drop constraint orders_origin_check;
alter table public.orders add constraint orders_origin_check check (order_origin in (
  'LEGACY', 'PUBLIC_MENU', 'TABLE_QR', 'BRANCH_QR', 'OPS_STAFF',
  'RESERVATION_PREORDER', 'RESERVATION_CHECKIN', 'COURIER_REQUEST', 'LIVE_AUCTION'));
alter table public.orders add constraint orders_live_auction_type_check
  check (order_origin <> 'LIVE_AUCTION' or order_type = 'TAKEAWAY');

create table public.live_auctions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  branch_id uuid not null,
  session_id uuid not null,
  product_id uuid not null,
  start_price numeric(12, 2) not null,
  min_increment numeric(12, 2) not null,
  duration_seconds integer not null,
  extend_window_seconds integer not null default 15,
  extend_by_seconds integer not null default 15,
  payment_minutes integer not null default 30,
  status varchar(20) not null default 'DRAFT',
  current_price numeric(12, 2),
  bid_count integer not null default 0,
  started_at timestamptz,
  ends_at timestamptz,
  closed_at timestamptz,
  winning_bid_id bigint,
  winner_customer_account_id uuid,
  outcome varchar(20),
  order_id uuid,
  payment_deadline timestamptz,
  created_by_staff_user_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, session_id) references public.live_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, product_id) references public.products (tenant_id, id) on delete cascade,
  unique (tenant_id, id),
  constraint live_auctions_status_check check (status in ('DRAFT', 'RUNNING', 'CLOSED', 'CANCELLED')),
  constraint live_auctions_outcome_check check (outcome is null or outcome in ('NO_BIDS', 'PENDING_PAYMENT', 'PAID', 'UNPAID')),
  constraint live_auctions_prices_check check (start_price > 0 and min_increment > 0),
  constraint live_auctions_times_check check (duration_seconds between 30 and 3600 and extend_window_seconds between 0 and 120
    and extend_by_seconds between 0 and 120 and payment_minutes between 5 and 1440)
);
-- At most one running auction per live session.
create unique index uq_live_auctions_running on public.live_auctions (session_id) where status = 'RUNNING';
create index idx_live_auctions_due on public.live_auctions (ends_at) where status = 'RUNNING';
create index idx_live_auctions_payment on public.live_auctions (payment_deadline) where outcome = 'PENDING_PAYMENT';

create table public.live_auction_bids (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  auction_id uuid not null,
  customer_account_id uuid not null,
  bidder_name varchar(60) not null,
  amount numeric(12, 2) not null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (tenant_id, auction_id) references public.live_auctions (tenant_id, id) on delete cascade,
  constraint live_auction_bids_amount_check check (amount > 0)
);
create index idx_live_auction_bids on public.live_auction_bids (auction_id, id desc);

alter table public.live_auctions enable row level security;
alter table public.live_auction_bids enable row level security;
revoke all on public.live_auctions, public.live_auction_bids from anon, authenticated;
