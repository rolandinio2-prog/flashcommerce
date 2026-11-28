-- R5a: live selling. A business streams on YouTube / Facebook / TikTok and FlashCommerce shows the video
-- with featured catalog products and a moderated chat. Video is embedded from the provider (no media stored).

-- LIVE becomes a product a business can contract, like COMMERCE and DELIVERY.
alter table public.tenant_products drop constraint tenant_products_product_check;
alter table public.tenant_products add constraint tenant_products_product_check
  check (product in ('COMMERCE', 'DELIVERY', 'LIVE'));
alter table public.platform_product_prices drop constraint platform_product_prices_product_check;
alter table public.platform_product_prices add constraint platform_product_prices_product_check
  check (product in ('COMMERCE', 'DELIVERY', 'LIVE'));
insert into public.platform_product_prices (product) values ('LIVE') on conflict do nothing;
insert into public.tenant_products (tenant_id, product, status)
  select id, 'LIVE', 'INACTIVE' from public.tenants on conflict do nothing;

create table public.live_sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  branch_id uuid not null,
  title varchar(120) not null,
  video_provider varchar(20) not null,
  video_url text not null,
  video_ref varchar(200),
  status varchar(20) not null default 'SCHEDULED',
  scheduled_for timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  pinned_product_id uuid,
  chat_enabled boolean not null default true,
  created_by_staff_user_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, branch_id) references public.branches (tenant_id, id) on delete cascade,
  constraint live_sessions_provider_check check (video_provider in ('YOUTUBE', 'FACEBOOK', 'TIKTOK')),
  constraint live_sessions_status_check check (status in ('SCHEDULED', 'LIVE', 'ENDED')),
  unique (tenant_id, id)
);
-- At most one live session on air per branch.
create unique index uq_live_sessions_on_air on public.live_sessions (tenant_id, branch_id) where status = 'LIVE';
create index idx_live_sessions_branch on public.live_sessions (tenant_id, branch_id, created_at desc);

create table public.live_session_products (
  tenant_id uuid not null,
  session_id uuid not null,
  product_id uuid not null,
  sort_order integer not null default 0,
  primary key (session_id, product_id),
  foreign key (tenant_id, session_id) references public.live_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, product_id) references public.products (tenant_id, id) on delete cascade
);

create table public.live_chat_messages (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  session_id uuid not null,
  customer_account_id uuid,
  author_name varchar(60) not null,
  body varchar(280) not null,
  hidden_at timestamptz,
  hidden_by_staff_user_id uuid,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, session_id) references public.live_sessions (tenant_id, id) on delete cascade
);
create index idx_live_chat_session on public.live_chat_messages (session_id, id);

-- Customers blocked from a business's live chats.
create table public.live_chat_blocks (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  customer_account_id uuid not null,
  blocked_by_staff_user_id uuid,
  created_at timestamptz not null default now(),
  primary key (tenant_id, customer_account_id)
);

alter table public.live_sessions enable row level security;
alter table public.live_session_products enable row level security;
alter table public.live_chat_messages enable row level security;
alter table public.live_chat_blocks enable row level security;
revoke all on public.live_sessions, public.live_session_products, public.live_chat_messages, public.live_chat_blocks
  from anon, authenticated;
