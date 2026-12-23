-- Store contacts (design/crm/PLAN.md, stage 1).
-- A store's contacts are the people who ordered from it plus the ones it added by hand.
-- Orders are read live; this table only keeps what the store adds: manual contacts, tags and a note.
-- Promotion consent is not here: it arrives with stage 2.

create table public.fastpay_store_contacts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  -- Bolivian mobile, 8 digits, the same form as fastpay_customers.phone_normalized.
  phone varchar(8) not null check (phone ~ '^[67][0-9]{7}$'),
  first_name varchar(60),
  last_name varchar(60),
  email varchar(254),
  note varchar(500),
  tags text[] not null default '{}' check (cardinality(tags) <= 10),
  -- MANUAL: the store added the person. ORDER: the person ordered and the store added a tag or a note.
  source varchar(10) not null check (source in ('MANUAL', 'ORDER')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, phone)
);

alter table public.fastpay_store_contacts enable row level security;
revoke all on public.fastpay_store_contacts from anon, authenticated;
