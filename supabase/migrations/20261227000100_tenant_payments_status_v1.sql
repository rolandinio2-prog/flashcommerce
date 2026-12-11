-- A2 self-signup: payout verification state of each store.
-- NONE = not requested, PENDING = sent for review, CORRECTION = operator asked for a fix,
-- VERIFIED = can collect with QR and appears in the marketplace.
-- Existing stores were onboarded by the operator, so they start VERIFIED; self-signup stores start NONE.
alter table public.tenants
  add column if not exists payments_status varchar(12) not null default 'VERIFIED'
    check (payments_status in ('NONE','PENDING','CORRECTION','VERIFIED'));
