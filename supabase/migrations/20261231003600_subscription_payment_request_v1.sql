-- «Registrar pago» in the platform console: a retry after a lost response must not add another month.
-- The console sends the same request_id for the same panel; older rows and an older console leave it empty.
alter table public.tenant_subscription_payments add column request_id uuid;

create unique index tenant_subscription_payments_request_key
  on public.tenant_subscription_payments (tenant_id, request_id)
  where request_id is not null;
