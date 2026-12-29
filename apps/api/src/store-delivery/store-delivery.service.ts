import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';

import { DatabaseService } from '../core/database/database.service';
import type { StaffSessionPrincipal } from '../core/staff/staff.types';

type Staff = Pick<StaffSessionPrincipal, 'tenantId' | 'branchId' | 'userId'>;

/** Companies the store picks in «Entregar con tu delivery»; OTHER carries its own name. */
export const STORE_CARRIERS = {
  YANGO: 'Yango',
  PEDIDOSYA: 'PedidosYa',
  OWN: 'Motos propias',
} as const;

// eslint-disable-next-line no-control-regex -- rejects control characters in user input
const CONTROL = /[\u0000-\u001f\u007f]/;

function optionalText(v: unknown, max: number, label: string) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || CONTROL.test(v))
    throw new BadRequestException(`${label}: texto inválido.`);
  const t = v.trim().replace(/\s+/g, ' ');
  if (t.length > max)
    throw new BadRequestException(`${label}: hasta ${max} caracteres.`);
  return t || null;
}

/** Only a web link the customer can open: https, at most 500 characters. */
export function trackingUrl(v: unknown) {
  const t = optionalText(v, 500, 'Link de seguimiento');
  if (!t) return null;
  let url: URL;
  try {
    url = new URL(t);
  } catch {
    throw new BadRequestException(
      'Link de seguimiento: pega el link completo (empieza con https://).',
    );
  }
  if (url.protocol !== 'https:')
    throw new BadRequestException(
      'Link de seguimiento: debe empezar con https://.',
    );
  return url.toString();
}

/** Validates the «Entregar con tu delivery» form. */
export function validateSend(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new BadRequestException('Datos del envío inválidos.');
  const d = input as Record<string, unknown>;
  const allowed = ['carrier', 'otherName', 'driver', 'trackingUrl'];
  if (Object.keys(d).some((k) => !allowed.includes(k)))
    throw new BadRequestException('Campos no permitidos.');
  let name: string;
  if (d.carrier === 'OTHER') {
    const other = optionalText(d.otherName, 40, 'Empresa');
    if (!other || other.length < 2)
      throw new BadRequestException('Escribe el nombre de la empresa.');
    name = other;
  } else if (
    typeof d.carrier === 'string' &&
    Object.prototype.hasOwnProperty.call(STORE_CARRIERS, d.carrier)
  ) {
    name = STORE_CARRIERS[d.carrier as keyof typeof STORE_CARRIERS];
  } else {
    throw new BadRequestException('Elige con quién lo envías.');
  }
  return {
    name,
    driver: optionalText(d.driver, 80, 'Conductor y celular'),
    trackingUrl: trackingUrl(d.trackingUrl),
  };
}

interface DeliveryRow {
  order_status: string;
  payment_status: string;
  order_type: string;
  delivery_id: string | null;
  delivery_status: string | null;
  carrier: string | null;
  members: number;
  active_assignment: boolean;
}

export interface StoreDeliveryView {
  carrier: 'FASTPAY' | 'STORE';
  status: string;
  company: string | null;
  driver: string | null;
  trackingUrl: string | null;
  sentAt: string | null;
}

const VIEW_COLUMNS = `d.carrier, d.status, d.store_carrier_name, d.store_driver, d.store_tracking_url, d.store_sent_at`;
type ViewRow = {
  carrier: 'FASTPAY' | 'STORE';
  status: string;
  store_carrier_name: string | null;
  store_driver: string | null;
  store_tracking_url: string | null;
  store_sent_at: Date | string | null;
};
const view = (r: ViewRow): StoreDeliveryView => ({
  carrier: r.carrier,
  status: r.status,
  company: r.store_carrier_name,
  driver: r.store_driver,
  trackingUrl: r.store_tracking_url,
  sentAt:
    r.store_sent_at instanceof Date
      ? r.store_sent_at.toISOString()
      : r.store_sent_at,
});

/**
 * V6 «Delivery externo»: a store sends a delivery order with its own delivery (Yango, PedidosYa, its
 * own motos). Ops records the company and marks it on the way, then delivered. The order was paid with
 * QR before it leaves; FastPay never dispatches it to its drivers.
 */
@Injectable()
export class StoreDeliveryService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * First the delivery, like the assignment of a driver, and then what it says: read before the lock it could
   * be already assigned. Whoever changes the order holds it and may be waiting for the delivery: that is not
   * waited for (it would never end), the operator tries again.
   */
  private async lock(c: PoolClient, staff: Staff, orderId: string) {
    const scope = [staff.tenantId, staff.branchId, orderId];
    await c.query(
      `select 1 from public.deliveries
        where tenant_id=$1::uuid and branch_id=$2::uuid and order_id=$3::uuid for update`,
      scope,
    );
    await c
      .query(
        `select 1 from public.orders
          where tenant_id=$1::uuid and branch_id=$2::uuid and id=$3::uuid for update nowait`,
        scope,
      )
      .catch((e: unknown) => {
        if ((e as { code?: string } | null)?.code === '55P03')
          throw new ConflictException(
            'El pedido está cambiando en este momento. Inténtalo de nuevo.',
          );
        throw e;
      });
    const r = await c.query<DeliveryRow>(
      `select o.status as order_status, o.payment_status, o.order_type,
              d.id::text as delivery_id, d.status as delivery_status, d.carrier,
              (select count(*)::int from public.delivery_order_memberships m
                where m.tenant_id=d.tenant_id and m.delivery_id=d.id and m.membership_status in ('PENDING','ACTIVE')) as members,
              exists (select 1 from public.delivery_assignments a
                       where a.tenant_id=d.tenant_id and a.delivery_id=d.id and a.status in ('ASSIGNED','ACCEPTED')) as active_assignment
         from public.orders o
         left join public.deliveries d on d.tenant_id=o.tenant_id and d.branch_id=o.branch_id and d.order_id=o.id
        where o.tenant_id=$1::uuid and o.branch_id=$2::uuid and o.id=$3::uuid`,
      scope,
    );
    const row = r.rows[0];
    if (!row) throw new NotFoundException('Pedido no encontrado.');
    if (row.order_type !== 'DELIVERY' || !row.delivery_id)
      throw new ConflictException('Este pedido no es un envío a domicilio.');
    return row as DeliveryRow & { delivery_id: string };
  }

  private async read(c: PoolClient, deliveryId: string) {
    const r = await c.query<ViewRow>(
      `select ${VIEW_COLUMNS} from public.deliveries d where d.id=$1::uuid`,
      [deliveryId],
    );
    return view(r.rows[0]);
  }

  private event(
    c: PoolClient,
    staff: Staff,
    deliveryId: string,
    type: string,
    from: string,
    to: string,
    payload: Record<string, unknown>,
  ) {
    return c.query(
      `insert into public.delivery_events (tenant_id, branch_id, delivery_id, event_type, from_status, to_status, actor_type, actor_reference, payload)
       values ($1::uuid,$2::uuid,$3::uuid,$4,$5,$6,'OPS',$7,$8::jsonb)`,
      [
        staff.tenantId,
        staff.branchId,
        deliveryId,
        type,
        from,
        to,
        staff.userId,
        JSON.stringify(payload),
      ],
    );
  }

  /** «Marcar en camino»: the order leaves with the store's delivery. */
  async send(staff: Staff, orderId: string, input: unknown) {
    const form = validateSend(input);
    const delivery = await this.db.withTransaction(async (c) => {
      const o = await this.lock(c, staff, orderId);
      if (o.payment_status !== 'PAID')
        throw new ConflictException(
          'Con tu delivery solo salen pedidos pagados con QR.',
        );
      if (!['CONFIRMED', 'PREPARING', 'READY'].includes(o.order_status))
        throw new ConflictException('Este pedido no se puede enviar ahora.');
      if (o.members > 1)
        throw new ConflictException(
          'Este envío va junto con otro pedido: despáchalo con un repartidor FastPay.',
        );
      if (o.active_assignment)
        throw new ConflictException(
          'Ya tiene un repartidor FastPay asignado. Espera a que lo recoja o pide que lo libere.',
        );
      // E4: a contracted fleet is already carrying it.
      if (o.carrier === 'FLEET')
        throw new ConflictException(
          'Este pedido ya lo lleva la empresa de envíos contratada.',
        );
      if (!['CREATED', 'WAITING_ASSIGNMENT'].includes(o.delivery_status!))
        throw new ConflictException('Este envío ya salió.');
      // Carrier first: the READY trigger below must not dispatch it to a FastPay driver.
      await c.query(
        `update public.deliveries set carrier='STORE', store_carrier_name=$2, store_driver=$3,
                store_tracking_url=$4, store_sent_at=now(), status='EN_ROUTE', updated_at=now()
          where id=$1::uuid`,
        [o.delivery_id, form.name, form.driver, form.trackingUrl],
      );
      if (o.order_status !== 'READY')
        await c.query(
          `update public.orders set status='READY', updated_at=now() where id=$1::uuid`,
          [orderId],
        );
      await this.event(
        c,
        staff,
        o.delivery_id,
        'STORE_DELIVERY_SENT',
        o.delivery_status!,
        'EN_ROUTE',
        { company: form.name, hasDriver: !!form.driver },
      );
      return this.read(c, o.delivery_id);
    });
    // The customer notice («en camino») is queued by the delivery status trigger.
    return { delivery };
  }

  /** «Cambiar datos del envío»: company, driver or link while it is on the way. */
  async update(staff: Staff, orderId: string, input: unknown) {
    const form = validateSend(input);
    const delivery = await this.db.withTransaction(async (c) => {
      const o = await this.lock(c, staff, orderId);
      if (o.carrier !== 'STORE' || o.delivery_status !== 'EN_ROUTE')
        throw new ConflictException(
          'Este envío no está en camino con tu delivery.',
        );
      await c.query(
        `update public.deliveries set store_carrier_name=$2, store_driver=$3, store_tracking_url=$4, updated_at=now()
          where id=$1::uuid`,
        [o.delivery_id, form.name, form.driver, form.trackingUrl],
      );
      return this.read(c, o.delivery_id);
    });
    return { delivery };
  }

  /** «Marcar como entregado»: closes the delivery and completes the order. */
  async delivered(staff: Staff, orderId: string) {
    const delivery = await this.db.withTransaction(async (c) => {
      const o = await this.lock(c, staff, orderId);
      if (o.carrier !== 'STORE' || o.delivery_status !== 'EN_ROUTE')
        throw new ConflictException(
          'Este envío no está en camino con tu delivery.',
        );
      await c.query(
        `update public.deliveries set status='DELIVERED', updated_at=now() where id=$1::uuid`,
        [o.delivery_id],
      );
      await c.query(
        `update public.orders set status='COMPLETED', updated_at=now() where id=$1::uuid and status='READY'`,
        [orderId],
      );
      await this.event(
        c,
        staff,
        o.delivery_id,
        'STORE_DELIVERY_DELIVERED',
        'EN_ROUTE',
        'DELIVERED',
        {},
      );
      return this.read(c, o.delivery_id);
    });
    return { delivery };
  }

  /** Public tracking: the company, driver and link once it is on the way with the store's delivery. */
  async forTracking(trackingToken: string) {
    const r = await this.db.query<ViewRow>(
      `select ${VIEW_COLUMNS}
         from public.orders o
         join public.deliveries d on d.tenant_id=o.tenant_id and d.branch_id=o.branch_id and d.order_id=o.id
        where o.tracking_token=$1::uuid and d.carrier='STORE'`,
      [trackingToken],
    );
    return { delivery: r.rows[0] ? view(r.rows[0]) : null };
  }
}
