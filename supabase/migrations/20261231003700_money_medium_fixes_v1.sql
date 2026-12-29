-- 1) Since when the API is asking the bank about this attempt (create or cancel its QR). It keeps two requests
--    from asking for the same QR at once, and lets the API ask outside the transaction. The API clears it when
--    the bank answers; a value older than 75 seconds (more than the longest bank timeout) is abandoned.
-- 2) The monthly commission counts a sale in the month it was paid, not the month it was ordered.
alter table public.order_payments add column provider_call_at timestamptz;

create index idx_order_payments_tenant_paid_at
  on public.order_payments (tenant_id, paid_at)
  where status = 'PAID';
