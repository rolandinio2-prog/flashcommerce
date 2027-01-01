-- Escaparate (design/modelos/PLAN.md): a store model for any category, with one row of products that changes with
-- its tabs. Nobody gets it by default. Its first tab reuses `picks`, the products the business already chose.

alter table public.tenant_branding
  -- A line above the store. Its link opens a category or, without one, the row of products.
  add column notice_text varchar(80),
  add column notice_link varchar(30),
  add column notice_category_id uuid references public.product_categories(id) on delete set null,
  add column showcase_title varchar(60),
  -- Up to four short phrases: ["…", …].
  add column phrases jsonb,
  add column videos_title varchar(60),
  add constraint tenant_branding_phrases_check
    check (phrases is null or case when jsonb_typeof(phrases) = 'array' then jsonb_array_length(phrases) between 1 and 4 else false end),
  drop constraint tenant_branding_store_layout_check,
  add constraint tenant_branding_store_layout_check
    check (store_layout in ('VITRINA', 'MOSTRADOR', 'LIBRETA', 'TARJETAS', 'FOGON', 'COLECCION', 'ESCAPARATE'));
