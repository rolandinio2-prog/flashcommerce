-- FastPay Envíos E6 (design/envios/PLAN.md «E6, planes y alta de una empresa de envíos»).
-- Fleet plans: a fixed monthly price by fleet size. A plan's max_drivers caps active drivers plus
-- pending invitations; store plans have no cap. A signup can create a fleet (kind FLEET): no store
-- address, a base branch, and the DELIVERY product only.

alter table public.platform_plans drop constraint platform_plans_code_check;
alter table public.platform_plans add constraint platform_plans_code_check
  check (code in ('TIENDA', 'TIENDA_ENVIOS', 'COMPLETO', 'FLOTA_CHICA', 'FLOTA_MEDIANA', 'FLOTA_GRANDE'));
alter table public.platform_plans add column kind varchar(8) not null default 'STORE';
alter table public.platform_plans add column max_drivers integer;
alter table public.platform_plans add constraint platform_plans_kind_check check (kind in ('STORE', 'FLEET'));
alter table public.platform_plans add constraint platform_plans_max_drivers_check
  check (max_drivers is null or max_drivers > 0);

insert into public.platform_plans (code, name, description, products, monthly_price, sort, kind, max_drivers) values
  ('FLOTA_CHICA', 'Flota chica', 'Hasta 5 repartidores.', array['DELIVERY'], 200, 11, 'FLEET', 5),
  ('FLOTA_MEDIANA', 'Flota mediana', 'Hasta 20 repartidores.', array['DELIVERY'], 450, 12, 'FLEET', 20),
  ('FLOTA_GRANDE', 'Flota grande', 'Hasta 60 repartidores.', array['DELIVERY'], 900, 13, 'FLEET', 60)
on conflict (code) do nothing;

alter table public.seller_signups add column kind varchar(8) not null default 'STORE';
alter table public.seller_signups add column base_address varchar(200);
alter table public.seller_signups add constraint seller_signups_kind_check check (kind in ('STORE', 'FLEET'));

-- Drivers a business has against its plan: active drivers plus pending invitations, and the plan's cap.
create or replace function public.tenant_driver_room_v1(p_tenant uuid)
returns table (max_drivers integer, used integer, plan_name text)
language sql stable security definer set search_path = public as $$
  select pp.max_drivers,
         ((select count(*) from public.delivery_drivers d where d.tenant_id = p_tenant and d.status = 'ACTIVE')
          + (select count(*) from public.delivery_driver_invitations i
              where i.tenant_id = p_tenant and i.status = 'PENDING'))::int,
         pp.name::text
    from public.tenant_subscriptions ts
    left join public.platform_plans pp on pp.code = ts.plan_code
   where ts.tenant_id = p_tenant
$$;
revoke all on function public.tenant_driver_room_v1(uuid) from public, anon, authenticated;
