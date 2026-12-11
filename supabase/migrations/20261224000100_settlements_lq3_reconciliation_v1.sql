-- LQ3: reconcile FastPay's records with the BCP statement, day by day. There is no sample statement
-- yet, so the platform maps the columns of each file (a named, reusable format). Every confirmed QR
-- payment must match an incoming line and every payout deposit an outgoing one, same amount. What
-- does not match is linked by hand or explained; until a day has no open differences its cut cannot
-- be approved (enforced in the API).

create table public.bank_statement_formats (
  id uuid primary key default gen_random_uuid(),
  name varchar(60) not null unique,
  first_row integer not null,
  decimal_separator char(1) not null default '.',
  columns jsonb not null,
  created_by uuid references public.platform_users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bank_statement_formats_first_row_check check (first_row between 1 and 200),
  constraint bank_statement_formats_decimal_check check (decimal_separator in ('.', ','))
);

-- One statement per day; loading another file for the same day replaces it (and its links).
create table public.bank_statements (
  id uuid primary key default gen_random_uuid(),
  statement_date date not null unique,
  file_name varchar(200) not null,
  format_id uuid not null references public.bank_statement_formats (id),
  line_count integer not null,
  uploaded_by uuid not null references public.platform_users (id),
  uploaded_at timestamptz not null default now()
);

create table public.bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  statement_id uuid not null references public.bank_statements (id) on delete cascade,
  line_no integer not null,
  booked_date date not null,
  booked_time varchar(8),
  direction varchar(3) not null,
  amount numeric(12, 2) not null,
  gloss varchar(300) not null default '',
  reference varchar(100),
  unique (statement_id, line_no),
  constraint bank_statement_lines_direction_check check (direction in ('IN', 'OUT')),
  constraint bank_statement_lines_amount_check check (amount > 0)
);
create index idx_bank_statement_lines_statement on public.bank_statement_lines (statement_id, direction, amount);

-- A hand-made link between a statement line and a QR payment or a payout deposit.
create table public.reconciliation_links (
  id uuid primary key default gen_random_uuid(),
  line_id uuid not null unique references public.bank_statement_lines (id) on delete cascade,
  order_payment_id uuid unique references public.order_payments (id) on delete cascade,
  payout_item_id uuid unique references public.payout_items (id) on delete cascade,
  created_by uuid not null references public.platform_users (id),
  created_at timestamptz not null default now(),
  constraint reconciliation_links_one_target check (num_nonnulls(order_payment_id, payout_item_id) = 1)
);

-- A difference that does not match, with the reason someone gave.
create table public.reconciliation_explanations (
  id uuid primary key default gen_random_uuid(),
  recon_date date not null,
  order_payment_id uuid unique references public.order_payments (id) on delete cascade,
  payout_item_id uuid unique references public.payout_items (id) on delete cascade,
  line_id uuid unique references public.bank_statement_lines (id) on delete cascade,
  reason varchar(20) not null,
  detail varchar(300) not null,
  created_by uuid not null references public.platform_users (id),
  created_at timestamptz not null default now(),
  constraint reconciliation_explanations_one_target check (num_nonnulls(order_payment_id, payout_item_id, line_id) = 1),
  constraint reconciliation_explanations_reason_check check (reason in ('NOT_FASTPAY', 'OTHER_DAY', 'OTHER')),
  constraint reconciliation_explanations_detail_check check (length(btrim(detail)) >= 5)
);
create index idx_reconciliation_explanations_date on public.reconciliation_explanations (recon_date);

alter table public.bank_statement_formats enable row level security;
alter table public.bank_statements enable row level security;
alter table public.bank_statement_lines enable row level security;
alter table public.reconciliation_links enable row level security;
alter table public.reconciliation_explanations enable row level security;
revoke all on public.bank_statement_formats, public.bank_statements, public.bank_statement_lines,
  public.reconciliation_links, public.reconciliation_explanations from anon, authenticated;
