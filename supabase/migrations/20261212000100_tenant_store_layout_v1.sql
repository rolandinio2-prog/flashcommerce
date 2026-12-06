-- Web redesign W1: each business chooses how its store looks on a computer (design/web/PLAN.md).
-- VITRINA (dark cover with the star product and a photo grid) is the default; MOSTRADOR (full-width
-- photo, list and an always-visible order) and LIBRETA (category column, cards and the order on the
-- right) are the alternatives. Phones keep the same store whatever the choice.

alter table public.tenant_branding
  add column store_layout varchar(12) not null default 'VITRINA',
  add constraint tenant_branding_store_layout_check
    check (store_layout in ('VITRINA', 'MOSTRADOR', 'LIBRETA'));

-- Changing it is audited like the logo.
alter table public.branch_operations_audit drop constraint branch_operations_audit_action_check;
alter table public.branch_operations_audit add constraint branch_operations_audit_action_check
  check (action in ('SERVICES_UPDATED', 'PRODUCT_UPDATED', 'PRODUCT_CREATED', 'PRODUCT_DELETED',
                    'CATEGORY_CREATED', 'CATEGORY_UPDATED', 'PRODUCT_IMAGE_SET', 'LOGO_SET',
                    'PAYMENTS_UPDATED', 'STORE_LAYOUT_SET'));
