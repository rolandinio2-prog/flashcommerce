-- V1: clothing sizes and colours. A variant is a presentation (a child product with its own price and stock
-- per branch, already supported by cart, checkout and stock reservations) that also names its colour and size.
-- Products without these columns keep working exactly as before.

alter table public.products
  add column variant_color varchar(40),
  add column variant_color_hex varchar(7),
  add column variant_size varchar(20);

alter table public.products
  add constraint ck_products_variant_shape check (
    (variant_color is null and variant_size is null and variant_color_hex is null)
    or (presentation_parent_id is not null and variant_size is not null and length(trim(variant_size)) > 0
        and (variant_color is null or length(trim(variant_color)) > 0))
  ),
  add constraint ck_products_variant_color_hex check (
    variant_color_hex is null or (variant_color is not null and variant_color_hex ~ '^#[0-9A-Fa-f]{6}$')
  );

-- One child per colour and size of a garment (coalesce: garments with sizes only, no colour).
create unique index uq_products_variant
  on public.products (tenant_id, presentation_parent_id, coalesce(variant_color, ''), variant_size)
  where variant_size is not null;

-- Saving a garment's sizes and colours is audited like any other catalog change.
alter table public.branch_operations_audit drop constraint branch_operations_audit_action_check;
alter table public.branch_operations_audit add constraint branch_operations_audit_action_check
  check (action in ('SERVICES_UPDATED', 'PRODUCT_UPDATED', 'PRODUCT_CREATED', 'PRODUCT_DELETED',
                    'CATEGORY_CREATED', 'CATEGORY_UPDATED', 'PRODUCT_IMAGE_SET', 'LOGO_SET',
                    'PAYMENTS_UPDATED', 'STORE_LAYOUT_SET', 'STORE_PUBLISHED', 'PRODUCT_VARIANTS_SAVED'));
