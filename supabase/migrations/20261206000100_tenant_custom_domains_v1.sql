-- Custom domains: a business can open its store at its own domain (e.g. tienda.boutiquelisbeth.com).
-- The business points the name (CNAME) to the platform's store target; the provider (Cloudflare for SaaS
-- custom hostnames in production, SIMULATED in staging) checks ownership and issues the certificate.
-- Only ACTIVE domains open a store or count as a store origin for the API.

create table public.tenant_custom_domains (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  hostname varchar(253) not null,
  provider varchar(20) not null,
  provider_id varchar(64),
  status varchar(20) not null default 'PENDING',
  ssl_status varchar(40),
  -- DNS records the business must add (CNAME target, ownership TXT, certificate TXT).
  dns_records jsonb not null default '[]'::jsonb,
  error_message varchar(300),
  last_checked_at timestamptz,
  activated_at timestamptz,
  created_by_platform_user_id uuid references public.platform_users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenant_custom_domains_hostname_check check (
    hostname = lower(hostname)
    and hostname ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'),
  constraint tenant_custom_domains_provider_check check (provider in ('SIMULATED', 'CLOUDFLARE')),
  constraint tenant_custom_domains_status_check check (status in ('PENDING', 'ACTIVE', 'FAILED'))
);
create unique index uq_tenant_custom_domains_hostname on public.tenant_custom_domains (hostname);
create index idx_tenant_custom_domains_tenant on public.tenant_custom_domains (tenant_id);

alter table public.tenant_custom_domains enable row level security;
revoke all on public.tenant_custom_domains from anon, authenticated;
