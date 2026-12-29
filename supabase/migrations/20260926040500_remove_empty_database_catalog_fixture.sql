-- Deletes what 20260926000500 created on an empty database. A real store never has this slug, so on any other
-- database it deletes nothing.
delete from public.tenants where code = 'POLLO001' and slug = 'migration-fixture-20260926';
