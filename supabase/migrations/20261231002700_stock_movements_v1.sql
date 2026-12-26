-- =========================================================
-- STOCK MOVEMENTS V1
--
-- Historial de cada cambio en branch_products.available_quantity
-- de un producto que controla inventario:
--   ORDER           un pedido apartó unidades (tienda o Caja)
--   ORDER_RETURNED  un pedido cancelado devolvió sus unidades
--   HOLD_EXPIRED    un pedido no se pagó a tiempo y devolvió sus unidades
--   ORDER_RETAKEN   un pedido vencido se pagó después y volvió a tomar unidades
--   INITIAL         stock con el que se creó el producto
--   RECEIVED        entró mercadería (suma)
--   COUNT           se corrigió el conteo (reemplaza)
--   LOSS            merma o daño (resta)
--   UNTRACKED       se dejó de controlar el stock
--   VARIANTS        se guardó la tabla «Tallas y colores»
--
-- Los movimientos de pedidos los escribe un trigger sobre
-- stock_reservations: las funciones stock_* actualizan
-- branch_products antes de tocar la reserva, así que el saldo
-- leído en el trigger ya es el nuevo. Los ajustes los escribe
-- la API en la misma transacción que cambia el stock.
-- =========================================================

create table public.stock_movements (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  branch_id uuid not null,
  product_id uuid not null,
  kind text not null,
  delta integer not null,
  balance integer,
  order_id uuid,
  actor_id uuid,
  note text,
  created_at timestamptz not null default clock_timestamp(),

  constraint fk_stock_movement_branch_product
    foreign key (tenant_id, branch_id, product_id)
    references public.branch_products(tenant_id, branch_id, product_id)
    on delete cascade,

  constraint chk_stock_movement_kind check (kind in (
    'ORDER', 'ORDER_RETURNED', 'HOLD_EXPIRED', 'ORDER_RETAKEN',
    'INITIAL', 'RECEIVED', 'COUNT', 'LOSS', 'UNTRACKED', 'VARIANTS'
  )),
  constraint chk_stock_movement_note check (note is null or char_length(note) <= 200)
);

create index idx_stock_movements_product
  on public.stock_movements(tenant_id, branch_id, product_id, id desc);

alter table public.stock_movements enable row level security;
revoke all on public.stock_movements from public, anon, authenticated;

create or replace function public.stock_movements_from_reservation_v1()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_kind text;
  v_delta integer;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'HELD' then
      return new;
    end if;
    v_kind := 'ORDER';
    v_delta := -new.quantity;
  elsif new.status = 'RELEASED' and old.status in ('HELD', 'COMMITTED') then
    v_kind := case when new.released_reason = 'HOLD_EXPIRED' then 'HOLD_EXPIRED' else 'ORDER_RETURNED' end;
    v_delta := new.quantity;
  elsif new.status = 'COMMITTED' and old.status = 'RELEASED' then
    v_kind := 'ORDER_RETAKEN';
    v_delta := -new.quantity;
  else
    return new;
  end if;

  insert into public.stock_movements(tenant_id, branch_id, product_id, kind, delta, balance, order_id)
  select new.tenant_id, new.branch_id, new.product_id, v_kind, v_delta, bp.available_quantity, new.order_id
    from public.branch_products bp
   where bp.tenant_id = new.tenant_id
     and bp.branch_id = new.branch_id
     and bp.product_id = new.product_id
     and bp.available_quantity is not null;
  return new;
end;
$$;

revoke all on function public.stock_movements_from_reservation_v1() from public, anon, authenticated;

create trigger trg_stock_movements_from_reservation
  after insert or update of status on public.stock_reservations
  for each row execute function public.stock_movements_from_reservation_v1();
