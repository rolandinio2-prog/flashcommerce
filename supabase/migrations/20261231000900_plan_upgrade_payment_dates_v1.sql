-- V6: moving up to a pricier plan pays the difference for the days left of the month already paid, so its
-- payment (months = 0) leaves paid_until where it was. The old check asked every payment to move the date
-- forward and refused it: the QR was paid but the plan was never activated.
alter table public.tenant_subscription_payments
  drop constraint tenant_subscription_payments_dates_check;
alter table public.tenant_subscription_payments
  add constraint tenant_subscription_payments_dates_check check (
    (months = 0 and paid_until_after = paid_until_before)
    or (months > 0 and paid_until_after > paid_until_before)
  );
