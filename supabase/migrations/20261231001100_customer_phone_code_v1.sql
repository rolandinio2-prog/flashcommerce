-- Buyer account, stage 3 (design/auth/PLAN.md): the phone is proven with a one-time code. The API sends it
-- by WhatsApp (SMS as a fallback); here only its HMAC is kept, for two days, which the send limits need.

create table public.fastpay_phone_codes (
  id uuid primary key default gen_random_uuid(),
  phone_normalized varchar(15) not null,
  purpose varchar(16) not null,
  channel varchar(10) not null,
  code_hash char(64) not null,
  ip_key varchar(64) not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  sent_at timestamptz,
  failed_at timestamptz,
  -- Used, replaced by a newer code or cancelled by a lock: it no longer opens anything.
  closed_at timestamptz,
  constraint fastpay_phone_codes_phone_check check (phone_normalized ~ '^[67][0-9]{7}$'),
  constraint fastpay_phone_codes_purpose_check check (purpose in ('LOGIN', 'VERIFY_PHONE', 'CHANGE_PHONE', 'DELETE_ACCOUNT')),
  constraint fastpay_phone_codes_channel_check check (channel in ('WHATSAPP', 'SMS')),
  constraint fastpay_phone_codes_expiry_check check (expires_at > created_at)
);
create index idx_fastpay_phone_codes_phone on public.fastpay_phone_codes (phone_normalized, created_at desc);
create index idx_fastpay_phone_codes_ip on public.fastpay_phone_codes (ip_key, created_at desc);
create index idx_fastpay_phone_codes_created on public.fastpay_phone_codes (created_at);

-- Failed attempts belong to the phone, not to one code: asking for another code does not reset them.
create table public.fastpay_phone_locks (
  phone_normalized varchar(15) primary key,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now(),
  constraint fastpay_phone_locks_attempts_check check (failed_attempts between 0 and 5)
);

-- A phone already proven that still has to fill in «Completa tus datos».
create table public.fastpay_signup_tickets (
  token_hash char(64) primary key,
  phone_normalized varchar(15) not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  constraint fastpay_signup_tickets_phone_check check (phone_normalized ~ '^[67][0-9]{7}$')
);
create index idx_fastpay_signup_tickets_created on public.fastpay_signup_tickets (created_at);

-- A store account that belongs to a FastPay customer has no PIN.
alter table public.customer_accounts alter column pin_hash drop not null;

-- The store session opened from a FastPay session ends with it, whatever closes it.
alter table public.customer_sessions
  add column fastpay_session_id uuid references public.fastpay_customer_sessions(id) on delete cascade;
create index idx_customer_sessions_fastpay_session
  on public.customer_sessions (fastpay_session_id) where fastpay_session_id is not null;

create function public.close_store_sessions_v1() returns trigger language plpgsql set search_path = '' as $$
begin
  update public.customer_sessions set revoked_at = new.revoked_at
   where fastpay_session_id = new.id and revoked_at is null;
  return null;
end $$;
revoke all on function public.close_store_sessions_v1() from public, anon, authenticated;

create trigger trg_fastpay_customer_sessions_close_store
after update of revoked_at on public.fastpay_customer_sessions
for each row when (old.revoked_at is null and new.revoked_at is not null)
execute function public.close_store_sessions_v1();

-- Only the API reads these tables.
alter table public.fastpay_phone_codes enable row level security;
alter table public.fastpay_phone_locks enable row level security;
alter table public.fastpay_signup_tickets enable row level security;
revoke all on public.fastpay_phone_codes from anon, authenticated;
revoke all on public.fastpay_phone_locks from anon, authenticated;
revoke all on public.fastpay_signup_tickets from anon, authenticated;
