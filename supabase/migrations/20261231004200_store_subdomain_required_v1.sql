-- Every store has its own address: a business that sells (product COMMERCE) always has a subdomain,
-- even with its own domain, which is the main address while the subdomain stays as the fallback.
-- A delivery company (DELIVERY without COMMERCE) has no store, so it may have none.
-- An address a store leaves stays reserved for it, so its printed QR codes never open another business.

create table public.store_retired_subdomains (
  subdomain varchar(40) primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  retired_at timestamptz not null default now()
);
create index idx_store_retired_subdomains_tenant on public.store_retired_subdomains (tenant_id);
alter table public.store_retired_subdomains enable row level security;
revoke all on public.store_retired_subdomains from anon, authenticated;

-- Runs after the unique index on tenants let the row in: a store that takes an address at the same moment
-- another one leaves it waits there, and then sees it reserved here.
create function public.keep_retired_subdomain() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.store_subdomain is not null then
    if exists (select 1 from public.store_retired_subdomains
                where subdomain = new.store_subdomain and tenant_id <> new.id) then
      raise exception 'Subdomain reserved by another store'
        using errcode = 'unique_violation', constraint = 'uq_tenants_store_subdomain';
    end if;
    delete from public.store_retired_subdomains where subdomain = new.store_subdomain;
  end if;
  if tg_op = 'UPDATE' and old.store_subdomain is not null
     and old.store_subdomain is distinct from new.store_subdomain then
    insert into public.store_retired_subdomains (subdomain, tenant_id) values (old.store_subdomain, new.id);
  end if;
  return null;
end $$;
create trigger trg_tenants_keep_retired_subdomain
  after insert or update of store_subdomain on public.tenants
  for each row execute function public.keep_retired_subdomain();

-- Stores without an address get one from their code; a reserved or used name gets a suffix.
with missing as (
  select t.id,
         left(trim(both '-' from regexp_replace(lower(t.code), '[^a-z0-9]+', '-', 'g')), 32) as base
    from public.tenants t
    join public.tenant_products p on p.tenant_id = t.id and p.product = 'COMMERCE' and p.status = 'ACTIVE'
   where t.store_subdomain is null
), named as (
  select id, trim(both '-' from base) as base, row_number() over (partition by base order by id) as n from missing
)
update public.tenants t
   set store_subdomain = case
         when n.n = 1 and n.base <> '' and n.base !~ '-staging$'
          and not exists (select 1 from public.tenants o where o.store_subdomain = n.base)
          -- Same names as RESERVED_SUBDOMAINS in apps/api/src/platform/store-domains.ts.
          and n.base <> all (array['app','ops','admin','api','driver','drivers','q','realtime','staging','staging-driver',
            'www','mail','smtp','ftp','cdn','static','assets','media','img','images','platform','consola','console','panel',
            'soporte','support','help','ayuda','status','blog','docs','dev','test','demo','beta','preview','auth','login',
            'account','cuenta','pagos','payments','pay','qr','bcp','fastpay','flashcommerce','delivery','live','tienda',
            'store','shop','menu','tracking','seguimiento','kong','supabase'])
         then n.base
         else trim(leading '-' from n.base || '-' || substr(md5(t.id::text), 1, 6)) end,
       updated_at = now()
  from named n where n.id = t.id;

-- Checked at the end of the transaction, so a business and its products can be written in any order.
create function public.require_store_subdomain() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_tenant uuid := case when tg_table_name = 'tenants' then (to_jsonb(new) ->> 'id')::uuid
                        else (to_jsonb(new) ->> 'tenant_id')::uuid end;
begin
  if exists (select 1 from public.tenants t
               join public.tenant_products p on p.tenant_id = t.id and p.product = 'COMMERCE' and p.status = 'ACTIVE'
              where t.id = v_tenant and t.store_subdomain is null) then
    raise exception 'A store needs a subdomain'
      using errcode = 'check_violation', constraint = 'tenants_store_subdomain_required';
  end if;
  return null;
end $$;
create constraint trigger trg_tenants_require_subdomain
  after update of store_subdomain on public.tenants
  deferrable initially deferred for each row execute function public.require_store_subdomain();
create constraint trigger trg_tenant_products_require_subdomain
  after insert or update of status on public.tenant_products
  deferrable initially deferred for each row execute function public.require_store_subdomain();
