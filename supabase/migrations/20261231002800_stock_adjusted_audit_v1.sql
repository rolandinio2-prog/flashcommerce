-- «Ajustar stock» (I1 Inventario) writes its audit row as STOCK_ADJUSTED.
alter table public.branch_operations_audit drop constraint branch_operations_audit_action_check;
alter table public.branch_operations_audit add constraint branch_operations_audit_action_check
  check (action in ('SERVICES_UPDATED', 'PRODUCT_UPDATED', 'PRODUCT_CREATED', 'PRODUCT_DELETED',
                    'CATEGORY_CREATED', 'CATEGORY_UPDATED', 'PRODUCT_IMAGE_SET', 'LOGO_SET',
                    'PAYMENTS_UPDATED', 'STORE_LAYOUT_SET', 'STORE_PUBLISHED', 'PRODUCT_VARIANTS_SAVED',
                    'PRODUCT_PHOTOS_SAVED', 'SIZE_GUIDE_SAVED', 'STOCK_ADJUSTED'));
