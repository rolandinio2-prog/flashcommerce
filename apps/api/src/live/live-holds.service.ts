import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';

import { reserveOrderStock } from '../commerce/order/stock-reservation';
import { DatabaseService } from '../core/database/database.service';
import type { StaffSessionPrincipal } from '../core/staff/staff.types';
import { hasOpenQr } from '../payments/open-qr';

type Staff = Pick<StaffSessionPrincipal, 'tenantId' | 'branchId' | 'userId'>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOLDER = /^[A-Za-z0-9_-]{16,64}$/;
const EXTRA_MINUTES = 5;

const uuid = (v: unknown, field: string) => {
  if (typeof v !== 'string' || !UUID.test(v))
    throw new BadRequestException(`${field} no es válido.`);
  return v;
};

/** The phone's own random id, kept in its storage; only its hash is stored. */
export function holderHash(v: unknown): string {
  if (typeof v !== 'string' || !HOLDER.test(v))
    throw new BadRequestException('No pudimos reconocer este teléfono.');
  return createHash('sha256').update(v).digest('hex');
}

/** Bolivian mobile: 8 digits starting with 6 or 7, with or without +591. */
export function holdPhone(v: unknown): string {
  const digits = typeof v === 'string' ? v.replace(/\D/g, '') : '';
  const local =
    digits.length === 11 && digits.startsWith('591') ? digits.slice(3) : digits;
  if (!/^[67]\d{7}$/.test(local))
    throw new BadRequestException(
      'Escribe tu celular de 8 dígitos, por ejemplo 70123456.',
    );
  return local;
}

export function holdName(v: unknown): string {
  const name = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  if (name.length < 2 || name.length > 80)
    throw new BadRequestException('Escribe tu nombre.');
  return name;
}

export function holdMinutes(v: unknown): number {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 5 || n > 30)
    throw new BadRequestException('El tiempo para pagar va de 5 a 30 minutos.');
  return n;
}

interface HoldRow {
  order_id: string;
  customer_name: string;
  customer_phone: string;
  deadline: string;
  status: 'HELD' | 'PAID' | 'CONFIRMED' | 'EXPIRED';
  total: string;
  order_number: string;
  tracking_token: string;
  items: { productId: string; name: string; price: number }[];
  now: string;
}
const HOLD_SELECT = `select h.order_id::text, h.customer_name, h.customer_phone, h.deadline::text, h.status,
  o.total::text, o.order_number::text, o.tracking_token::text, clock_timestamp()::text as now,
  coalesce((select json_agg(json_build_object('productId', i.product_id::text, 'name', i.name_snapshot, 'price', i.unit_price::float8) order by i.created_at)
     from public.order_items i where i.tenant_id=o.tenant_id and i.order_id=o.id), '[]'::json) as items
  from public.live_hold_orders h
  join public.orders o on o.tenant_id=h.tenant_id and o.id=h.order_id`;

/**
 * V3 «Lo quiero»: a customer reserves the pinned garment during a live. All her garments of one live go
 * into one pending order whose units stay held until a shared deadline; unpaid orders are cancelled then
 * and the stock trigger returns the units.
 */
@Injectable()
export class LiveHoldsService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(LiveHoldsService.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<unknown> | undefined;
  private stopped = false;

  constructor(private readonly db: DatabaseService) {}

  onApplicationBootstrap(): void {
    if (process.env.LIVE_HOLD_SCHEDULER === 'off') return;
    this.timer = setInterval(() => void this.tick(), 5000);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  /** Marks paid holds and cancels unpaid ones past their deadline, once their QR can no longer be paid. Idempotent. */
  tick() {
    if (this.stopped) return Promise.resolve();
    if (this.running) return this.running;
    const work = this.settle()
      .catch((e: unknown) =>
        this.logger.error(
          `LIVE_HOLD_TICK_FAILED: ${e instanceof Error ? e.message : 'unknown'}`,
        ),
      )
      .finally(() => (this.running = undefined));
    this.running = work;
    return work;
  }

  private async settle() {
    await this.db.query(
      `update public.live_hold_orders h set status='PAID', updated_at=now() from public.orders o
        where h.status in ('HELD','EXPIRED') and o.tenant_id=h.tenant_id and o.id=h.order_id and o.payment_status='PAID' and o.status<>'CANCELLED'`,
    );
    await this.db.withTransaction(async (c) => {
      const due = await c.query<{ order_id: string; tenant_id: string }>(
        `select order_id::text, tenant_id::text from public.live_hold_orders
          where status='HELD' and deadline <= clock_timestamp() order by deadline limit 50 for update skip locked`,
      );
      for (const h of due.rows) {
        // `createQrPayment` locks the order too, so no QR appears between the check and the cancellation.
        await c.query(
          'select 1 from public.orders where tenant_id=$1::uuid and id=$2::uuid for update',
          [h.tenant_id, h.order_id],
        );
        if (await hasOpenQr(c, h.order_id)) {
          // Someone may be paying right now: the units wait with the order.
          await c.query(
            `update public.stock_reservations set expires_at=greatest(expires_at, now() + interval '2 minutes')
              where tenant_id=$1::uuid and order_id=$2::uuid and status='HELD'`,
            [h.tenant_id, h.order_id],
          );
          continue;
        }
        const o = await c.query(
          `update public.orders set status='CANCELLED', updated_at=now()
            where tenant_id=$1::uuid and id=$2::uuid and status='PENDING' and payment_status is distinct from 'PAID'`,
          [h.tenant_id, h.order_id],
        );
        await c.query(
          `update public.live_hold_orders set status=$2, updated_at=now() where order_id=$1::uuid`,
          [h.order_id, o.rowCount ? 'EXPIRED' : 'PAID'],
        );
      }
    });
  }

  private view(h: HoldRow) {
    return {
      orderId: h.order_id,
      customerName: h.customer_name,
      customerPhone: h.customer_phone,
      status: h.status,
      deadline: h.deadline,
      serverNow: h.now,
      total: Number(h.total),
      orderNumber: Number(h.order_number),
      items: h.items,
    };
  }

  // ----------------------------------------------------------------- public

  /** «Apartar»: adds one unit of the chosen garment to the customer's open order of this live. */
  async hold(
    sessionId: string,
    input: {
      productId?: unknown;
      name?: unknown;
      phone?: unknown;
      holder?: unknown;
    },
  ) {
    const sid = uuid(sessionId, 'sessionId');
    const productId = uuid(input?.productId, 'productId');
    const name = holdName(input?.name);
    const phone = holdPhone(input?.phone);
    const holder = holderHash(input?.holder);
    await this.tick();
    return this.db.withTransaction(async (c) => {
      const s = await c.query<{
        tenant_id: string;
        branch_id: string;
        status: string;
        hold_minutes: number;
      }>(
        'select tenant_id::text, branch_id::text, status, hold_minutes from public.live_sessions where id=$1::uuid for update',
        [sid],
      );
      if (!s.rowCount) throw new NotFoundException('Vivo no encontrado.');
      const { tenant_id, branch_id, status, hold_minutes } = s.rows[0];
      if (status !== 'LIVE')
        throw new ConflictException(
          'El vivo ya terminó: ya no se puede apartar.',
        );
      const p = await c.query<{
        name: string;
        sku: string | null;
        price: string | null;
      }>(
        `select p.name as name, p.sku,
                coalesce(bp.price, pbp.price)::text as price
           from public.products p
           join public.branch_products bp on bp.tenant_id=p.tenant_id and bp.branch_id=$3::uuid and bp.product_id=p.id and bp.is_available
           left join public.branch_products pbp on pbp.tenant_id=p.tenant_id and pbp.branch_id=$3::uuid and pbp.product_id=p.presentation_parent_id
          where p.tenant_id=$1::uuid and p.id=$2::uuid and p.active
            and exists (select 1 from public.live_session_products lp where lp.session_id=$4::uuid
                          and lp.product_id = coalesce(p.presentation_parent_id, p.id))`,
        [tenant_id, productId, branch_id, sid],
      );
      if (!p.rowCount || p.rows[0].price == null)
        throw new ConflictException('Esta prenda ya no está disponible.');
      const price = Number(p.rows[0].price);
      const label = p.rows[0].name.slice(0, 150);

      const open = await c.query<{ order_id: string; seconds: number }>(
        `select order_id::text, greatest(extract(epoch from (deadline - clock_timestamp())), 0)::float8 as seconds
           from public.live_hold_orders where session_id=$1::uuid and holder_hash=$2 and status='HELD' for update`,
        [sid, holder],
      );
      let orderId: string;
      let minutes: number;
      if (open.rowCount) {
        orderId = open.rows[0].order_id;
        // `createQrPayment` locks the order too: the total cannot change under a QR that is being made or paid.
        const o = await c.query<{ free: boolean }>(
          `select (status='PENDING' and payment_status is distinct from 'PAID') as free
             from public.orders where tenant_id=$1::uuid and id=$2::uuid for update`,
          [tenant_id, orderId],
        );
        if (!o.rows[0]?.free)
          throw new ConflictException(
            'Tu apartado acaba de cambiar. Espera unos segundos y vuelve a intentarlo.',
          );
        if (await hasOpenQr(c, orderId))
          throw new ConflictException(
            'Tu apartado ya tiene un QR para pagar. Págalo primero y después aparta otra prenda.',
          );
        // Joins the same deadline (at least one minute so the unit is really held).
        minutes = Math.max(1, Math.ceil(open.rows[0].seconds / 60));
        const dup = await c.query(
          'select 1 from public.order_items where tenant_id=$1::uuid and order_id=$2::uuid and product_id=$3::uuid',
          [tenant_id, orderId, productId],
        );
        if (dup.rowCount)
          throw new ConflictException(
            'Ya apartaste esta prenda en esa talla y color.',
          );
      } else {
        minutes = hold_minutes;
        const o = await c.query<{ id: string }>(
          `insert into public.orders (tenant_id, branch_id, order_type, status, payment_status, order_origin, currency,
                                      subtotal, discount_total, delivery_fee, total, customer_name, customer_phone, customer_notes, live_session_id)
           values ($1::uuid,$2::uuid,'TAKEAWAY','PENDING','PENDING','LIVE_HOLD','BOB',0,0,0,0,$3,$4,'Apartado en el vivo',$5::uuid) returning id::text`,
          [tenant_id, branch_id, name, phone, sid],
        );
        orderId = o.rows[0].id;
        await c.query(
          `insert into public.live_hold_orders (order_id, tenant_id, branch_id, session_id, holder_hash, customer_name, customer_phone, deadline)
           values ($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5,$6,$7, clock_timestamp() + make_interval(mins => $8))`,
          [
            orderId,
            tenant_id,
            branch_id,
            sid,
            holder,
            name,
            phone,
            hold_minutes,
          ],
        );
      }
      await reserveOrderStock(
        c,
        {
          tenantId: tenant_id,
          branchId: branch_id,
          orderId,
          quantities: new Map([[productId, 1]]),
          names: new Map([[productId, label]]),
        },
        minutes,
      ).catch((e: unknown) => {
        if (e instanceof ConflictException)
          throw new ConflictException('Ya no quedan en esa talla y color.');
        throw e;
      });
      await c.query(
        `insert into public.order_items (tenant_id, order_id, product_id, sku_snapshot, name_snapshot, quantity, unit_price, line_total, currency)
         values ($1::uuid,$2::uuid,$3::uuid,$4,$5,1,$6,$6,'BOB')`,
        [tenant_id, orderId, productId, p.rows[0].sku, label, price],
      );
      await c.query(
        `update public.orders set subtotal=subtotal+$3, total=total+$3, updated_at=now() where tenant_id=$1::uuid and id=$2::uuid`,
        [tenant_id, orderId, price],
      );
      return this.mineIn(c, sid, holder);
    });
  }

  /** The customer's holds in this live: the open one first, then the latest closed one. */
  async mine(sessionId: string, input: { holder?: unknown }) {
    const sid = uuid(sessionId, 'sessionId');
    const holder = holderHash(input?.holder);
    await this.tick();
    return this.mineIn(this.db, sid, holder);
  }

  private async mineIn(
    c: { query: DatabaseService['query'] },
    sid: string,
    holder: string,
  ) {
    const r = await c.query<HoldRow>(
      `${HOLD_SELECT} where h.session_id=$1::uuid and h.holder_hash=$2
        order by (h.status='HELD') desc, h.created_at desc limit 1`,
      [sid, holder],
    );
    const h = r.rows[0];
    const s = await c.query<{ hold_minutes: number }>(
      'select hold_minutes from public.live_sessions where id=$1::uuid',
      [sid],
    );
    return {
      holdMinutes: s.rows[0]?.hold_minutes ?? 10,
      hold: h
        ? {
            ...this.view(h),
            trackingToken: h.tracking_token,
            customerPhone: undefined,
          }
        : null,
    };
  }

  // ------------------------------------------------------------------ staff

  async list(staff: Staff, sessionId: string) {
    const sid = uuid(sessionId, 'sessionId');
    await this.tick();
    const s = await this.db.query<{ hold_minutes: number }>(
      'select hold_minutes from public.live_sessions where tenant_id=$1::uuid and branch_id=$2::uuid and id=$3::uuid',
      [staff.tenantId, staff.branchId, sid],
    );
    if (!s.rowCount) throw new NotFoundException('Sesión no encontrada.');
    const r = await this.db.query<HoldRow>(
      `${HOLD_SELECT} where h.tenant_id=$1::uuid and h.branch_id=$2::uuid and h.session_id=$3::uuid
        order by (h.status='HELD') desc, h.deadline, h.created_at desc limit 200`,
      [staff.tenantId, staff.branchId, sid],
    );
    return {
      holdMinutes: s.rows[0].hold_minutes,
      holds: r.rows.map((h) => this.view(h)),
    };
  }

  async setMinutes(
    staff: Staff,
    sessionId: string,
    input: { minutes?: unknown },
  ) {
    const minutes = holdMinutes(input?.minutes);
    const r = await this.db.query(
      'update public.live_sessions set hold_minutes=$4, updated_at=now() where tenant_id=$1::uuid and branch_id=$2::uuid and id=$3::uuid',
      [staff.tenantId, staff.branchId, uuid(sessionId, 'sessionId'), minutes],
    );
    if (!r.rowCount) throw new NotFoundException('Sesión no encontrada.');
    return { holdMinutes: minutes };
  }

  private async openHold(c: PoolClient, staff: Staff, orderId: string) {
    const r = await c.query<{ status: string }>(
      `select status from public.live_hold_orders where tenant_id=$1::uuid and branch_id=$2::uuid and order_id=$3::uuid for update`,
      [staff.tenantId, staff.branchId, uuid(orderId, 'orderId')],
    );
    if (!r.rowCount) throw new NotFoundException('Apartado no encontrado.');
    if (r.rows[0].status !== 'HELD')
      throw new ConflictException(
        'Este apartado ya no está esperando el pago.',
      );
  }

  /** «Dar 5 min más»: moves the deadline and the held units together. */
  async extend(staff: Staff, orderId: string) {
    await this.db.withTransaction(async (c) => {
      await this.openHold(c, staff, orderId);
      await c.query(
        `update public.live_hold_orders set deadline=greatest(deadline, clock_timestamp()) + make_interval(mins => $2), updated_at=now()
          where order_id=$1::uuid`,
        [orderId, EXTRA_MINUTES],
      );
      await c.query(
        `update public.stock_reservations set expires_at=greatest(expires_at, now()) + make_interval(mins => $3)
          where tenant_id=$1::uuid and order_id=$2::uuid and status='HELD'`,
        [staff.tenantId, orderId, EXTRA_MINUTES],
      );
    });
    return { extended: true };
  }

  /** «Confirmar sin pago»: the order goes on as confirmed and the units are kept (stock trigger commits them). */
  async confirm(staff: Staff, orderId: string) {
    await this.db.withTransaction(async (c) => {
      await this.openHold(c, staff, orderId);
      const o = await c.query(
        `update public.orders set status='CONFIRMED', updated_at=now()
          where tenant_id=$1::uuid and id=$2::uuid and status='PENDING'`,
        [staff.tenantId, orderId],
      );
      if (!o.rowCount)
        throw new ConflictException('El pedido ya cambió de estado.');
      await c.query(
        `update public.live_hold_orders set status='CONFIRMED', updated_at=now() where order_id=$1::uuid`,
        [orderId],
      );
    });
    return { confirmed: true };
  }
}
