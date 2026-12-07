-- P3 «Tienda» (design/platform/PLAN.md): the business customizes how its store looks, with a draft and
-- a «Publicar cambios» step. The published values live in columns (read by the public store); the
-- pending ones live in `draft` until they are published or discarded. Logo and layout keep their
-- columns and now also go through the draft.

alter table public.tenant_branding
  add column brand_color varchar(7),
  add column cover_image_id uuid references public.catalog_images(id) on delete set null,
  add column welcome_message varchar(120),
  add column visible_hours varchar(160),
  add column whatsapp varchar(20),
  add column instagram varchar(40),
  add column facebook varchar(120),
  add column draft jsonb not null default '{}'::jsonb,
  add column published_at timestamptz,
  add constraint tenant_branding_brand_color_check check (brand_color is null or brand_color ~ '^#[0-9A-F]{6}$'),
  add constraint tenant_branding_draft_check check (jsonb_typeof(draft) = 'object');

-- Publishing is audited with the other store settings.
alter table public.branch_operations_audit drop constraint branch_operations_audit_action_check;
alter table public.branch_operations_audit add constraint branch_operations_audit_action_check
  check (action in ('SERVICES_UPDATED', 'PRODUCT_UPDATED', 'PRODUCT_CREATED', 'PRODUCT_DELETED',
                    'CATEGORY_CREATED', 'CATEGORY_UPDATED', 'PRODUCT_IMAGE_SET', 'LOGO_SET',
                    'PAYMENTS_UPDATED', 'STORE_LAYOUT_SET', 'STORE_PUBLISHED'));
