-- L3: customers follow a store's lives from the FastPay app and get a notice when a live starts.
-- Customers have no account, so the follower is a phone (push_devices, audience CUSTOMER), and they only
-- receive notices they asked for (Apple 4.5.4): following the store or «Avisarme cuando empiece».

create table public.live_store_follows (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  device_id uuid not null references public.push_devices (id) on delete cascade,
  -- Where the customer chose to follow: the store page, the order tracking page or a live page.
  source varchar(20) not null default 'STORE',
  created_at timestamptz not null default now(),
  constraint uq_live_store_follow unique (tenant_id, device_id),
  constraint live_store_follows_source_check check (source in ('STORE', 'ORDER', 'LIVE'))
);
create index idx_live_store_follows_device on public.live_store_follows (device_id);

-- «Avisarme cuando empiece» on one scheduled live: 15 minutes before and when it starts.
create table public.live_reminders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  session_id uuid not null references public.live_sessions (id) on delete cascade,
  device_id uuid not null references public.push_devices (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint uq_live_reminder unique (session_id, device_id)
);
create index idx_live_reminders_device on public.live_reminders (device_id);

-- What was already sent for a live, so a notice never repeats (and at most one start notice a day
-- goes to a store's followers).
alter table public.live_sessions add column reminder_sent_at timestamptz;
alter table public.live_sessions add column start_notified_at timestamptz;
alter table public.live_sessions add column followers_notified boolean not null default false;

alter table public.live_store_follows enable row level security;
alter table public.live_reminders enable row level security;
revoke all on public.live_store_follows from anon, authenticated;
revoke all on public.live_reminders from anon, authenticated;
