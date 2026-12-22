-- Buyer account: the sign-in code can go by email (user decision, 2026-12-22: SMS to Bolivia costs about
-- US$0.22 each). The account is still the phone, but with an emailed code only the email is proven, so a
-- customer may have a verified email and a phone that nobody verified yet. Such a phone never takes over the
-- per-store PIN accounts of that number (store-account.service.ts).

alter table public.fastpay_customers add column email_verified_at timestamptz;

alter table public.fastpay_customers drop constraint fastpay_customers_active_check;
alter table public.fastpay_customers add constraint fastpay_customers_active_check check (
  status <> 'ACTIVE' or (
    btrim(coalesce(first_name, '')) <> '' and btrim(coalesce(last_name, '')) <> ''
    and phone_normalized is not null
    -- The phone or the email was proven with a code (or by Google or Apple).
    and (phone_verified_at is not null or (email is not null and email_verified_at is not null))
    and terms_version is not null and terms_accepted_at is not null
    and deleted_at is null
  )
);
alter table public.fastpay_customers add constraint fastpay_customers_email_verified_check
  check (email_verified_at is null or email is not null);

-- Where an emailed code went. It is part of the code's HMAC, so a code only works for that address.
alter table public.fastpay_phone_codes add column email varchar(254);
alter table public.fastpay_phone_codes drop constraint fastpay_phone_codes_channel_check;
alter table public.fastpay_phone_codes add constraint fastpay_phone_codes_channel_check
  check (channel in ('WHATSAPP', 'SMS', 'EMAIL'));
alter table public.fastpay_phone_codes add constraint fastpay_phone_codes_email_check
  check ((channel = 'EMAIL') = (email is not null));
create index idx_fastpay_phone_codes_email
  on public.fastpay_phone_codes (email, created_at desc) where email is not null;

-- A ticket from an emailed code proves that email, not the phone.
alter table public.fastpay_signup_tickets add column email varchar(254);
