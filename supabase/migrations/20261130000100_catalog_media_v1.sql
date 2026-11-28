-- R4c: a new business can set up its own catalog: product photos and its logo.
-- Images are stored in the database (small, resized in the browser before upload) and served by the API
-- at /api/v1/catalog/images/<id>, so no external storage is needed. Categories already exist as
-- product_categories; R4c only adds the API to manage them.

create table public.catalog_images (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  content_type varchar(20) not null,
  byte_size integer not null,
  sha256 char(64) not null,
  bytes bytea not null,
  created_by_staff_user_id uuid,
  created_at timestamptz not null default now(),
  constraint catalog_images_type_check check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  constraint catalog_images_size_check check (byte_size between 1 and 512000 and byte_size = octet_length(bytes))
);
create index idx_catalog_images_tenant on public.catalog_images (tenant_id, created_at desc);

create table public.tenant_branding (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  logo_image_id uuid references public.catalog_images(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Catalog setup actions are audited with the existing branch configuration actions.
alter table public.branch_operations_audit drop constraint branch_operations_audit_action_check;
alter table public.branch_operations_audit add constraint branch_operations_audit_action_check
  check (action in ('SERVICES_UPDATED', 'PRODUCT_UPDATED', 'PRODUCT_CREATED', 'PRODUCT_DELETED',
                    'CATEGORY_CREATED', 'CATEGORY_UPDATED', 'PRODUCT_IMAGE_SET', 'LOGO_SET'));

alter table public.catalog_images enable row level security;
alter table public.tenant_branding enable row level security;
revoke all on public.catalog_images, public.tenant_branding from anon, authenticated;
