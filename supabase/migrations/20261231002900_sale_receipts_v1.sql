-- =========================================================
-- SALE RECEIPTS V1 («Comprobante de venta»)
--
-- No es una factura fiscal. Cada venta pagada tiene como máximo
-- un comprobante, con número correlativo por sucursal. `store` y
-- `sale` son una copia de los datos al emitir: no cambian después.
-- Las devoluciones se leen de order_refunds al mostrarlo.
-- El nombre y el documento del cliente van en columnas aparte
-- para poder borrarlos cuando elimina su cuenta.
-- =========================================================

create table public.tenant_receipt_settings (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  legal_name varchar(150) not null,
  tax_id varchar(15) not null,
  phone varchar(30),
  footer varchar(120),
  paper varchar(10) not null default 'ROLL_80',
  updated_by uuid,
  updated_at timestamptz not null default now(),
  constraint chk_receipt_settings_name check (char_length(btrim(legal_name)) >= 2),
  constraint chk_receipt_settings_tax_id check (tax_id ~ '^[0-9]{5,15}$'),
  constraint chk_receipt_settings_paper check (paper in ('ROLL_80', 'LETTER'))
);

create table public.branch_receipt_counters (
  branch_id uuid primary key,
  tenant_id uuid not null,
  last_number integer not null,
  constraint fk_receipt_counter_branch foreign key (tenant_id, branch_id)
    references public.branches(tenant_id, id) on delete cascade
);

create table public.sale_receipts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null,
  number integer not null,
  store jsonb not null,
  sale jsonb not null,
  customer_name varchar(120),
  customer_document varchar(20),
  issued_by uuid,
  issued_at timestamptz not null default now(),
  constraint fk_sale_receipt_branch foreign key (tenant_id, branch_id)
    references public.branches(tenant_id, id) on delete cascade,
  constraint fk_sale_receipt_order foreign key (tenant_id, order_id)
    references public.orders(tenant_id, id) on delete cascade,
  constraint uq_sale_receipt_order unique (order_id),
  constraint uq_sale_receipt_number unique (branch_id, number),
  constraint chk_sale_receipt_number check (number > 0)
);

alter table public.tenant_receipt_settings enable row level security;
alter table public.branch_receipt_counters enable row level security;
alter table public.sale_receipts enable row level security;
revoke all on public.tenant_receipt_settings, public.branch_receipt_counters, public.sale_receipts
  from public, anon, authenticated;

-- «Crear mi tienda» pide la razón social y el NIT (las empresas de envíos no).
alter table public.seller_signups
  add column legal_name varchar(150),
  add column tax_id varchar(15);
