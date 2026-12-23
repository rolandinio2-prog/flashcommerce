-- Store promotions by WhatsApp (design/crm/PLAN.md, stage 2).
-- Per-store consent, campaigns, one row per message, and the monthly quota of each plan.

alter table public.platform_plans add column promo_quota integer not null default 0 check (promo_quota >= 0);
update public.platform_plans set promo_quota = case code when 'TIENDA' then 100 when 'TIENDA_ENVIOS' then 250 when 'COMPLETO' then 500 else 0 end;

-- Who allowed which store to send them promotions, when, from where and with what text.
create table public.fastpay_promo_consents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  phone varchar(8) not null check (phone ~ '^[67][0-9]{7}$'),
  source varchar(10) not null check (source in ('CHECKOUT', 'ACCOUNT')),
  consent_text varchar(300) not null,
  order_id uuid references public.orders(id) on delete set null,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_source varchar(10) check (revoked_source in ('BAJA', 'ACCOUNT', 'DELETED')),
  check ((revoked_at is null) = (revoked_source is null))
);
create unique index fastpay_promo_consents_active_uq
  on public.fastpay_promo_consents (tenant_id, phone) where revoked_at is null;
create index fastpay_promo_consents_phone_idx on public.fastpay_promo_consents (phone);

create table public.fastpay_promo_campaigns (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  created_by uuid,
  template varchar(12) not null check (template in ('TEXT_PROMO', 'COME_BACK')),
  body varchar(120),
  audience varchar(12) not null check (audience in ('ALL', 'INACTIVE_60', 'TAG')),
  audience_tag varchar(30),
  -- The month whose quota this send uses (America/La_Paz), fixed when it is created.
  quota_month date not null,
  scheduled_for timestamptz,
  status varchar(10) not null default 'SCHEDULED' check (status in ('SCHEDULED', 'SENDING', 'SENT')),
  recipients integer not null check (recipients > 0),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  check ((template = 'TEXT_PROMO') = (body is not null)),
  check ((audience = 'TAG') = (audience_tag is not null))
);
create index fastpay_promo_campaigns_tenant_idx on public.fastpay_promo_campaigns (tenant_id, created_at desc);
create index fastpay_promo_campaigns_due_idx on public.fastpay_promo_campaigns (scheduled_for) where status in ('SCHEDULED', 'SENDING');

-- QUEUED reserves quota. FAILED and SKIPPED (consent withdrawn before sending) do not count.
create table public.fastpay_promo_messages (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.fastpay_promo_campaigns(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  phone varchar(8) not null,
  status varchar(10) not null default 'QUEUED' check (status in ('QUEUED', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'SKIPPED')),
  -- Provider's message id, to match delivery statuses from the webhook.
  provider_id varchar(128) unique,
  error_code varchar(40),
  sent_at timestamptz,
  updated_at timestamptz not null default now()
);
create index fastpay_promo_messages_campaign_idx on public.fastpay_promo_messages (campaign_id, status);
create index fastpay_promo_messages_phone_idx on public.fastpay_promo_messages (phone, sent_at desc);

alter table public.fastpay_promo_consents enable row level security;
alter table public.fastpay_promo_campaigns enable row level security;
alter table public.fastpay_promo_messages enable row level security;
revoke all on public.fastpay_promo_consents from anon, authenticated;
revoke all on public.fastpay_promo_campaigns from anon, authenticated;
revoke all on public.fastpay_promo_messages from anon, authenticated;
