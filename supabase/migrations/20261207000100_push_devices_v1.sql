-- M2 push notifications. A phone registers its push token (Firebase Cloud Messaging, which also carries
-- iOS through APNs) for one person of one app. First audience: delivery drivers ("Nuevo envío asignado");
-- customers come with the customer app.
-- FLASH_PUSH_PROVIDER picks the sender: "fcm" in production, "simulated" in staging/local (nothing leaves
-- the server; push_messages shows what would have been sent). Unset = push disabled.

create table public.push_devices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  audience varchar(20) not null,
  driver_id uuid references public.delivery_drivers (id) on delete cascade,
  platform varchar(10) not null,
  token varchar(4096) not null,
  status varchar(20) not null default 'ACTIVE',
  disabled_reason varchar(120),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint push_devices_audience_check check (audience in ('DRIVER')),
  constraint push_devices_platform_check check (platform in ('ANDROID', 'IOS')),
  constraint push_devices_status_check check (status in ('ACTIVE', 'DISABLED')),
  constraint push_devices_driver_check check (audience <> 'DRIVER' or driver_id is not null)
);
-- A token belongs to one phone; when another driver signs in on it, the row moves to them.
create unique index uq_push_devices_token on public.push_devices (token);
create index idx_push_devices_driver on public.push_devices (tenant_id, driver_id) where status = 'ACTIVE';

create table public.push_messages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  device_id uuid references public.push_devices (id) on delete set null,
  provider varchar(20) not null,
  kind varchar(40) not null,
  title varchar(120) not null,
  body varchar(300) not null,
  data jsonb not null default '{}'::jsonb,
  status varchar(20) not null,
  error_message varchar(300),
  created_at timestamptz not null default now(),
  constraint push_messages_provider_check check (provider in ('SIMULATED', 'FCM')),
  constraint push_messages_status_check check (status in ('SENT', 'FAILED'))
);
create index idx_push_messages_tenant_created on public.push_messages (tenant_id, created_at desc);

alter table public.push_devices enable row level security;
alter table public.push_messages enable row level security;
revoke all on public.push_devices from anon, authenticated;
revoke all on public.push_messages from anon, authenticated;
