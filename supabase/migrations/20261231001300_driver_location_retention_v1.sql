-- The API deletes the drivers' GPS samples after 90 days (DriverLocationRetentionService).
-- This index finds the oldest ones without reading the whole table.
create index if not exists idx_delivery_driver_locations_received_at
  on public.delivery_driver_locations (received_at);

comment on table public.delivery_driver_locations is
  'FlashDelivery driver GPS samples used for delivery tracking. Deleted 90 days after received_at.';
