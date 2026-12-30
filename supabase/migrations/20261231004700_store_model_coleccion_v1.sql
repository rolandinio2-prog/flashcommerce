-- Colección (design/modelos/PLAN.md): a store model for any category, where a product's colour and size are chosen
-- on its card. Nobody gets it by default. Its texts and photos are edited in the same draft as the rest of the store.

alter table public.tenant_branding
  add column picks_title varchar(60),
  -- Up to eight products shown first: ["productId", …].
  add column picks jsonb,
  add column entries_title varchar(60),
  -- Up to three categories with a photo: [{"categoryId": "…", "imageId": "…" or null, "phrase": "…" or null}].
  add column entries jsonb,
  add column piece_title varchar(80),
  add column piece_text varchar(400),
  add column piece_image_id uuid references public.catalog_images(id) on delete set null,
  add constraint tenant_branding_picks_check
    check (picks is null or case when jsonb_typeof(picks) = 'array' then jsonb_array_length(picks) between 1 and 8 else false end),
  add constraint tenant_branding_entries_check
    check (entries is null or case when jsonb_typeof(entries) = 'array' then jsonb_array_length(entries) between 1 and 3 else false end),
  drop constraint tenant_branding_store_layout_check,
  add constraint tenant_branding_store_layout_check
    check (store_layout in ('VITRINA', 'MOSTRADOR', 'LIBRETA', 'TARJETAS', 'FOGON', 'COLECCION'));
