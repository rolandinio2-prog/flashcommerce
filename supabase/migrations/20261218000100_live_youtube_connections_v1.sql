-- V4: a branch connects its YouTube channel once (read-only permission). FastPay checks the channel
-- and, when it is streaming, shows the live in the store without pasting a link.
-- The Google refresh token is stored encrypted (AES-256-GCM, key only in the API environment).

create table public.live_youtube_connections (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  branch_id uuid not null references public.branches (id) on delete cascade,
  channel_id varchar(64) not null,
  channel_title varchar(200) not null,
  channel_handle varchar(100),
  channel_thumbnail_url varchar(500),
  refresh_token_enc text not null,
  status varchar(20) not null default 'CONNECTED',
  connected_by_staff_user_id uuid,
  connected_at timestamptz not null default now(),
  last_checked_at timestamptz,
  last_error varchar(200),
  -- The YouTube live currently shown and the store live it started, so it can be ended when YouTube ends it.
  live_video_id varchar(32),
  live_session_id uuid references public.live_sessions (id) on delete set null,
  missed_checks integer not null default 0,
  updated_at timestamptz not null default now(),
  constraint live_youtube_connections_pkey primary key (tenant_id, branch_id),
  constraint live_youtube_connections_status_check check (status in ('CONNECTED', 'NEEDS_RECONNECT'))
);

alter table public.live_youtube_connections enable row level security;
revoke all on public.live_youtube_connections from anon, authenticated;
