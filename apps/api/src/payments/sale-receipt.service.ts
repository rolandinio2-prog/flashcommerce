import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../core/database/database.service';
import type { StaffSessionPrincipal } from '../core/staff/staff.types';
import { deliveryQrProvider } from './delivery-payment-policy';
import {
  amountInWords,
  DEFAULT_RECEIPT_FOOTER,
  receiptCustomerInput,
  receiptNumber,
  receiptSettingsInput,
  type ReceiptPaper,
  type ReceiptSettings,
} from './receipt-domain';

export interface ReceiptStore {
  name: string;
  legalName: string | null;
  taxId: string | null;
  branchName: string;
  address: string | null;
  phone: string | null;
  footer: string | null;
  logoUrl: string | null;
}
export interface ReceiptSale {
  orderNumber: string;
  paidAt: string;
  payment: string;
  fulfillment: string;
  origin: string;
  seller: string | null;
  tableCode: string | null;
  items: {
    name: string;
    quantity: number;
    unitPrice: number;
    total: number;
  }[];
  subtotal: number;
  discount: number;
  deliveryFee: number;
  total: number;
  totalInWords: string;
  received: number | null;
  change: number | null;
}
type Db = Pick<PoolClient, 'query'>;
type Staff = Pick<
  StaffSessionPrincipal,
  'tenantId' | 'branchId' | 'userId' | 'role' | 'passwordChangeRequired'
>;
/** Whose sale it is. `userId` is null when the buyer asks for the receipt. */
type Scope = Pick<Staff, 'tenantId' | 'branchId'> & { userId: string | null };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The confirmed payment of one order, read as the «Ventas» report reads it. */
const SALE = `
  select o.order_number::text as "orderNumber",
         to_char(p.paid_at at time zone 'America/La_Paz','DD/MM/YYYY, HH24:MI') as "paidAt",
         case when p.method='QR' then 'QR' when p.provider='DRIVER_COD' then 'DRIVER_CASH' else 'CASH' end as payment,
         case when exists (select 1 from public.order_shipments h where h.tenant_id=o.tenant_id and h.order_id=o.id) then 'SHIPPING'
              when o.order_type='DELIVERY' then 'DELIVERY'
              when o.order_type='DINE_IN' or o.order_origin='OPS_STAFF' then 'LOCAL'
              else 'PICKUP' end as fulfillment,
         case when o.order_origin='OPS_STAFF' then 'CAJA'
              when o.order_origin='COURIER_REQUEST' then 'COURIER'
              when o.live_session_id is not null or o.order_origin in ('LIVE_AUCTION','LIVE_HOLD') then 'LIVE'
              when o.order_origin in ('TABLE_QR','RESERVATION_PREORDER','RESERVATION_CHECKIN') then 'TABLE'
              else 'ONLINE' end as origin,
         o.table_code as "tableCode", o.customer_name as "customerName",
         o.subtotal::text, o.discount_total::text as discount, o.delivery_fee::text as "deliveryFee", p.amount::text as total,
         p.cash_received_amount::text as received, p.cash_change_amount::text as change,
         o.status='CANCELLED' as cancelled,
         (select nullif(trim(u.first_name||' '||left(u.last_name,1)),'')
            from public.pos_drafts d join public.staff_users u on u.id=d.staff_user_id and u.tenant_id=d.tenant_id
           where d.order_id=o.id) as seller,
         (select coalesce(jsonb_agg(jsonb_build_object('name',i.name_snapshot,'quantity',i.quantity,
                   'unitPrice',i.unit_price,'total',i.line_total) order by i.created_at,i.id),'[]'::jsonb)
            from public.order_items i where i.tenant_id=o.tenant_id and i.order_id=o.id) as items,
         coalesce(r.amount, case when p.status='REFUNDED' then p.amount end)::text as refunded,
         to_char(r.refund_date,'DD/MM/YYYY') as "refundDate", r.items as "refundItems"
    from public.order_payments p
    join public.orders o on o.id=p.order_id and o.tenant_id=p.tenant_id and o.branch_id=p.branch_id
    left join public.order_refunds r on r.order_id=o.id and r.tenant_id=o.tenant_id
   where p.tenant_id=$1::uuid and p.branch_id=$2::uuid and o.id=$3::uuid
     and p.status in ('PAID','REFUND_PENDING','REFUNDED')
     and o.payment_status in ('PAID','REFUND_PENDING','REFUNDED')
     and p.currency='BOB' and p.verified_at is not null
     and (p.method='CASH' or (p.method='QR' and p.provider in ('BCP_QR',$4)))
   order by p.paid_at desc limit 1`;

interface SaleRow {
  orderNumber: string;
  paidAt: string;
  payment: string;
  fulfillment: string;
  origin: string;
  tableCode: string | null;
  customerName: string | null;
  subtotal: string;
  discount: string;
  deliveryFee: string;
  total: string;
  received: string | null;
  change: string | null;
  cancelled: boolean;
  seller: string | null;
  items: ReceiptSale['items'];
  refunded: string | null;
  refundDate: string | null;
  refundItems: { name: string; quantity: number }[] | null;
}
interface ReceiptRow {
  number: number;
  store: ReceiptStore;
  sale: ReceiptSale;
  customer_name: string | null;
  customer_document: string | null;
  issued_at: string;
}
const money = (v: string | null) => (v === null ? null : Number(v));

/** CV1 «Comprobante de venta»: not a tax invoice. One per paid order, numbered by branch, never rewritten. */
@Injectable()
export class SaleReceiptService {
  constructor(private readonly database: DatabaseService) {}

  async getSettings(staff: Staff) {
    const { store, paper, ready } = await this.store(this.database, staff);
    return { store, paper, ready };
  }

  async saveSettings(staff: Staff, input: Record<string, unknown> | undefined) {
    if (staff.role !== 'ADMIN' || staff.passwordChangeRequired)
      throw new ForbiddenException(
        'Solo quien administra la tienda puede cambiar estos datos.',
      );
    await saveReceiptSettings(
      this.database,
      staff.tenantId,
      receiptSettingsInput(input),
      staff.userId,
    );
    return this.getSettings(staff);
  }

  /** The issued receipt, or how it will look: then `number` is null. */
  async get(staff: Scope, orderId: string) {
    return this.present(this.database, staff, this.orderId(orderId));
  }

  /** Issues the receipt. Asking again returns the first one: its number and its data never change. */
  async issue(
    staff: Scope,
    rawOrderId: string,
    input: Record<string, unknown> | undefined,
  ) {
    const orderId = this.orderId(rawOrderId);
    const customer = receiptCustomerInput(input);
    return this.database.withTransaction(async (client) => {
      // Two tills printing the same sale wait for each other here.
      const locked = await client.query(
        'select 1 from public.orders where id=$1::uuid and tenant_id=$2::uuid and branch_id=$3::uuid for update',
        [orderId, staff.tenantId, staff.branchId],
      );
      if (!locked.rowCount) throw this.notPaid();
      if (await this.issued(client, staff, orderId))
        return this.present(client, staff, orderId);
      const row = await this.sale(client, staff, orderId);
      if (row.cancelled)
        throw new ConflictException(
          'Este pedido se canceló: ya no se puede emitir su comprobante.',
        );
      const { store, ready } = await this.store(client, staff);
      if (!ready)
        throw new ConflictException(
          'Faltan la razón social y el NIT de la tienda para emitir comprobantes.',
        );
      const next = await client.query<{ last_number: number }>(
        `insert into public.branch_receipt_counters (branch_id, tenant_id, last_number) values ($1::uuid,$2::uuid,1)
         on conflict (branch_id) do update set last_number=public.branch_receipt_counters.last_number+1
         returning last_number`,
        [staff.branchId, staff.tenantId],
      );
      await client.query(
        `insert into public.sale_receipts (tenant_id, branch_id, order_id, number, store, sale, customer_name, customer_document, issued_by)
         values ($1::uuid,$2::uuid,$3::uuid,$4,$5::jsonb,$6::jsonb,$7,$8,$9::uuid)`,
        [
          staff.tenantId,
          staff.branchId,
          orderId,
          next.rows[0].last_number,
          JSON.stringify(store),
          JSON.stringify(toSale(row)),
          customer.name,
          customer.document,
          staff.userId,
        ],
      );
      return this.present(client, staff, orderId);
    });
  }

  /** For the buyer: the tracking link is the key, as in the rest of the order page. */
  async getByTracking(trackingToken: string) {
    const { scope, orderId } = await this.byTracking(trackingToken);
    return this.get(scope, orderId);
  }

  async issueByTracking(
    trackingToken: string,
    input: Record<string, unknown> | undefined,
  ) {
    const { scope, orderId } = await this.byTracking(trackingToken);
    return this.issue(scope, orderId, input);
  }

  private async byTracking(trackingToken: string) {
    const r = await this.database.query<{
      id: string;
      tenantId: string;
      branchId: string;
    }>(
      `select id::text, tenant_id::text as "tenantId", branch_id::text as "branchId"
         from public.orders where tracking_token=$1::uuid`,
      [trackingToken],
    );
    const order = r.rows[0];
    if (!order) throw this.notPaid();
    const scope: Scope = {
      tenantId: order.tenantId,
      branchId: order.branchId,
      userId: null,
    };
    return { scope, orderId: order.id };
  }

  private orderId(value: string) {
    if (!UUID.test(value)) throw this.notPaid();
    return value;
  }

  private notPaid() {
    return new NotFoundException(
      'No encontramos esa venta. El comprobante se emite cuando el pago está confirmado.',
    );
  }

  private async issued(db: Db | DatabaseService, staff: Scope, id: string) {
    const r = await (db as DatabaseService).query<ReceiptRow>(
      `select number, store, sale, customer_name, customer_document,
              to_char(issued_at at time zone 'America/La_Paz','DD/MM/YYYY, HH24:MI') as issued_at
         from public.sale_receipts where tenant_id=$1::uuid and branch_id=$2::uuid and order_id=$3::uuid`,
      [staff.tenantId, staff.branchId, id],
    );
    return r.rows[0];
  }

  private async sale(db: Db | DatabaseService, staff: Scope, id: string) {
    const r = await (db as DatabaseService).query<SaleRow>(SALE, [
      staff.tenantId,
      staff.branchId,
      id,
      deliveryQrProvider(),
    ]);
    // A delivery request of another business is not a sale of this store.
    if (!r.rows[0] || r.rows[0].origin === 'COURIER') throw this.notPaid();
    return r.rows[0];
  }

  private async present(db: Db | DatabaseService, staff: Scope, id: string) {
    const row = await this.sale(db, staff, id);
    const receipt = await this.issued(db, staff, id);
    const live = await this.store(db, staff);
    const refunded = money(row.refunded);
    const total = Number(row.total);
    return {
      orderId: id,
      number: receipt ? receiptNumber(receipt.number) : null,
      issuedAt: receipt?.issued_at ?? null,
      paper: live.paper,
      ready: !!receipt || live.ready,
      store: receipt?.store ?? live.store,
      sale: receipt?.sale ?? toSale(row),
      customer: receipt
        ? { name: receipt.customer_name, document: receipt.customer_document }
        : { name: row.customerName, document: null },
      cancelled: row.cancelled,
      refund:
        refunded === null
          ? null
          : {
              amount: refunded,
              date: row.refundDate,
              items: (row.refundItems ?? []).map((i) => ({
                name: i.name,
                quantity: i.quantity,
              })),
              remaining: Math.max(
                Math.round((total - refunded) * 100) / 100,
                0,
              ),
            },
    };
  }

  private async store(
    db: Db | DatabaseService,
    staff: Pick<Scope, 'tenantId' | 'branchId'>,
  ) {
    const r = await (db as DatabaseService).query<{
      name: string;
      branch_name: string;
      address: string | null;
      logo: string | null;
      legal_name: string | null;
      tax_id: string | null;
      phone: string | null;
      footer: string | null;
      paper: ReceiptPaper | null;
    }>(
      `select t.name, b.name as branch_name, nullif(btrim(b.delivery_origin_address),'') as address,
              g.logo_image_id::text as logo, s.legal_name, s.tax_id, s.phone, s.footer, s.paper
         from public.tenants t
         join public.branches b on b.tenant_id=t.id and b.id=$2::uuid
         left join public.tenant_branding g on g.tenant_id=t.id
         left join public.tenant_receipt_settings s on s.tenant_id=t.id
        where t.id=$1::uuid`,
      [staff.tenantId, staff.branchId],
    );
    const x = r.rows[0];
    if (!x) throw new NotFoundException('Sucursal no disponible.');
    const store: ReceiptStore = {
      name: x.name,
      legalName: x.legal_name,
      taxId: x.tax_id,
      branchName: x.branch_name,
      address: x.address,
      phone: x.phone,
      // Until the store saves its data, the usual greeting.
      footer: x.legal_name ? x.footer : DEFAULT_RECEIPT_FOOTER,
      logoUrl: x.logo ? `/api/v1/catalog/images/${x.logo}` : null,
    };
    return {
      store,
      paper: x.paper ?? ('ROLL_80' as const),
      ready: !!x.legal_name && !!x.tax_id,
    };
  }
}

function toSale(row: SaleRow): ReceiptSale {
  const total = Number(row.total);
  return {
    orderNumber: row.orderNumber,
    paidAt: row.paidAt,
    payment: row.payment,
    fulfillment: row.fulfillment,
    origin: row.origin,
    seller: row.seller,
    tableCode: row.tableCode,
    items: row.items.map((i) => ({
      name: i.name,
      quantity: i.quantity,
      unitPrice: Number(i.unitPrice),
      total: Number(i.total),
    })),
    subtotal: Number(row.subtotal),
    discount: Number(row.discount),
    deliveryFee: Number(row.deliveryFee),
    total,
    totalInWords: amountInWords(total),
    received: money(row.received),
    change: money(row.change),
  };
}

/** Also used by «Crear mi tienda», inside its transaction. */
export async function saveReceiptSettings(
  db: Db | DatabaseService,
  tenantId: string,
  settings: ReceiptSettings,
  userId: string | null,
) {
  await (db as DatabaseService).query(
    `insert into public.tenant_receipt_settings (tenant_id, legal_name, tax_id, phone, footer, paper, updated_by)
     values ($1::uuid,$2,$3,$4,$5,$6,$7::uuid)
     on conflict (tenant_id) do update set legal_name=excluded.legal_name, tax_id=excluded.tax_id, phone=excluded.phone,
       footer=excluded.footer, paper=excluded.paper, updated_by=excluded.updated_by, updated_at=now()`,
    [
      tenantId,
      settings.legalName,
      settings.taxId,
      settings.phone,
      settings.footer,
      settings.paper,
      userId,
    ],
  );
}
