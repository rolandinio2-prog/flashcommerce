-- A store's own domain can stop working after it was verified (it expired, its DNS changed). The API opens every
-- ACTIVE one from time to time; while it does not answer, the links of the store use its subdomain.
-- The domain stays ACTIVE, so the store opens there again as soon as it works.
alter table public.tenant_custom_domains
  add column failed_checks smallint not null default 0,
  add column unreachable_since timestamptz;

comment on column public.tenant_custom_domains.unreachable_since is
  'Set after several failed checks in a row; links use the subdomain until the domain answers again.';
