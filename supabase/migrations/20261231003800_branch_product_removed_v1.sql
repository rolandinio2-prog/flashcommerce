-- A size or colour removed in one branch stays on sale in the others: the removal belongs to the branch, not to
-- the product. The row stays because orders and stock reservations point to it.
alter table public.branch_products add column if not exists removed_at timestamptz;

comment on column public.branch_products.removed_at is
  'The branch took this size or colour out of its table. NULL: the branch has it, on sale or not.';

-- Until now a removal switched the product off everywhere and zeroed only the branch that asked for it.
-- That branch keeps its removal if another one brings the size back.
update public.branch_products bp
   set removed_at = p.updated_at
  from public.products p
 where p.tenant_id = bp.tenant_id and p.id = bp.product_id
   and p.variant_size is not null and not p.active
   and not bp.is_available and bp.available_quantity = 0 and bp.removed_at is null;
