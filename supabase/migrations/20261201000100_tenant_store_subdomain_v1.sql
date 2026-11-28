-- R4d: each business can have its own store address, <subdomain>.fastpay.com.bo
-- (staging: <subdomain>-staging.fastpay.com.bo). Assigned by a platform operator; reserved names are
-- refused by the API. Null means the business only has /menu/<CODE>/<BRANCH>.

alter table public.tenants
  add column store_subdomain varchar(40),
  add constraint tenants_store_subdomain_format_check check (
    store_subdomain is null
    or (store_subdomain ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'
        and store_subdomain !~ '--'
        and store_subdomain !~ '-staging$')
  );
create unique index uq_tenants_store_subdomain on public.tenants (store_subdomain) where store_subdomain is not null;
