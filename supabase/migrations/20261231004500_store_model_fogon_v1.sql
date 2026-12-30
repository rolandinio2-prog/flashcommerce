-- Fogón (design/modelos/PLAN.md): a store model for restaurants. Like TARJETAS it also changes the phone, and
-- nobody gets it by default. Its texts and photos are edited in the same draft as the rest of the store.

alter table public.tenant_branding
  add column cover_title varchar(60),
  -- Up to three dishes shown first: [{"productId": "…", "fireImageId": "…" or null}].
  add column house_dishes jsonb,
  add column story_title varchar(80),
  add column story_text varchar(400),
  add column story_image_id uuid references public.catalog_images(id) on delete set null,
  add constraint tenant_branding_house_dishes_check
    check (house_dishes is null or case when jsonb_typeof(house_dishes) = 'array' then jsonb_array_length(house_dishes) between 1 and 3 else false end),
  drop constraint tenant_branding_store_layout_check,
  add constraint tenant_branding_store_layout_check
    check (store_layout in ('VITRINA', 'MOSTRADOR', 'LIBRETA', 'TARJETAS', 'FOGON'));
