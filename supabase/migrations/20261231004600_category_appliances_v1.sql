-- Electrodomésticos becomes a business category of its own. No business changes category: the operator moves
-- each one from the platform console.

alter table public.tenants
  drop constraint tenants_business_category_check,
  add constraint tenants_business_category_check
    check (business_category in ('COMIDA', 'MERCADO', 'FARMACIA', 'ROPA', 'TECNOLOGIA', 'ELECTRODOMESTICOS', 'HOGAR', 'BELLEZA', 'OTROS'));
