-- =========================================================
-- DELIVERY PROBLEMS V1 («Problema» de la App Repartidor)
--
-- El repartidor avisa que algo pasa con un pedido que ya lleva.
-- El aviso no cambia el pedido. Un envío tiene como máximo un
-- aviso abierto: avisar otra vez lo actualiza. Se cierra cuando
-- la tienda lo marca como resuelto o cuando el envío termina.
-- El envío es el del repartidor: con una flota externa, es la
-- copia que está en el negocio de esa flota.
-- =========================================================

create table public.delivery_problems (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  branch_id uuid not null,
  delivery_id uuid not null,
  driver_id uuid not null,
  reason varchar(20) not null,
  reported_at timestamptz not null default now(),
  resolved_at timestamptz,
  -- null cuando se cerró solo, porque el envío terminó.
  resolved_by uuid,
  constraint fk_delivery_problem_delivery foreign key (tenant_id, branch_id, delivery_id)
    references public.deliveries(tenant_id, branch_id, id) on delete cascade,
  constraint fk_delivery_problem_driver foreign key (tenant_id, driver_id)
    references public.delivery_drivers(tenant_id, id) on delete cascade,
  constraint chk_delivery_problem_reason check (reason in ('NO_ANSWER', 'ADDRESS', 'REFUSED', 'INCIDENT')),
  constraint chk_delivery_problem_resolved check (resolved_by is null or resolved_at is not null)
);

create unique index uq_delivery_problem_open on public.delivery_problems (delivery_id) where resolved_at is null;
create index delivery_problems_delivery_v1 on public.delivery_problems (delivery_id, reported_at);

alter table public.delivery_problems enable row level security;
revoke all on public.delivery_problems from public, anon, authenticated;

-- El envío terminó: su aviso ya no espera a nadie.
create or replace function public.delivery_problem_close_v1()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status and new.status not in ('PICKED_UP', 'EN_ROUTE', 'ARRIVED') then
    update public.delivery_problems set resolved_at = now()
     where delivery_id = new.id and resolved_at is null;
  end if;
  return null;
end $$;

create trigger trg_delivery_problem_close_v1
  after update of status on public.deliveries
  for each row execute function public.delivery_problem_close_v1();

revoke all on function public.delivery_problem_close_v1() from public, anon, authenticated;
