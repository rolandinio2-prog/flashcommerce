-- V7 (design/web/PLAN.md): a fourth store style, TARJETAS: a light cover and product cards with sizes
-- and colours. It is the only style that also changes the store on phones. Nobody gets it by default.

alter table public.tenant_branding
  drop constraint tenant_branding_store_layout_check,
  add constraint tenant_branding_store_layout_check
    check (store_layout in ('VITRINA', 'MOSTRADOR', 'LIBRETA', 'TARJETAS'));
