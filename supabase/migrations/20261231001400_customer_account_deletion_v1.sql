-- Buyer account, stage 6 (design/auth/PLAN.md): deleting the account. Apple asks to revoke its permission too.
-- That call can fail, so its encrypted token waits here, with nothing that says whose it was, until Apple accepts.
create table public.fastpay_apple_revocations (
  id uuid primary key default gen_random_uuid(),
  -- Apple only revokes a token for the client that got it (the web today, the app later).
  client_id varchar(255) not null,
  refresh_token_enc text not null,
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index idx_fastpay_apple_revocations_next on public.fastpay_apple_revocations (next_attempt_at);

-- Only the API reads this table.
alter table public.fastpay_apple_revocations enable row level security;
revoke all on public.fastpay_apple_revocations from anon, authenticated;
