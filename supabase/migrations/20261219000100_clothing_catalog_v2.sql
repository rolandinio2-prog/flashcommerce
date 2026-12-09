-- V2 clothing catalog: up to 6 photos per product (each may be tied to a colour of the garment) and a
-- size guide per category that the store shows on every garment of that category.

create table public.product_photos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  image_id uuid not null references public.catalog_images (id) on delete cascade,
  sort_order integer not null,
  -- A colour name of the garment (products.variant_color of its children); null = every colour.
  variant_color varchar(40),
  created_at timestamptz not null default now(),
  constraint uq_product_photos_order unique (product_id, sort_order),
  constraint product_photos_order_check check (sort_order between 0 and 5)
);
create index idx_product_photos_tenant on public.product_photos (tenant_id, product_id);

create table public.category_size_guides (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  category_id uuid not null references public.product_categories (id) on delete cascade,
  -- Measure names, e.g. {Cintura,Cadera,Largo}; rows: [{"size":"38","values":[72,98,101]}], in cm.
  measures text[] not null,
  rows jsonb not null,
  updated_by_staff_user_id uuid,
  updated_at timestamptz not null default now(),
  constraint category_size_guides_pkey primary key (tenant_id, category_id),
  constraint category_size_guides_measures_check check (cardinality(measures) between 1 and 6),
  constraint category_size_guides_rows_check check (jsonb_typeof(rows) = 'array' and jsonb_array_length(rows) between 1 and 30)
);

alter table public.product_photos enable row level security;
alter table public.category_size_guides enable row level security;
revoke all on public.product_photos from anon, authenticated;
revoke all on public.category_size_guides from anon, authenticated;

alter table public.branch_operations_audit drop constraint branch_operations_audit_action_check;
alter table public.branch_operations_audit add constraint branch_operations_audit_action_check
  check (action in ('SERVICES_UPDATED', 'PRODUCT_UPDATED', 'PRODUCT_CREATED', 'PRODUCT_DELETED',
                    'CATEGORY_CREATED', 'CATEGORY_UPDATED', 'PRODUCT_IMAGE_SET', 'LOGO_SET',
                    'PAYMENTS_UPDATED', 'STORE_LAYOUT_SET', 'STORE_PUBLISHED', 'PRODUCT_VARIANTS_SAVED',
                    'PRODUCT_PHOTOS_SAVED', 'SIZE_GUIDE_SAVED'));
