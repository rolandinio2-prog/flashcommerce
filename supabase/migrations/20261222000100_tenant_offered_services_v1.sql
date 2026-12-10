-- P5: what each business offers its customers, chosen on the platform when it is created.
-- null keeps the rule by business category, so existing businesses do not change:
-- COMIDA offers everything; any other category offers pickup, delivery and shipping, never tables or reservations.
alter table public.tenants
  add column if not exists offered_services text[];

alter table public.tenants
  drop constraint if exists tenants_offered_services_valid;

alter table public.tenants
  add constraint tenants_offered_services_valid check (
    offered_services is null
    or offered_services <@ array['TAKEAWAY', 'DELIVERY', 'SHIPPING', 'DINE_IN', 'RESERVATIONS']::text[]
  );

comment on column public.tenants.offered_services is
  'P5: services the business offers (TAKEAWAY, DELIVERY, SHIPPING, DINE_IN, RESERVATIONS). null = default for business_category.';
