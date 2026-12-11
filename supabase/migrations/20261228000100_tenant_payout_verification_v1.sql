-- A3 self-signup: «Activa tus cobros». Who collects (person with CI or company with NIT), the ID photos
-- and the operator's review. The bank account stays in tenant_bank_accounts (LQ1).
-- The photos are private: only the store's ADMIN and the platform operators read them, through the API.
create table public.tenant_payout_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  content_type varchar(40) not null,
  byte_size integer not null check (byte_size > 0 and byte_size <= 5242880),
  sha256 char(64) not null,
  bytes bytea not null,
  created_by_staff_user_id uuid,
  created_at timestamptz not null default now()
);
create index tenant_payout_documents_tenant_idx on public.tenant_payout_documents (tenant_id);

create table public.tenant_payout_verifications (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  holder_kind varchar(8) not null check (holder_kind in ('PERSON','COMPANY')),
  holder_name varchar(120) not null,
  document_number varchar(20) not null check (document_number ~ '^[0-9A-Z-]{4,20}$'),
  document_issued_in varchar(20),
  legal_rep_name varchar(120),
  front_document_id uuid not null references public.tenant_payout_documents (id),
  back_document_id uuid not null references public.tenant_payout_documents (id),
  submitted_at timestamptz not null default now(),
  correction_field varchar(20) check (correction_field in ('DOCUMENT','FRONT_PHOTO','BACK_PHOTO','BANK_ACCOUNT','HOLDER')),
  correction_reason varchar(300),
  reviewed_by_platform_user_id uuid references public.platform_users (id) on delete set null,
  reviewed_at timestamptz,
  updated_by_staff_user_id uuid,
  updated_at timestamptz not null default now(),
  constraint tenant_payout_verifications_person_check
    check (holder_kind = 'COMPANY' or document_issued_in is not null)
);

alter table public.tenant_payout_documents enable row level security;
alter table public.tenant_payout_verifications enable row level security;
