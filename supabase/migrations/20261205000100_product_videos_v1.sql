-- R5c: short product videos. A business uploads vertical clips (up to 60 s) tied to a product; the store
-- shows them on the product and in a swipeable feed with a buy button. The video itself is hosted by a
-- provider: CLOUDFLARE (Stream) in production, or SIMULATED, which keeps the file in the database so
-- staging can be tested without a Stream account (small files only, never meant for real traffic).

alter table public.tenants
  add column videos_enabled boolean not null default true,
  add column video_limit smallint not null default 20,
  add constraint tenants_video_limit_check check (video_limit between 0 and 500);

create table public.product_videos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  product_id uuid not null,
  provider varchar(20) not null,
  provider_uid varchar(64),
  status varchar(20) not null default 'UPLOADING',
  duration_seconds numeric(6, 2),
  title varchar(120),
  published boolean not null default true,
  sort_order integer not null default 0,
  view_count integer not null default 0,
  add_count integer not null default 0,
  error_message varchar(300),
  created_by_staff_user_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, product_id) references public.products (tenant_id, id) on delete cascade,
  constraint product_videos_provider_check check (provider in ('SIMULATED', 'CLOUDFLARE')),
  constraint product_videos_status_check check (status in ('UPLOADING', 'PROCESSING', 'READY', 'ERROR')),
  constraint product_videos_duration_check check (duration_seconds is null or (duration_seconds > 0 and duration_seconds <= 61)),
  unique (provider, provider_uid)
);
create index idx_product_videos_tenant on public.product_videos (tenant_id, sort_order, created_at desc);
create index idx_product_videos_product on public.product_videos (tenant_id, product_id) where status = 'READY' and published;

-- SIMULATED provider only.
create table public.product_video_files (
  video_id uuid primary key references public.product_videos (id) on delete cascade,
  content_type varchar(40) not null,
  byte_size integer not null,
  bytes bytea not null,
  created_at timestamptz not null default now(),
  constraint product_video_files_type_check check (content_type in ('video/mp4', 'video/webm', 'video/quicktime')),
  constraint product_video_files_size_check check (byte_size between 1 and 31457280 and byte_size = octet_length(bytes))
);

alter table public.product_videos enable row level security;
alter table public.product_video_files enable row level security;
revoke all on public.product_videos, public.product_video_files from anon, authenticated;
