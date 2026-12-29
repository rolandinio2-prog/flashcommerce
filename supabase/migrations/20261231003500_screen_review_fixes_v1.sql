-- 1) Choosing white or chaufa rice was decided by the category's slug («pollos»), so any business with a
--    category of that name had to ask for it. Now each category says so. The categories that already ask
--    for it keep doing it; a new one starts without it.
alter table public.product_categories
  add column requires_rice boolean not null default false;

update public.product_categories set requires_rice = true where slug = 'pollos';

-- 2) Confirmed QR payments that no order could take (a second payment of the same order). The daily
--    reconciliation reads them by day.
create index payment_events_unapplied_idx on public.payment_events (received_at)
  where event_type = 'PAYMENT_UNAPPLIED';
