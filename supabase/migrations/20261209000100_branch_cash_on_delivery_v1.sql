-- Store orders can be paid in cash on delivery (the driver collects it), per branch.
-- Off by default: each business turns it on in its branch configuration. Courier requests keep
-- their own cash-to-collect flow and do not depend on this switch.

alter table public.branches
  add column cash_on_delivery_enabled boolean not null default false;

-- Turning it on or off is audited like the other branch configuration changes.
alter table public.branch_operations_audit drop constraint branch_operations_audit_action_check;
alter table public.branch_operations_audit add constraint branch_operations_audit_action_check
  check (action in ('SERVICES_UPDATED', 'PRODUCT_UPDATED', 'PRODUCT_CREATED', 'PRODUCT_DELETED',
                    'CATEGORY_CREATED', 'CATEGORY_UPDATED', 'PRODUCT_IMAGE_SET', 'LOGO_SET',
                    'PAYMENTS_UPDATED'));
