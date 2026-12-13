-- LQ3 + A4: plan payments with QR also reach FastPay's BCP account, so the daily reconciliation
-- pairs them with statement lines too. Links and explanations may point to a plan payment.

alter table public.reconciliation_links
  add column tenant_plan_payment_id uuid unique references public.tenant_plan_payments (id) on delete cascade;
alter table public.reconciliation_links drop constraint reconciliation_links_one_target;
alter table public.reconciliation_links add constraint reconciliation_links_one_target
  check (num_nonnulls(order_payment_id, payout_item_id, tenant_plan_payment_id) = 1);

alter table public.reconciliation_explanations
  add column tenant_plan_payment_id uuid unique references public.tenant_plan_payments (id) on delete cascade;
alter table public.reconciliation_explanations drop constraint reconciliation_explanations_one_target;
alter table public.reconciliation_explanations add constraint reconciliation_explanations_one_target
  check (num_nonnulls(order_payment_id, payout_item_id, tenant_plan_payment_id, line_id) = 1);

-- The reconciliation reads plan payments by the day they were paid.
create index if not exists tenant_plan_payments_paid_idx on public.tenant_plan_payments (paid_at) where status = 'PAID';
