-- The API reads and writes this column on every cart, but no migration created it: databases that are already
-- running got it by hand. There it changes nothing; a database built only from these files needs it.
alter table public.cart_items add column if not exists sauce_included_quantity integer;

comment on column public.cart_items.sauce_included_quantity is
  'Free sauce portions kept for this line. NULL: an older cart or a new line, set on its next change.';
