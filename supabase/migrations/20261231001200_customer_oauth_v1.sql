-- Buyer account, stage 4 (design/auth/PLAN.md): sign in with Google and Apple on the web.

-- A trip to the provider: who started it (binding cookie), what to check when it comes back, used once.
create table public.fastpay_oauth_requests (
  state_hash char(64) primary key,
  binding_hash char(64) not null,
  provider varchar(10) not null,
  nonce varchar(64) not null,
  code_verifier varchar(128) not null,
  origin varchar(300) not null,
  next_path varchar(500) not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  constraint fastpay_oauth_requests_provider_check check (provider in ('GOOGLE', 'APPLE'))
);
create index idx_fastpay_oauth_requests_created on public.fastpay_oauth_requests (created_at);

-- Someone the provider identified who has no FastPay account yet: «Completa tus datos», the code to their
-- phone and, when that phone already has an account, «Unir con tu cuenta». Apart from
-- fastpay_signup_tickets, whose phone is always proven.
create table public.fastpay_oauth_tickets (
  token_hash char(64) primary key,
  provider varchar(10) not null,
  subject varchar(255) not null,
  email varchar(254),
  first_name varchar(60),
  last_name varchar(60),
  refresh_token_enc text,
  -- What the buyer wrote; the phone counts only with phone_verified_at.
  form_first_name varchar(60),
  form_last_name varchar(60),
  form_email varchar(254),
  marketing boolean not null default false,
  terms_version varchar(20),
  phone_normalized varchar(15),
  phone_verified_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  constraint fastpay_oauth_tickets_provider_check check (provider in ('GOOGLE', 'APPLE')),
  constraint fastpay_oauth_tickets_phone_check check (phone_normalized is null or phone_normalized ~ '^[67][0-9]{7}$'),
  constraint fastpay_oauth_tickets_verified_check check (phone_verified_at is null or phone_normalized is not null)
);
create index idx_fastpay_oauth_tickets_created on public.fastpay_oauth_tickets (created_at);

-- Apple's token, encrypted: it is needed to revoke the access when the account is deleted.
alter table public.fastpay_customer_identities add column refresh_token_enc text;

-- Only the API reads these tables.
alter table public.fastpay_oauth_requests enable row level security;
alter table public.fastpay_oauth_tickets enable row level security;
revoke all on public.fastpay_oauth_requests from anon, authenticated;
revoke all on public.fastpay_oauth_tickets from anon, authenticated;
