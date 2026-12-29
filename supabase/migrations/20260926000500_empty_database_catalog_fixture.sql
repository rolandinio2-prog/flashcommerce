-- Only for building a database from nothing (local, CI, a new environment).
-- The next four migrations (20260926010000 to 20260926040000) changed the catalog of the pilot store and stop
-- when it is missing, so they could never run on an empty database. They are already applied and are not edited:
-- this creates the few products they look for, and 20260926040500 deletes them again.
-- It does nothing on a database that has any business or that already ran those migrations.
do $$
declare
  t uuid;
  b uuid;
  c uuid;
begin
  if exists (select 1 from public.tenants)
     or exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'products' and column_name = 'presentation_parent_id')
  then
    return;
  end if;

  insert into public.tenants (code, name, slug)
    values ('POLLO001', 'Migration fixture', 'migration-fixture-20260926') returning id into t;
  insert into public.branches (tenant_id, code, name, slug)
    values (t, 'SUC001', 'Migration fixture', 'migration-fixture') returning id into b;
  insert into public.product_categories (tenant_id, name, slug)
    values (t, 'Migration fixture', 'migration-fixture') returning id into c;

  with p as (
    insert into public.products (tenant_id, category_id, sku, name)
    values (t, c, 'POL-BROASTER', 'Pollo Broaster'),
           (t, c, 'POL-ESPIEDO', 'Pollo al Espiedo'),
           (t, c, 'POL-PARRILLA', 'Pollo a la Parrilla'),
           (t, c, 'GUAR-ARROZ', 'Arroz'),
           (t, c, 'GUAR-PAPAS', 'Papas')
    returning id, sku
  )
  insert into public.branch_products (tenant_id, branch_id, product_id, price)
    select t, b, p.id, case p.sku when 'GUAR-ARROZ' then 10 when 'GUAR-PAPAS' then 15 else 21 end from p;
end $$;
