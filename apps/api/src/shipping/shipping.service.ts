import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';

import { sniffImage } from '../core/branch-operations/catalog-setup.service';
import { DatabaseService } from '../core/database/database.service';
import type { StaffSessionPrincipal } from '../core/staff/staff.types';

type Staff = Pick<StaffSessionPrincipal, 'tenantId' | 'branchId' | 'userId'>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_RECEIPT_BYTES = 500 * 1024;

/** Bolivian cities a shop can send to, in the order they are listed. */
export const CITIES: readonly { code: string; name: string }[] = [
  { code: 'LPZ', name: 'La Paz' },
  { code: 'EAL', name: 'El Alto' },
  { code: 'CBB', name: 'Cochabamba' },
  { code: 'SCZ', name: 'Santa Cruz' },
  { code: 'ORU', name: 'Oruro' },
  { code: 'PTS', name: 'Potosí' },
  { code: 'SUC', name: 'Sucre' },
  { code: 'TJA', name: 'Tarija' },
  { code: 'TDD', name: 'Trinidad' },
  { code: 'CIJ', name: 'Cobija' },
];
const CITY = new Map(CITIES.map((c) => [c.code, c.name]));

const text = (v: unknown, max: number, message: string) => {
  const s = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  if (!s || s.length > max) throw new BadRequestException(message);
  return s;
};
const optionalText = (v: unknown, max: number) => {
  const s = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  return s ? s.slice(0, max) : null;
};

/** Bolivian ID card: 5 to 10 digits, an optional duplicate suffix and an optional department. */
export function shippingDocument(v: unknown): string {
  const s =
    typeof v === 'string' ? v.trim().toUpperCase().replace(/\s+/g, ' ') : '';
  if (!/^\d{5,10}(-\d[A-Z])?( ?(LP|SC|CB|OR|PT|CH|TJ|BE|PD))?$/.test(s))
    throw new BadRequestException(
      'Escribe tu carnet de identidad, por ejemplo 6543210 LP.',
    );
  return s;
}

export function shippingCity(v: unknown): string {
  if (typeof v !== 'string' || !CITY.has(v))
    throw new BadRequestException('Elige la ciudad del envío.');
  return v;
}

export function shippingPrice(v: unknown): number {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1000)
    throw new BadRequestException('El precio del envío va de Bs 0 a Bs 1000.');
  return Math.round(n * 100) / 100;
}

export interface ShippingQuote {
  cityCode: string;
  cityName: string;
  price: number;
  eta: string;
}

interface ShipmentRow {
  order_id: string;
  city_code: string;
  city_name: string;
  price: string;
  eta: string;
  recipient_name: string;
  recipient_document: string;
  recipient_phone: string;
  status: 'PENDING' | 'SHIPPED';
  carrier: string | null;
  waybill: string | null;
  has_receipt: boolean;
  shipped_at: string | null;
}
const SHIPMENT_COLUMNS = `s.order_id::text, s.city_code, s.city_name, s.price::text, s.eta,
  s.recipient_name, s.recipient_document, s.recipient_phone, s.status, s.carrier, s.waybill,
  s.receipt is not null as has_receipt, s.shipped_at::text`;

const shipmentView = (r: ShipmentRow) => ({
  orderId: r.order_id,
  city: { code: r.city_code, name: r.city_name },
  price: Number(r.price),
  eta: r.eta,
  recipient: {
    name: r.recipient_name,
    document: r.recipient_document,
    phone: r.recipient_phone,
  },
  status: r.status,
  carrier: r.carrier,
  waybill: r.waybill,
  hasReceipt: r.has_receipt,
  shippedAt: r.shipped_at,
});

/**
 * V5 «Envío a todo el país»: shipping to other cities through a courier company. Orders are TAKEAWAY
 * orders with the shipping price in delivery_fee and an order_shipments row; they are paid with QR before
 * dispatch, and the shop marks them shipped with the company, the waybill and a photo of the receipt.
 */
@Injectable()
export class ShippingService {
  constructor(private readonly db: DatabaseService) {}

  // ---------------------------------------------------------------- settings

  private async readSettings(
    c: Pick<DatabaseService, 'query'>,
    tenantId: string,
    branchId: string,
  ) {
    const s = await c.query<{
      enabled: boolean;
      carrier: string | null;
      dispatch_eta: string | null;
    }>(
      'select enabled, carrier, dispatch_eta from public.branch_shipping_settings where tenant_id=$1::uuid and branch_id=$2::uuid',
      [tenantId, branchId],
    );
    const rows = await c.query<{
      city_code: string;
      price: string;
      eta: string;
      enabled: boolean;
    }>(
      'select city_code, price::text, eta, enabled from public.branch_shipping_cities where tenant_id=$1::uuid and branch_id=$2::uuid',
      [tenantId, branchId],
    );
    const byCode = new Map(rows.rows.map((r) => [r.city_code, r]));
    return {
      enabled: s.rows[0]?.enabled ?? false,
      carrier: s.rows[0]?.carrier ?? null,
      dispatchEta: s.rows[0]?.dispatch_eta ?? null,
      cities: CITIES.map((city) => {
        const r = byCode.get(city.code);
        return {
          code: city.code,
          name: city.name,
          price: r ? Number(r.price) : null,
          eta: r?.eta ?? null,
          enabled: r?.enabled ?? false,
        };
      }),
    };
  }

  settings(staff: Staff) {
    return this.readSettings(this.db, staff.tenantId, staff.branchId);
  }

  async saveSettings(staff: Staff, body: unknown) {
    const b = (body ?? {}) as Record<string, unknown>;
    const enabled = b.enabled === true;
    const carrier = optionalText(b.carrier, 60);
    const dispatchEta = optionalText(b.dispatchEta, 40);
    const cities = Array.isArray(b.cities) ? b.cities : [];
    if (cities.length > CITIES.length)
      throw new BadRequestException('Hay ciudades repetidas.');
    const seen = new Set<string>();
    const parsed = cities.map((raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      const code = shippingCity(r.code);
      if (seen.has(code))
        throw new BadRequestException('Hay ciudades repetidas.');
      seen.add(code);
      const on = r.enabled === true;
      return {
        code,
        enabled: on,
        price: shippingPrice(r.price),
        eta: text(
          r.eta,
          40,
          `Escribe en cuánto llega a ${CITY.get(code)}, por ejemplo 1 a 2 días.`,
        ),
      };
    });
    if (enabled && !parsed.some((c) => c.enabled))
      throw new BadRequestException('Activa al menos una ciudad.');
    return this.db.withTransaction(async (c) => {
      await c.query(
        `insert into public.branch_shipping_settings (branch_id, tenant_id, enabled, carrier, dispatch_eta)
         values ($2::uuid, $1::uuid, $3, $4, $5)
         on conflict (branch_id) do update set enabled=$3, carrier=$4, dispatch_eta=$5, updated_at=now()`,
        [staff.tenantId, staff.branchId, enabled, carrier, dispatchEta],
      );
      for (const city of parsed)
        await c.query(
          `insert into public.branch_shipping_cities (tenant_id, branch_id, city_code, price, eta, enabled)
           values ($1::uuid, $2::uuid, $3, $4, $5, $6)
           on conflict (branch_id, city_code) do update set price=$4, eta=$5, enabled=$6, updated_at=now()`,
          [
            staff.tenantId,
            staff.branchId,
            city.code,
            city.price,
            city.eta,
            city.enabled,
          ],
        );
      return this.readSettings(
        c as unknown as Pick<DatabaseService, 'query'>,
        staff.tenantId,
        staff.branchId,
      );
    });
  }

  /** What the store shows: the active cities with their price, or nothing when shipping is off. */
  async publicOptions(tenantCode: unknown, branchCode: unknown) {
    if (typeof tenantCode !== 'string' || typeof branchCode !== 'string')
      throw new BadRequestException('Indica la tienda.');
    const r = await this.db.query<{
      city_code: string;
      price: string;
      eta: string;
    }>(
      `select c.city_code, c.price::text, c.eta
         from public.tenants t
         join public.branches b on b.tenant_id=t.id
         join public.branch_shipping_settings s on s.tenant_id=t.id and s.branch_id=b.id and s.enabled
         join public.branch_shipping_cities c on c.tenant_id=t.id and c.branch_id=b.id and c.enabled
        where t.code=$1 and b.code=$2
          and (t.offered_services is null or 'SHIPPING' = any(t.offered_services))`,
      [tenantCode.trim().toUpperCase(), branchCode.trim().toUpperCase()],
    );
    const byCode = new Map(r.rows.map((x) => [x.city_code, x]));
    return {
      cities: CITIES.filter((c) => byCode.has(c.code)).map((c) => {
        const x = byCode.get(c.code)!;
        return {
          code: c.code,
          name: c.name,
          price: Number(x.price),
          eta: x.eta,
        };
      }),
    };
  }

  // ---------------------------------------------------------------- orders

  /** The current price of an active city of this branch, read inside the checkout transaction. */
  async quote(
    c: PoolClient,
    tenantId: string,
    branchId: string,
    cityCode: string,
  ): Promise<ShippingQuote> {
    const r = await c.query<{ price: string; eta: string }>(
      `select c.price::text, c.eta
         from public.branch_shipping_settings s
         join public.tenants t on t.id=s.tenant_id
         join public.branch_shipping_cities c on c.tenant_id=s.tenant_id and c.branch_id=s.branch_id
        where s.tenant_id=$1::uuid and s.branch_id=$2::uuid and s.enabled
          and c.city_code=$3 and c.enabled
          and (t.offered_services is null or 'SHIPPING' = any(t.offered_services))`,
      [tenantId, branchId, cityCode],
    );
    if (!r.rows[0])
      throw new ConflictException(
        `La tienda ya no envía a ${CITY.get(cityCode) ?? 'esa ciudad'}.`,
      );
    return {
      cityCode,
      cityName: CITY.get(cityCode)!,
      price: Number(r.rows[0].price),
      eta: r.rows[0].eta,
    };
  }

  /** Stores who picks the parcel up and where. Called inside the transaction that wrote the order. */
  async attach(
    c: PoolClient,
    order: { tenantId: string; branchId: string; orderId: string },
    quote: ShippingQuote,
    recipient: { name: string; document: string; phone: string },
  ) {
    await c.query(
      `insert into public.order_shipments (order_id, tenant_id, branch_id, city_code, city_name, price, eta,
         recipient_name, recipient_document, recipient_phone)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $10)`,
      [
        order.orderId,
        order.tenantId,
        order.branchId,
        quote.cityCode,
        quote.cityName,
        quote.price,
        quote.eta,
        recipient.name,
        recipient.document,
        recipient.phone,
      ],
    );
  }

  /**
   * A live hold (V3) chooses to be shipped before paying: adds the shipping price to the pending order.
   * Choosing pickup again removes it. Once a QR was made for that total the delivery no longer changes;
   * asking for the same delivery again (the page was reloaded) is accepted and changes nothing.
   */
  async chooseForPendingOrder(trackingToken: string, body: unknown) {
    if (!UUID.test(trackingToken)) throw new NotFoundException();
    const b = (body ?? {}) as Record<string, unknown>;
    const ship = b.mode === 'SHIP';
    return this.db.withTransaction(async (c) => {
      const o = await c.query<{
        id: string;
        tenant_id: string;
        branch_id: string;
        customer_name: string | null;
        customer_phone: string | null;
        subtotal: string;
        discount_total: string;
        delivery_fee: string;
        total: string;
        shipped_to: string | null;
        shipped_document: string | null;
      }>(
        `select o.id::text, o.tenant_id::text, o.branch_id::text, o.customer_name, o.customer_phone,
                o.subtotal::text, o.discount_total::text, o.delivery_fee::text, o.total::text,
                (select s.city_code from public.order_shipments s where s.order_id=o.id) as shipped_to,
                (select s.recipient_document from public.order_shipments s where s.order_id=o.id) as shipped_document
           from public.orders o
          where o.tracking_token=$1::uuid and o.order_type='TAKEAWAY'
            and o.status='PENDING' and o.payment_status in ('PENDING','AWAITING_CONFIRMATION','REVIEW_REQUIRED','EXPIRED','FAILED','CANCELLED')
          for update`,
        [trackingToken],
      );
      const order = o.rows[0];
      if (!order)
        throw new ConflictException('Este pedido ya no se puede cambiar.');
      const active = await c.query(
        `select 1 from public.order_payments
          where order_id=$1::uuid
            and (status in ('CREATED','AWAITING_CONFIRMATION','REVIEW_REQUIRED','PAID') or provider_payment_id is not null)
          limit 1`,
        [order.id],
      );
      if (active.rowCount) {
        const same = ship
          ? order.shipped_to === shippingCity(b.city) &&
            order.shipped_document === shippingDocument(b.document)
          : !order.shipped_to;
        if (!same)
          throw new ConflictException(
            'Ya generaste un QR para este pedido, así que la entrega no se puede cambiar.',
          );
        return {
          deliveryFee: Number(order.delivery_fee),
          total: Number(order.total),
          shipping: null,
        };
      }
      await c.query(
        'delete from public.order_shipments where order_id=$1::uuid',
        [order.id],
      );
      let fee = 0;
      let quote: ShippingQuote | null = null;
      if (ship) {
        quote = await this.quote(
          c,
          order.tenant_id,
          order.branch_id,
          shippingCity(b.city),
        );
        await this.attach(
          c,
          {
            tenantId: order.tenant_id,
            branchId: order.branch_id,
            orderId: order.id,
          },
          quote,
          {
            name: order.customer_name ?? '',
            document: shippingDocument(b.document),
            phone: order.customer_phone ?? '',
          },
        );
        fee = quote.price;
      }
      const total = Number(order.subtotal) - Number(order.discount_total) + fee;
      await c.query(
        'update public.orders set delivery_fee=$2, total=$3, updated_at=now() where id=$1::uuid',
        [order.id, fee, total],
      );
      return { deliveryFee: fee, total, shipping: quote };
    });
  }

  /** Public tracking: where the parcel goes and, once shipped, the company and waybill. */
  async forTracking(trackingToken: string) {
    if (!UUID.test(trackingToken)) throw new NotFoundException();
    const r = await this.db.query<ShipmentRow>(
      `select ${SHIPMENT_COLUMNS}
         from public.orders o join public.order_shipments s on s.tenant_id=o.tenant_id and s.order_id=o.id
        where o.tracking_token=$1::uuid`,
      [trackingToken],
    );
    return { shipment: r.rows[0] ? shipmentView(r.rows[0]) : null };
  }

  async receiptForTracking(trackingToken: string) {
    if (!UUID.test(trackingToken)) throw new NotFoundException();
    const r = await this.db.query<{ receipt_type: string; receipt: Buffer }>(
      `select s.receipt_type, s.receipt
         from public.orders o join public.order_shipments s on s.tenant_id=o.tenant_id and s.order_id=o.id
        where o.tracking_token=$1::uuid and s.receipt is not null`,
      [trackingToken],
    );
    if (!r.rows[0]) throw new NotFoundException();
    return r.rows[0];
  }

  async receiptForStaff(staff: Staff, orderId: string) {
    if (!UUID.test(orderId)) throw new NotFoundException();
    const r = await this.db.query<{ receipt_type: string; receipt: Buffer }>(
      `select receipt_type, receipt from public.order_shipments
        where tenant_id=$1::uuid and branch_id=$2::uuid and order_id=$3::uuid and receipt is not null`,
      [staff.tenantId, staff.branchId, orderId],
    );
    if (!r.rows[0]) throw new NotFoundException();
    return r.rows[0];
  }

  /** Ops: the shipment of one order of this branch (null if it is not a shipment). */
  async forStaff(staff: Staff, orderId: string) {
    if (!UUID.test(orderId)) throw new NotFoundException();
    const r = await this.db.query<ShipmentRow>(
      `select ${SHIPMENT_COLUMNS} from public.order_shipments s
        where s.tenant_id=$1::uuid and s.branch_id=$2::uuid and s.order_id=$3::uuid`,
      [staff.tenantId, staff.branchId, orderId],
    );
    return { shipment: r.rows[0] ? shipmentView(r.rows[0]) : null };
  }

  /** Ops: the receipt photo is sent first (raw image body); company and waybill come with it as query. */
  async markShipped(
    staff: Staff,
    orderId: string,
    bytes: unknown,
    declaredType: string | undefined,
    carrierInput: unknown,
    waybillInput: unknown,
  ) {
    if (!UUID.test(orderId)) throw new NotFoundException();
    const carrier = text(
      carrierInput,
      60,
      'Escribe la empresa de encomiendas.',
    );
    const waybill = text(waybillInput, 40, 'Escribe el número de guía.');
    if (!Buffer.isBuffer(bytes) || !bytes.length)
      throw new BadRequestException('Sube la foto del comprobante.');
    if (bytes.length > MAX_RECEIPT_BYTES)
      throw new PayloadTooLargeException('La foto supera 500 KB.');
    const type = sniffImage(bytes);
    if (!type || (declaredType && declaredType.split(';')[0].trim() !== type))
      throw new BadRequestException('La foto debe ser JPG, PNG o WEBP.');
    const result = await this.db.withTransaction(async (c) => {
      const o = await c.query<{
        status: string;
        payment_status: string;
        shipment: string | null;
      }>(
        `select o.status, o.payment_status, s.status as shipment
           from public.orders o
           left join public.order_shipments s on s.tenant_id=o.tenant_id and s.order_id=o.id
          where o.tenant_id=$1::uuid and o.branch_id=$2::uuid and o.id=$3::uuid
          for update of o`,
        [staff.tenantId, staff.branchId, orderId],
      );
      const order = o.rows[0];
      if (!order?.shipment)
        throw new NotFoundException('Este pedido no es un envío.');
      if (order.shipment === 'SHIPPED')
        throw new ConflictException(
          'Este pedido ya está marcado como enviado.',
        );
      if (order.payment_status !== 'PAID')
        throw new ConflictException('Solo se envían pedidos pagados.');
      if (!['CONFIRMED', 'PREPARING', 'READY'].includes(order.status))
        throw new ConflictException('Este pedido no se puede enviar.');
      await c.query(
        `update public.order_shipments
            set status='SHIPPED', carrier=$2, waybill=$3, receipt_type=$4, receipt=$5,
                shipped_at=now(), shipped_by_staff_user_id=$6::uuid, updated_at=now()
          where order_id=$1::uuid`,
        [orderId, carrier, waybill, type, bytes, staff.userId],
      );
      await c.query(
        `update public.orders set status='COMPLETED', updated_at=now() where id=$1::uuid`,
        [orderId],
      );
      const r = await c.query<ShipmentRow>(
        `select ${SHIPMENT_COLUMNS} from public.order_shipments s where s.order_id=$1::uuid`,
        [orderId],
      );
      return shipmentView(r.rows[0]);
    });
    // The customer notice («enviado») is queued by the order status trigger.
    return { shipment: result };
  }
}
