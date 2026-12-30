-- "It does not answer" and "it points elsewhere" are not the same: the first can be a failure of our own network.
-- Links leave the domain in both cases, but the API stops trusting it only when the provider says it is lost.
alter table public.tenant_custom_domains add column lost_since timestamptz;

update public.tenant_custom_domains set lost_since = unreachable_since where unreachable_since is not null;

comment on column public.tenant_custom_domains.lost_since is
  'Set while the provider says that the domain does not point to the platform; the API does not trust it meanwhile.';
