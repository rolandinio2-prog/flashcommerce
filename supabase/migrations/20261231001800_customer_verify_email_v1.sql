-- Buyer account: the first code proves the phone by SMS; the sign-up's address is confirmed with its own code,
-- and later codes go to that address (user decision, 2026-12-22). design/auth/PLAN.md.
alter table public.fastpay_phone_codes drop constraint fastpay_phone_codes_purpose_check;
alter table public.fastpay_phone_codes add constraint fastpay_phone_codes_purpose_check
  check (purpose in ('LOGIN', 'VERIFY_PHONE', 'VERIFY_EMAIL', 'CHANGE_PHONE', 'DELETE_ACCOUNT'));
