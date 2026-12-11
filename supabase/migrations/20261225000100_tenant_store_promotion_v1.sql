-- T2 «Personaliza tu tienda» (design/marketplace/PLAN.md): one store promotion with an end time,
-- edited in the same draft and published with «Publicar cambios». The store shows it until it ends.

alter table public.tenant_branding
  add column promo_text varchar(80),
  add column promo_ends_at timestamptz,
  add constraint tenant_branding_promo_check check ((promo_text is null) = (promo_ends_at is null));
