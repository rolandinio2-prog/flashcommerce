-- A courier request sent again (lost connection, double click) must not send a second driver nor collect the
-- cash twice: the form sends one key per request and the branch keeps it once.
alter table public.deliveries add column request_key uuid;
create unique index uq_deliveries_request_key on public.deliveries (tenant_id, branch_id, request_key)
  where request_key is not null;
comment on column public.deliveries.request_key is
  'Courier request: key chosen by the form, the same one when the request is retried.';
