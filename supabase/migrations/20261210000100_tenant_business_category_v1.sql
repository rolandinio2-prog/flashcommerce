-- Etapa 3 (customer app as a marketplace): each business has a category (rubro) so the store directory
-- can be filtered. Set by the platform operator in the platform console; existing businesses start as
-- OTROS, except the restaurant pilot.

alter table public.tenants
  add column business_category varchar(20) not null default 'OTROS',
  add constraint tenants_business_category_check
    check (business_category in ('COMIDA', 'MERCADO', 'FARMACIA', 'ROPA', 'TECNOLOGIA', 'HOGAR', 'BELLEZA', 'OTROS'));

update public.tenants set business_category = 'COMIDA' where code = 'POLLO001';
