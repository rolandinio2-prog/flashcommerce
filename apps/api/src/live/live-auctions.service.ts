import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnModuleDestroy,
  UnauthorizedException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';

import { CustomerRecoveryService } from '../commerce/order/customer-recovery.service';
import { DatabaseService } from '../core/database/database.service';
import type { StaffSessionPrincipal } from '../core/staff/staff.types';

type Staff = Pick<StaffSessionPrincipal, 'tenantId' | 'branchId' | 'userId'>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cents = (n: number) => Math.round(n * 100) / 100;
const uuid = (v: unknown, field: string) => {
  if (typeof v !== 'string' || !UUID.test(v))
    throw new BadRequestException(`${field} no es válido.`);
  return v;
};
function money(v: unknown, field: string): number {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || n > 1_000_000)
    throw new BadRequestException(`${field} no es válido.`);
  return cents(n);
}
function int(
  v: unknown,
  field: string,
  min: number,
  max: number,
  fallback: number,
): number {
  if (v === undefined || v === null || v === '') return fallback;
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max)
    throw new BadRequestException(`${field}: de ${min} a ${max}.`);
  return n;
}

interface AuctionRow {
  id: string;
  session_id: string;
  product_id: string;
  product_name: string;
  image_url: string | null;
  start_price: string;
  min_increment: string;
  duration_seconds: number;
  payment_minutes: number;
  status: 'DRAFT' | 'RUNNING' | 'CLOSED' | 'CANCELLED';
  current_price: string | null;
  bid_count: number;
  started_at: string | null;
  ends_at: string | null;
  closed_at: string | null;
  outcome: 'NO_BIDS' | 'PENDING_PAYMENT' | 'PAID' | 'UNPAID' | null;
  payment_deadline: string | null;
  winner_name: string | null;
  winner_customer_account_id: string | null;
  order_number: string | null;
  tracking_token: string | null;
  now: string;
}
const AUCTION_SELECT = `select a.id::text, a.session_id::text, a.product_id::text, p.name as product_name, p.image_url,
  a.start_price::text, a.min_increment::text, a.duration_seconds, a.payment_minutes, a.status, a.current_price::text,
  a.bid_count, a.started_at::text, a.ends_at::text, a.closed_at::text, a.outcome, a.payment_deadline::text,
  (select b.bidder_name from public.live_auction_bids b where b.id=a.winning_bid_id) as winner_name,
  a.winner_customer_account_id::text, o.order_number::text, o.tracking_token::text, clock_timestamp()::text as now
  from public.live_auctions a
  join public.products p on p.tenant_id=a.tenant_id and p.id=a.product_id
  left join public.orders o on o.tenant_id=a.tenant_id and o.id=a.order_id`;

/**
 * R5b: auctions in a live session. The database clock is the only clock: bids after ends_at are refused,
 * and a bid in the last extend_window_seconds pushes ends_at to now + extend_by_seconds.
 */
@Injectable()
export class LiveAuctionsService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(LiveAuctionsService.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<unknown> | undefined;
  private stopped = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly recovery: CustomerRecoveryService,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.LIVE_AUCTION_SCHEDULER === 'off') return;
    this.timer = setInterval(() => void this.tick(), 3000);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  /** Closes due auctions and settles payment deadlines. Idempotent; also called before reads. */
  tick() {
    if (this.stopped) return Promise.resolve();
    if (this.running) return this.running;
    const work = this.closeDue()
      .then(() => this.settlePayments())
      .catch((e: unknown) =>
        this.logger.error(
          `LIVE_AUCTION_TICK_FAILED: ${e instanceof Error ? e.message : 'unknown'}`,
        ),
      )
      .finally(() => (this.running = undefined));
    this.running = work;
    return work;
  }

  private view(a: AuctionRow) {
    const current = a.current_price == null ? null : Number(a.current_price);
    const nextMin =
      current == null
        ? Number(a.start_price)
        : cents(current + Number(a.min_increment));
    return {
      id: a.id,
      sessionId: a.session_id,
      product: {
        id: a.product_id,
        name: a.product_name,
        imageUrl: a.image_url,
      },
      startPrice: Number(a.start_price),
      minIncrement: Number(a.min_increment),
      durationSeconds: a.duration_seconds,
      paymentMinutes: a.payment_minutes,
      status: a.status,
      currentPrice: current,
      nextMinimumBid: nextMin,
      bidCount: a.bid_count,
      startedAt: a.started_at,
      endsAt: a.ends_at,
      serverNow: a.now,
      closedAt: a.closed_at,
      outcome: a.outcome,
      paymentDeadline: a.payment_deadline,
      winnerName: a.winner_name,
      orderNumber: a.order_number == null ? null : Number(a.order_number),
    };
  }

  private async one(
    c: { query: DatabaseService['query'] },
    tenantId: string,
    id: string,
  ) {
    const r = await c.query<AuctionRow>(
      `${AUCTION_SELECT} where a.tenant_id=$1::uuid and a.id=$2::uuid`,
      [tenantId, id],
    );
    if (!r.rowCount) throw new NotFoundException('Subasta no encontrada.');
    return r.rows[0];
  }

  // ------------------------------------------------------------------ staff

  private async session(c: PoolClient, staff: Staff, sessionId: string) {
    const s = await c.query<{ status: string }>(
      'select status from public.live_sessions where tenant_id=$1::uuid and branch_id=$2::uuid and id=$3::uuid for update',
      [staff.tenantId, staff.branchId, uuid(sessionId, 'sessionId')],
    );
    if (!s.rowCount) throw new NotFoundException('Sesión no encontrada.');
    return s.rows[0];
  }

  async list(staff: Staff, sessionId: string) {
    await this.tick();
    const r = await this.db.query<AuctionRow>(
      `${AUCTION_SELECT} where a.tenant_id=$1::uuid and a.branch_id=$2::uuid and a.session_id=$3::uuid order by a.created_at desc`,
      [staff.tenantId, staff.branchId, uuid(sessionId, 'sessionId')],
    );
    return { auctions: r.rows.map((a) => this.view(a)) };
  }

  async create(
    staff: Staff,
    sessionId: string,
    input: {
      productId?: unknown;
      startPrice?: unknown;
      minIncrement?: unknown;
      durationSeconds?: unknown;
      paymentMinutes?: unknown;
    },
  ) {
    const productId = uuid(input?.productId, 'productId');
    const startPrice = money(input?.startPrice, 'Precio base');
    const minIncrement = money(input?.minIncrement, 'Incremento mínimo');
    const duration = int(
      input?.durationSeconds,
      'Duración (segundos)',
      30,
      3600,
      120,
    );
    const payment = int(
      input?.paymentMinutes,
      'Plazo de pago (minutos)',
      5,
      1440,
      30,
    );
    return this.db.withTransaction(async (c) => {
      const s = await this.session(c, staff, sessionId);
      if (s.status === 'ENDED')
        throw new ConflictException('El vivo ya terminó.');
      const p = await c.query(
        'select 1 from public.products where tenant_id=$1::uuid and id=$2::uuid and active',
        [staff.tenantId, productId],
      );
      if (!p.rowCount)
        throw new BadRequestException(
          'El producto no existe o no está activo.',
        );
      const r = await c.query<{ id: string }>(
        `insert into public.live_auctions (tenant_id, branch_id, session_id, product_id, start_price, min_increment, duration_seconds, payment_minutes, created_by_staff_user_id)
         values ($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5,$6,$7,$8,$9::uuid) returning id::text`,
        [
          staff.tenantId,
          staff.branchId,
          sessionId,
          productId,
          startPrice,
          minIncrement,
          duration,
          payment,
          staff.userId,
        ],
      );
      return this.view(await this.one(c, staff.tenantId, r.rows[0].id));
    });
  }

  async start(staff: Staff, auctionId: string) {
    const id = uuid(auctionId, 'id');
    return this.db.withTransaction(async (c) => {
      const a = await c.query<{
        session_id: string;
        product_id: string;
        status: string;
      }>(
        'select session_id::text, product_id::text, status from public.live_auctions where tenant_id=$1::uuid and branch_id=$2::uuid and id=$3::uuid for update',
        [staff.tenantId, staff.branchId, id],
      );
      if (!a.rowCount) throw new NotFoundException('Subasta no encontrada.');
      if (a.rows[0].status !== 'DRAFT')
        throw new ConflictException('La subasta ya se inició.');
      const s = await this.session(c, staff, a.rows[0].session_id);
      if (s.status !== 'LIVE')
        throw new ConflictException('Inicia el vivo antes de la subasta.');
      const other = await c.query(
        "select 1 from public.live_auctions where session_id=$1::uuid and status='RUNNING'",
        [a.rows[0].session_id],
      );
      if (other.rowCount)
        throw new ConflictException(
          'Ya hay una subasta en curso en este vivo.',
        );
      const held = await this.takeUnit(c, staff, a.rows[0].product_id);
      await c.query(
        `update public.live_auctions set status='RUNNING', started_at=clock_timestamp(), stock_held=$2,
           ends_at=clock_timestamp() + make_interval(secs => duration_seconds), updated_at=now() where id=$1::uuid`,
        [id, held],
      );
      return this.view(await this.one(c, staff.tenantId, id));
    });
  }

  /** The garment on auction leaves the store's stock while the auction runs. False: its stock is not tracked. */
  private async takeUnit(c: PoolClient, staff: Staff, productId: string) {
    const scope = [staff.tenantId, staff.branchId, productId];
    const taken = await c.query(
      `update public.branch_products set available_quantity=available_quantity-1
        where tenant_id=$1::uuid and branch_id=$2::uuid and product_id=$3::uuid and available_quantity >= 1`,
      scope,
    );
    if (taken.rowCount) return true;
    const tracked = await c.query(
      `select 1 from public.branch_products
        where tenant_id=$1::uuid and branch_id=$2::uuid and product_id=$3::uuid and available_quantity is not null`,
      scope,
    );
    if (tracked.rowCount)
      throw new ConflictException(
        'Ya no quedan unidades de este producto para subastar.',
      );
    return false;
  }

  /** The auction ended without a winner: its unit goes back on sale. */
  private async returnUnit(c: PoolClient, auctionId: string) {
    const held = await c.query(
      'update public.live_auctions set stock_held=false where id=$1::uuid and stock_held',
      [auctionId],
    );
    if (!held.rowCount) return;
    await c.query(
      `update public.branch_products bp set available_quantity=bp.available_quantity+1
         from public.live_auctions a
        where a.id=$1::uuid and bp.tenant_id=a.tenant_id and bp.branch_id=a.branch_id and bp.product_id=a.product_id
          and bp.available_quantity is not null`,
      [auctionId],
    );
  }

  async cancel(staff: Staff, auctionId: string) {
    const id = uuid(auctionId, 'id');
    return this.db.withTransaction(async (c) => {
      const r = await c.query(
        "update public.live_auctions set status='CANCELLED', closed_at=clock_timestamp(), updated_at=now() where tenant_id=$1::uuid and branch_id=$2::uuid and id=$3::uuid and status in ('DRAFT','RUNNING')",
        [staff.tenantId, staff.branchId, id],
      );
      if (!r.rowCount)
        throw new ConflictException(
          'Solo se puede cancelar una subasta sin cerrar.',
        );
      await this.returnUnit(c, id);
      return this.view(await this.one(c, staff.tenantId, id));
    });
  }

  // ----------------------------------------------------------------- public

  /** The running auction of a live session, or the latest finished one, with the top bids. */
  async publicState(sessionId: string) {
    await this.tick();
    const sid = uuid(sessionId, 'sessionId');
    const r = await this.db.query<AuctionRow & { tenant_id: string }>(
      `${AUCTION_SELECT.replace('select a.id::text,', 'select a.tenant_id::text, a.id::text,')}
        where a.session_id=$1::uuid and a.status in ('RUNNING','CLOSED') order by (a.status='RUNNING') desc, a.closed_at desc nulls last limit 1`,
      [sid],
    );
    if (!r.rowCount) return { auction: null, bids: [] };
    const a = r.rows[0];
    const bids = await this.db.query<{
      id: string;
      bidder_name: string;
      amount: string;
      created_at: string;
    }>(
      'select id::text, bidder_name, amount::text, created_at::text from public.live_auction_bids b where auction_id=$1::uuid order by b.id desc limit 5',
      [a.id],
    );
    return {
      auction: this.view(a),
      bids: bids.rows.map((b) => ({
        id: b.id,
        bidder: b.bidder_name,
        amount: Number(b.amount),
        at: b.created_at,
      })),
    };
  }

  private async customer(cookie: string | undefined) {
    const raw = this.recovery.extractCustomerRecoverySessionToken(cookie);
    const who = raw
      ? await this.recovery.findCustomerRecoverySessionByToken(raw)
      : null;
    if (!who)
      throw new UnauthorizedException('Ingresa con tu teléfono para pujar.');
    return who;
  }

  async bid(
    auctionId: string,
    input: { amount?: unknown },
    cookie: string | undefined,
  ) {
    const id = uuid(auctionId, 'id');
    const amount = money(input?.amount, 'Monto');
    const who = await this.customer(cookie);
    return this.db.withTransaction(async (c) => {
      const r = await c.query<{
        status: string;
        start_price: string;
        min_increment: string;
        current_price: string | null;
        open: boolean;
        remaining: number;
        extend_window_seconds: number;
      }>(
        `select status, start_price::text, min_increment::text, current_price::text, (ends_at > clock_timestamp()) as open,
                extract(epoch from (ends_at - clock_timestamp()))::float8 as remaining, extend_window_seconds
           from public.live_auctions where id=$1::uuid and tenant_id=$2::uuid for update`,
        [id, who.tenant_id],
      );
      if (!r.rowCount) throw new NotFoundException('Subasta no encontrada.');
      const a = r.rows[0];
      if (a.status !== 'RUNNING' || !a.open)
        throw new ConflictException('La subasta ya cerró.');
      const blocked = await c.query(
        'select 1 from public.live_chat_blocks where tenant_id=$1::uuid and customer_account_id=$2::uuid',
        [who.tenant_id, who.customer_account_id],
      );
      if (blocked.rowCount)
        throw new ForbiddenException(
          'No puedes participar en los vivos de este negocio.',
        );
      const min =
        a.current_price == null
          ? Number(a.start_price)
          : cents(Number(a.current_price) + Number(a.min_increment));
      if (amount < min)
        throw new ConflictException(
          `La puja mínima ahora es Bs ${Number.isInteger(min) ? min : min.toFixed(2)}.`,
        );
      if (amount > Math.max(min * 20, min + 10_000))
        throw new BadRequestException('Revisa el monto: es demasiado alto.');
      const acct = await c.query<{ full_name: string | null }>(
        'select full_name from public.customer_accounts where id=$1::uuid',
        [who.customer_account_id],
      );
      const name = (
        acct.rows[0]?.full_name?.trim().split(/\s+/)[0] ||
        `Cliente ${who.phone_normalized.slice(-2)}`
      ).slice(0, 60);
      const b = await c.query<{ id: string; created_at: string }>(
        'insert into public.live_auction_bids (tenant_id, auction_id, customer_account_id, bidder_name, amount) values ($1::uuid,$2::uuid,$3::uuid,$4,$5) returning id::text, created_at::text',
        [who.tenant_id, id, who.customer_account_id, name, amount],
      );
      // Anti-sniping: a bid in the final seconds extends the auction.
      await c.query(
        `update public.live_auctions set current_price=$2, bid_count=bid_count+1, updated_at=now(),
           ends_at = case when ends_at - clock_timestamp() < make_interval(secs => extend_window_seconds)
                          then clock_timestamp() + make_interval(secs => extend_by_seconds) else ends_at end
         where id=$1::uuid`,
        [id, amount],
      );
      return {
        id: b.rows[0].id,
        bidder: name,
        amount,
        at: b.rows[0].created_at,
        extended: a.remaining < a.extend_window_seconds,
      };
    });
  }

  /** What the signed-in customer won in this auction, with the order to pay. */
  async myResult(auctionId: string, cookie: string | undefined) {
    const id = uuid(auctionId, 'id');
    const who = await this.customer(cookie);
    await this.tick();
    const a = await this.one(this.db, who.tenant_id, id);
    if (a.winner_customer_account_id !== who.customer_account_id)
      return { won: false };
    return {
      won: true,
      outcome: a.outcome,
      amount: Number(a.current_price),
      trackingToken: a.tracking_token,
      orderNumber: Number(a.order_number),
      paymentDeadline: a.payment_deadline,
    };
  }

  // ---------------------------------------------------------------- closing

  /** Closes auctions past ends_at: no bids, or an order for the highest bidder at the winning price. */
  private async closeDue() {
    await this.db.withTransaction(async (c) => {
      const due = await c.query<{
        id: string;
        tenant_id: string;
        branch_id: string;
        session_id: string;
        product_id: string;
        payment_minutes: number;
      }>(
        `select id::text, tenant_id::text, branch_id::text, session_id::text, product_id::text, payment_minutes from public.live_auctions
          where status='RUNNING' and ends_at <= clock_timestamp() order by ends_at limit 20 for update skip locked`,
      );
      for (const a of due.rows) {
        const top = await c.query<{
          id: string;
          customer_account_id: string;
          bidder_name: string;
          amount: string;
        }>(
          // b.amount is the number; a bare «amount» would be the text of the select, where 95 beats 100.
          'select id::text, customer_account_id::text, bidder_name, amount::text from public.live_auction_bids b where auction_id=$1::uuid order by b.amount desc, b.id asc limit 1',
          [a.id],
        );
        if (!top.rowCount) {
          await c.query(
            "update public.live_auctions set status='CLOSED', outcome='NO_BIDS', closed_at=clock_timestamp(), updated_at=now() where id=$1::uuid",
            [a.id],
          );
          await this.returnUnit(c, a.id);
          continue;
        }
        const w = top.rows[0];
        const person = await c.query<{
          full_name: string | null;
          phone_normalized: string;
        }>(
          'select full_name, phone_normalized from public.customer_accounts where id=$1::uuid',
          [w.customer_account_id],
        );
        const product = await c.query<{ name: string; sku: string | null }>(
          'select name, sku from public.products where tenant_id=$1::uuid and id=$2::uuid',
          [a.tenant_id, a.product_id],
        );
        const order = await c.query<{ id: string }>(
          `insert into public.orders (tenant_id, branch_id, order_type, status, payment_status, order_origin, currency,
                                      subtotal, discount_total, delivery_fee, total, customer_name, customer_phone, customer_notes, live_session_id)
           values ($1::uuid,$2::uuid,'TAKEAWAY','PENDING','PENDING','LIVE_AUCTION','BOB',$3,0,0,$3,$4,$5,$6,$7::uuid) returning id::text`,
          [
            a.tenant_id,
            a.branch_id,
            w.amount,
            (person.rows[0]?.full_name || w.bidder_name).slice(0, 150),
            person.rows[0]?.phone_normalized ?? null,
            'Ganado en subasta en vivo',
            a.session_id,
          ],
        );
        await c.query(
          `insert into public.order_items (tenant_id, order_id, product_id, sku_snapshot, name_snapshot, quantity, unit_price, line_total, currency)
           values ($1::uuid,$2::uuid,$3::uuid,$4,$5,1,$6,$6,'BOB')`,
          [
            a.tenant_id,
            order.rows[0].id,
            a.product_id,
            product.rows[0]?.sku ?? null,
            (product.rows[0]?.name ?? 'Producto').slice(0, 150),
            w.amount,
          ],
        );
        await c.query(
          `update public.live_auctions set status='CLOSED', outcome='PENDING_PAYMENT', closed_at=clock_timestamp(), winning_bid_id=$2::bigint,
             winner_customer_account_id=$3::uuid, order_id=$4::uuid, current_price=$5,
             payment_deadline=clock_timestamp() + make_interval(mins => payment_minutes), updated_at=now() where id=$1::uuid`,
          [a.id, w.id, w.customer_account_id, order.rows[0].id, w.amount],
        );
        // The unit held by the auction passes to the winner's order until the payment deadline.
        await c.query(
          `insert into public.stock_reservations (tenant_id, branch_id, order_id, product_id, quantity, status, expires_at)
           select tenant_id, branch_id, order_id, product_id, 1, 'HELD', payment_deadline
             from public.live_auctions where id=$1::uuid and stock_held`,
          [a.id],
        );
        await c.query(
          'update public.live_auctions set stock_held=false where id=$1::uuid',
          [a.id],
        );
        this.logger.log(
          `LIVE_AUCTION_CLOSED auction=${a.id} winner_bid=${w.id}`,
        );
      }
    });
  }

  /** PAID once the order is paid; UNPAID when the deadline passes first (the business decides next). */
  private async settlePayments() {
    await this.db.query(
      `update public.live_auctions a set outcome='PAID', updated_at=now() from public.orders o
        where a.outcome in ('PENDING_PAYMENT','UNPAID') and o.tenant_id=a.tenant_id and o.id=a.order_id and o.payment_status='PAID' and o.status<>'CANCELLED'`,
    );
    await this.db.query(
      "update public.live_auctions set outcome='UNPAID', updated_at=now() where outcome='PENDING_PAYMENT' and payment_deadline < clock_timestamp()",
    );
  }
}
