import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { sign } from 'jsonwebtoken';
import type { PoolClient } from 'pg';

import { CustomerRecoveryService } from '../commerce/order/customer-recovery.service';
import { DatabaseService } from '../core/database/database.service';
import type { StaffSessionPrincipal } from '../core/staff/staff.types';
import { embedUrl, parseVideoUrl, type VideoProvider } from './live-video';
import { LiveFollowsService } from './live-follows.service';
import { thumbnailUrl, VIEWER_ID, ViewerCounter } from './live-viewers';

/** A live page asks for a new realtime pass before this one ends. */
const LIVE_REALTIME_TTL_SECONDS = 2 * 60 * 60;

type Staff = Pick<StaffSessionPrincipal, 'tenantId' | 'branchId' | 'userId'>;
type Db = Pick<DatabaseService, 'query'>;
/** A transaction client used through the same query signature as DatabaseService. */
const asDb = (c: PoolClient) => c as unknown as Db;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_FEATURED = 30;

interface SessionRow {
  id: string;
  title: string;
  video_provider: VideoProvider;
  video_url: string;
  video_ref: string | null;
  status: 'SCHEDULED' | 'LIVE' | 'ENDED';
  scheduled_for: string | null;
  started_at: string | null;
  ended_at: string | null;
  pinned_product_id: string | null;
  chat_enabled: boolean;
  created_at: string;
}
const SESSION_COLS = `id::text, title, video_provider, video_url, video_ref, status, scheduled_for::text, started_at::text,
  ended_at::text, pinned_product_id::text, chat_enabled, created_at::text`;

function text(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    throw new BadRequestException(`${field}: de 1 a ${max} caracteres.`);
  // eslint-disable-next-line no-control-regex -- rejects control characters in user input
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(value))
    throw new BadRequestException(`${field} no es válido.`);
  return value.trim();
}
const uuid = (v: unknown, field: string) => {
  if (typeof v !== 'string' || !UUID.test(v))
    throw new BadRequestException(`${field} no es válido.`);
  return v;
};

/** R5a: live selling sessions, featured products and a moderated chat. */
/** Optional start date of a scheduled live: empty or null means «no date». */
export function scheduleDate(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string') throw new BadRequestException('Fecha no válida.');
  const d = new Date(v);
  if (Number.isNaN(d.getTime()))
    throw new BadRequestException('Fecha no válida.');
  return d.toISOString();
}

@Injectable()
export class LiveService {
  private readonly viewers = new ViewerCounter();
  constructor(
    private readonly db: DatabaseService,
    private readonly recovery: CustomerRecoveryService,
    private readonly follows: LiveFollowsService,
  ) {}

  // ------------------------------------------------------------------ helpers

  private async assertLiveProduct(db: Db, tenantId: string) {
    const r = await db.query<{ ok: boolean }>(
      "select exists(select 1 from public.tenant_products where tenant_id=$1::uuid and product='LIVE' and status='ACTIVE') as ok",
      [tenantId],
    );
    if (!r.rows[0]?.ok)
      throw new ForbiddenException(
        'El producto Live no está activo para este negocio.',
      );
  }

  private view(s: SessionRow) {
    return {
      id: s.id,
      title: s.title,
      status: s.status,
      videoProvider: s.video_provider,
      videoUrl: s.video_url,
      embedUrl: s.video_ref ? embedUrl(s.video_provider, s.video_ref) : null,
      thumbnailUrl: thumbnailUrl(s.video_provider, s.video_ref),
      viewers: s.status === 'LIVE' ? this.viewers.count(s.id) : 0,
      scheduledFor: s.scheduled_for,
      startedAt: s.started_at,
      endedAt: s.ended_at,
      pinnedProductId: s.pinned_product_id,
      chatEnabled: s.chat_enabled,
      createdAt: s.created_at,
    };
  }

  /** Featured products with the branch's current price and availability. */
  private async products(
    db: Db,
    tenantId: string,
    branchId: string,
    sessionId: string,
  ) {
    const r = await db.query<{
      id: string;
      name: string;
      description: string | null;
      image_url: string | null;
      price: string | null;
      currency: string | null;
      available: boolean | null;
      active: boolean;
    }>(
      `select p.id::text, p.name, p.description, p.image_url, bp.price::text, bp.currency, bp.is_available as available, p.active
         from public.live_session_products lp
         join public.products p on p.tenant_id=lp.tenant_id and p.id=lp.product_id
         left join public.branch_products bp on bp.tenant_id=p.tenant_id and bp.branch_id=$2::uuid and bp.product_id=p.id
        where lp.tenant_id=$1::uuid and lp.session_id=$3::uuid
        order by lp.sort_order, p.name`,
      [tenantId, branchId, sessionId],
    );
    // V3: sizes and colours of each garment, so «Lo quiero» can pick one.
    const v = await db.query<{
      parent_id: string;
      id: string;
      size: string | null;
      color: string | null;
      color_hex: string | null;
      price: string | null;
      quantity: number | null;
      available: boolean;
    }>(
      `select c.presentation_parent_id::text as parent_id, c.id::text, c.variant_size as size, c.variant_color as color,
              c.variant_color_hex as color_hex, coalesce(cbp.price, pbp.price)::text as price, cbp.available_quantity as quantity,
              (c.active and cbp.is_available) as available
         from public.live_session_products lp
         join public.products c on c.tenant_id=lp.tenant_id and c.presentation_parent_id=lp.product_id
         join public.branch_products cbp on cbp.tenant_id=c.tenant_id and cbp.branch_id=$2::uuid and cbp.product_id=c.id and cbp.removed_at is null
         left join public.branch_products pbp on pbp.tenant_id=c.tenant_id and pbp.branch_id=$2::uuid and pbp.product_id=lp.product_id
        where lp.tenant_id=$1::uuid and lp.session_id=$3::uuid and (c.variant_size is not null or c.variant_color is not null)
        order by c.presentation_sort_order, c.name`,
      [tenantId, branchId, sessionId],
    );
    return r.rows.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      imageUrl: p.image_url,
      price: p.price == null ? null : Number(p.price),
      currency: p.currency ?? 'BOB',
      available: p.active && !!p.available && p.price != null,
      variants: v.rows
        .filter((x) => x.parent_id === p.id)
        .map((x) => ({
          id: x.id,
          size: x.size,
          color: x.color,
          colorHex: x.color_hex,
          price: x.price == null ? null : Number(x.price),
          available:
            x.available &&
            x.price != null &&
            (x.quantity == null || x.quantity > 0),
          left: x.quantity,
        })),
    }));
  }

  private async session(db: Db, staff: Staff, id: string, lock = false) {
    const r = await db.query<SessionRow>(
      `select ${SESSION_COLS} from public.live_sessions where tenant_id=$1::uuid and branch_id=$2::uuid and id=$3::uuid${lock ? ' for update' : ''}`,
      [staff.tenantId, staff.branchId, uuid(id, 'id')],
    );
    if (!r.rowCount) throw new NotFoundException('Sesión no encontrada.');
    return r.rows[0];
  }

  private async detail(db: Db, staff: Staff, id: string) {
    const s = await this.session(db, staff, id);
    return {
      ...this.view(s),
      products: await this.products(db, staff.tenantId, staff.branchId, s.id),
    };
  }

  // -------------------------------------------------------------------- staff

  async list(staff: Staff) {
    await this.assertLiveProduct(this.db, staff.tenantId);
    const r = await this.db.query<SessionRow & { featured: number }>(
      `select ${SESSION_COLS}, (select count(*)::int from public.live_session_products lp where lp.session_id=s.id) as featured
         from public.live_sessions s where tenant_id=$1::uuid and branch_id=$2::uuid order by created_at desc limit 30`,
      [staff.tenantId, staff.branchId],
    );
    return {
      sessions: r.rows.map((s) => ({
        ...this.view(s),
        featuredCount: s.featured,
      })),
      // L3: phones that follow the store's lives.
      followers: await this.follows.followers(staff.tenantId),
    };
  }

  async get(staff: Staff, id: string) {
    await this.assertLiveProduct(this.db, staff.tenantId);
    return this.detail(this.db, staff, id);
  }

  async create(
    staff: Staff,
    input: { title?: unknown; videoUrl?: unknown; scheduledFor?: unknown },
  ) {
    await this.assertLiveProduct(this.db, staff.tenantId);
    const title = text(input?.title, 'Título', 120);
    const video = parseVideoUrl(text(input?.videoUrl, 'Link del vivo', 500));
    if (!video)
      throw new BadRequestException(
        'Pega el link del vivo de YouTube, Facebook o TikTok.',
      );
    const scheduled = scheduleDate(input?.scheduledFor);
    const r = await this.db.query<{ id: string }>(
      `insert into public.live_sessions (tenant_id, branch_id, title, video_provider, video_url, video_ref, scheduled_for, created_by_staff_user_id)
       values ($1::uuid,$2::uuid,$3,$4,$5,$6,$7::timestamptz,$8::uuid) returning id::text`,
      [
        staff.tenantId,
        staff.branchId,
        title,
        video.provider,
        video.url,
        video.ref,
        scheduled,
        staff.userId,
      ],
    );
    return this.detail(this.db, staff, r.rows[0].id);
  }

  async update(
    staff: Staff,
    id: string,
    input: {
      title?: unknown;
      videoUrl?: unknown;
      productIds?: unknown;
      pinnedProductId?: unknown;
      chatEnabled?: unknown;
      scheduledFor?: unknown;
    },
  ) {
    await this.assertLiveProduct(this.db, staff.tenantId);
    return this.db.withTransaction(async (c) => {
      const s = await this.session(asDb(c), staff, id, true);
      if (s.status === 'ENDED')
        throw new ConflictException('La sesión ya terminó.');
      if (input?.scheduledFor !== undefined) {
        if (s.status !== 'SCHEDULED')
          throw new ConflictException(
            'El vivo ya empezó: no se puede reprogramar.',
          );
        await c.query(
          'update public.live_sessions set scheduled_for=$2::timestamptz, reminder_sent_at=null, updated_at=now() where id=$1::uuid',
          [s.id, scheduleDate(input.scheduledFor)],
        );
      }
      if (input?.title !== undefined)
        await c.query(
          'update public.live_sessions set title=$2, updated_at=now() where id=$1::uuid',
          [s.id, text(input.title, 'Título', 120)],
        );
      if (input?.videoUrl !== undefined) {
        const video = parseVideoUrl(text(input.videoUrl, 'Link del vivo', 500));
        if (!video)
          throw new BadRequestException(
            'Pega el link del vivo de YouTube, Facebook o TikTok.',
          );
        await c.query(
          'update public.live_sessions set video_provider=$2, video_url=$3, video_ref=$4, updated_at=now() where id=$1::uuid',
          [s.id, video.provider, video.url, video.ref],
        );
      }
      if (input?.chatEnabled !== undefined) {
        if (typeof input.chatEnabled !== 'boolean')
          throw new BadRequestException('chatEnabled no es válido.');
        await c.query(
          'update public.live_sessions set chat_enabled=$2, updated_at=now() where id=$1::uuid',
          [s.id, input.chatEnabled],
        );
      }
      if (input?.productIds !== undefined) {
        if (
          !Array.isArray(input.productIds) ||
          input.productIds.length > MAX_FEATURED
        )
          throw new BadRequestException(
            `Elige hasta ${MAX_FEATURED} productos.`,
          );
        const ids = [
          ...new Set(input.productIds.map((p) => uuid(p, 'productId'))),
        ];
        const ok = await c.query<{ id: string }>(
          'select id::text from public.products where tenant_id=$1::uuid and id = any($2::uuid[]) and active and presentation_parent_id is null',
          [staff.tenantId, ids],
        );
        if (ok.rowCount !== ids.length)
          throw new BadRequestException(
            'Algún producto no existe o no está activo.',
          );
        await c.query(
          'delete from public.live_session_products where session_id=$1::uuid',
          [s.id],
        );
        for (const [i, pid] of ids.entries())
          await c.query(
            'insert into public.live_session_products (tenant_id, session_id, product_id, sort_order) values ($1::uuid,$2::uuid,$3::uuid,$4)',
            [staff.tenantId, s.id, pid, i],
          );
        if (s.pinned_product_id && !ids.includes(s.pinned_product_id))
          await c.query(
            'update public.live_sessions set pinned_product_id=null where id=$1::uuid',
            [s.id],
          );
      }
      if (input?.pinnedProductId !== undefined) {
        const pid =
          input.pinnedProductId === null
            ? null
            : uuid(input.pinnedProductId, 'pinnedProductId');
        if (pid) {
          const f = await c.query(
            'select 1 from public.live_session_products where session_id=$1::uuid and product_id=$2::uuid',
            [s.id, pid],
          );
          if (!f.rowCount)
            throw new BadRequestException(
              'Solo puedes fijar un producto destacado.',
            );
        }
        await c.query(
          'update public.live_sessions set pinned_product_id=$2::uuid, updated_at=now() where id=$1::uuid',
          [s.id, pid],
        );
      }
      return this.detail(asDb(c), staff, s.id);
    });
  }

  async start(staff: Staff, id: string) {
    await this.assertLiveProduct(this.db, staff.tenantId);
    const started = await this.db.withTransaction(async (c) => {
      const s = await this.session(asDb(c), staff, id, true);
      if (s.status !== 'SCHEDULED')
        throw new ConflictException(
          'Solo se puede iniciar una sesión programada.',
        );
      const other = await c.query(
        "select 1 from public.live_sessions where tenant_id=$1::uuid and branch_id=$2::uuid and status='LIVE'",
        [staff.tenantId, staff.branchId],
      );
      if (other.rowCount)
        throw new ConflictException(
          'Ya hay un vivo en curso en esta sucursal. Termínalo primero.',
        );
      await c.query(
        "update public.live_sessions set status='LIVE', started_at=now(), updated_at=now() where id=$1::uuid",
        [s.id],
      );
      return this.detail(asDb(c), staff, s.id);
    });
    // L3: after commit, tell the phones that asked (never blocks or fails the start).
    void this.follows.notifyStart(started.id);
    return started;
  }

  async end(staff: Staff, id: string) {
    await this.assertLiveProduct(this.db, staff.tenantId);
    return this.db.withTransaction(async (c) => {
      const s = await this.session(asDb(c), staff, id, true);
      if (s.status === 'ENDED') return this.detail(asDb(c), staff, s.id);
      await c.query(
        "update public.live_sessions set status='ENDED', ended_at=now(), updated_at=now() where id=$1::uuid",
        [s.id],
      );
      this.viewers.forget(s.id);
      return this.detail(asDb(c), staff, s.id);
    });
  }

  async staffChat(staff: Staff, id: string, after?: string) {
    await this.assertLiveProduct(this.db, staff.tenantId);
    const s = await this.session(this.db, staff, id);
    const r = await this.db.query<{
      id: string;
      author_name: string;
      body: string;
      created_at: string;
      hidden_at: string | null;
      customer_account_id: string | null;
      blocked: boolean;
    }>(
      `select m.id::text, m.author_name, m.body, m.created_at::text, m.hidden_at::text, m.customer_account_id::text,
              exists(select 1 from public.live_chat_blocks b where b.tenant_id=m.tenant_id and b.customer_account_id=m.customer_account_id) as blocked
         from public.live_chat_messages m where m.session_id=$1::uuid and m.id > $2::bigint order by m.id desc limit 200`,
      [s.id, /^\d+$/.test(after ?? '') ? after : '0'],
    );
    return {
      messages: r.rows.reverse().map((m) => ({
        id: m.id,
        author: m.author_name,
        body: m.body,
        at: m.created_at,
        hidden: !!m.hidden_at,
        customerId: m.customer_account_id,
        blocked: m.blocked,
      })),
    };
  }

  async hideMessage(staff: Staff, id: string, messageId: string) {
    await this.assertLiveProduct(this.db, staff.tenantId);
    const s = await this.session(this.db, staff, id);
    if (!/^\d+$/.test(messageId))
      throw new BadRequestException('Mensaje no válido.');
    await this.db.query(
      'update public.live_chat_messages set hidden_at=coalesce(hidden_at, now()), hidden_by_staff_user_id=$3::uuid where session_id=$1::uuid and id=$2::bigint',
      [s.id, messageId, staff.userId],
    );
    return { hidden: true };
  }

  /** Blocks the author from the business's live chats and hides their messages in this session. */
  async blockAuthor(staff: Staff, id: string, customerId: string) {
    await this.assertLiveProduct(this.db, staff.tenantId);
    const s = await this.session(this.db, staff, id);
    const cid = uuid(customerId, 'customerId');
    await this.db.withTransaction(async (c) => {
      await c.query(
        'insert into public.live_chat_blocks (tenant_id, customer_account_id, blocked_by_staff_user_id) values ($1::uuid,$2::uuid,$3::uuid) on conflict do nothing',
        [staff.tenantId, cid, staff.userId],
      );
      await c.query(
        'update public.live_chat_messages set hidden_at=coalesce(hidden_at, now()), hidden_by_staff_user_id=$3::uuid where session_id=$1::uuid and customer_account_id=$2::uuid',
        [s.id, cid, staff.userId],
      );
    });
    return { blocked: true };
  }

  // ------------------------------------------------------------------- public

  /** The branch's live session on air, or the next scheduled one, with featured products. */
  /**
   * M1/M3 marketplace: the lives on air now and the auctions running in them, across every store with
   * the Live product (the home shows the first ones, «Todos los vivos» all). Public, read only, no customer data.
   */
  async marketplace() {
    const [lives, auctions, upcoming] = await Promise.all([
      this.db.query<{
        id: string;
        title: string;
        video_provider: string;
        video_ref: string | null;
        tenant_code: string;
        tenant_name: string;
        branch_code: string;
        logo: string | null;
        brand_color: string | null;
        started_at: string | null;
      }>(
        `select l.id::text, l.title, l.video_provider, l.video_ref, t.code as tenant_code, t.name as tenant_name,
                b.code as branch_code, tb.logo_image_id::text as logo, tb.brand_color, l.started_at::text
           from public.live_sessions l
           join public.tenants t on t.id = l.tenant_id and t.status = 'ACTIVE' and t.payments_status = 'VERIFIED'
           join public.branches b on b.tenant_id = l.tenant_id and b.id = l.branch_id and b.status = 'ACTIVE'
           left join public.tenant_branding tb on tb.tenant_id = t.id
          where l.status = 'LIVE'
            and exists(select 1 from public.tenant_products p where p.tenant_id=t.id and p.product='LIVE' and p.status='ACTIVE')
          order by l.started_at desc nulls last
          limit 100`,
      ),
      this.db.query<{
        id: string;
        session_id: string;
        product_name: string;
        image_url: string | null;
        price: string;
        bid_count: number;
        ends_at: string;
        tenant_code: string;
        tenant_name: string;
        branch_code: string;
      }>(
        `select a.id::text, a.session_id::text, p.name as product_name, p.image_url,
                coalesce(a.current_price, a.start_price)::text as price, a.bid_count, a.ends_at::text,
                t.code as tenant_code, t.name as tenant_name, b.code as branch_code
           from public.live_auctions a
           join public.live_sessions l on l.tenant_id = a.tenant_id and l.id = a.session_id and l.status = 'LIVE'
           join public.products p on p.tenant_id = a.tenant_id and p.id = a.product_id
           join public.tenants t on t.id = a.tenant_id and t.status = 'ACTIVE' and t.payments_status = 'VERIFIED'
           join public.branches b on b.tenant_id = a.tenant_id and b.id = a.branch_id and b.status = 'ACTIVE'
          where a.status = 'RUNNING' and a.ends_at > now()
            and exists(select 1 from public.tenant_products p2 where p2.tenant_id=t.id and p2.product='LIVE' and p2.status='ACTIVE')
          order by a.ends_at
          limit 100`,
      ),
      // T6: the next scheduled live of each branch; one more than an hour late is no longer announced.
      this.db.query<{
        id: string;
        title: string;
        scheduled_for: string;
        tenant_code: string;
        tenant_name: string;
        branch_code: string;
        logo: string | null;
        brand_color: string | null;
      }>(
        `select * from (
           select distinct on (l.tenant_id, l.branch_id) l.id::text, l.title, l.scheduled_for::text, l.scheduled_for as starts_at,
                  t.code as tenant_code, t.name as tenant_name, b.code as branch_code, tb.logo_image_id::text as logo, tb.brand_color
             from public.live_sessions l
             join public.tenants t on t.id = l.tenant_id and t.status = 'ACTIVE' and t.payments_status = 'VERIFIED'
             join public.branches b on b.tenant_id = l.tenant_id and b.id = l.branch_id and b.status = 'ACTIVE'
             left join public.tenant_branding tb on tb.tenant_id = t.id
            where l.status = 'SCHEDULED' and l.scheduled_for > now() - interval '1 hour'
              and not exists(select 1 from public.live_sessions x where x.tenant_id=l.tenant_id and x.branch_id=l.branch_id and x.status='LIVE')
              and exists(select 1 from public.tenant_products p where p.tenant_id=t.id and p.product='LIVE' and p.status='ACTIVE')
            order by l.tenant_id, l.branch_id, l.scheduled_for) u
          order by u.starts_at
          limit 12`,
      ),
    ]);
    const image = (id: string | null) =>
      id ? `/api/v1/catalog/images/${id}` : null;
    return {
      lives: lives.rows.map((l) => ({
        id: l.id,
        title: l.title,
        provider: l.video_provider,
        thumbnailUrl: thumbnailUrl(l.video_provider, l.video_ref),
        viewers: this.viewers.count(l.id),
        startedAt: l.started_at ? new Date(l.started_at).toISOString() : null,
        store: {
          code: l.tenant_code,
          name: l.tenant_name,
          branchCode: l.branch_code,
          logoUrl: image(l.logo),
          brandColor: l.brand_color,
        },
      })),
      auctions: auctions.rows.map((a) => ({
        id: a.id,
        sessionId: a.session_id,
        productName: a.product_name,
        imageUrl: a.image_url,
        price: Number(a.price),
        bidCount: a.bid_count,
        endsAt: new Date(a.ends_at).toISOString(),
        store: {
          code: a.tenant_code,
          name: a.tenant_name,
          branchCode: a.branch_code,
        },
      })),
      upcoming: upcoming.rows.map((u) => ({
        id: u.id,
        title: u.title,
        scheduledFor: new Date(u.scheduled_for).toISOString(),
        store: {
          code: u.tenant_code,
          name: u.tenant_name,
          branchCode: u.branch_code,
          logoUrl: image(u.logo),
          brandColor: u.brand_color,
        },
      })),
    };
  }

  async current(
    tenantCode: string | undefined,
    branchCode: string | undefined,
  ) {
    if (!CODE.test(tenantCode ?? '') || !CODE.test(branchCode ?? ''))
      throw new NotFoundException();
    const b = await this.db.query<{
      tenant_id: string;
      branch_id: string;
      tenant_name: string;
      branch_name: string;
      logo: string | null;
      brand_color: string | null;
    }>(
      `select t.id::text as tenant_id, b.id::text as branch_id, t.name as tenant_name, b.name as branch_name,
              tb.logo_image_id::text as logo, tb.brand_color
         from public.tenants t join public.branches b on b.tenant_id=t.id
         left join public.tenant_branding tb on tb.tenant_id=t.id
        where upper(t.code)=upper($1) and upper(b.code)=upper($2) and t.status='ACTIVE' and b.status='ACTIVE'
          and exists(select 1 from public.tenant_products p where p.tenant_id=t.id and p.product='LIVE' and p.status='ACTIVE')`,
      [tenantCode, branchCode],
    );
    if (!b.rowCount)
      throw new NotFoundException('Este negocio no tiene vivos.');
    const { tenant_id, branch_id } = b.rows[0];
    // L2: with nothing live or scheduled, the last live of the week shows as ended.
    const s = await this.db.query<SessionRow>(
      `select ${SESSION_COLS} from public.live_sessions where tenant_id=$1::uuid and branch_id=$2::uuid
          and (status in ('LIVE','SCHEDULED') or (status='ENDED' and ended_at > now() - interval '7 days'))
        order by case status when 'LIVE' then 0 when 'SCHEDULED' then 1 else 2 end,
          case when status='ENDED' then null else coalesce(scheduled_for, created_at) end, ended_at desc limit 1`,
      [tenant_id, branch_id],
    );
    const base = {
      tenant: {
        code: tenantCode!.toUpperCase(),
        name: b.rows[0].tenant_name,
        logoUrl: b.rows[0].logo
          ? `/api/v1/catalog/images/${b.rows[0].logo}`
          : null,
        brandColor: b.rows[0].brand_color,
      },
      branch: { code: branchCode!.toUpperCase(), name: b.rows[0].branch_name },
      // Live Social: the agenda the store shows (scheduled lives with a date, next first).
      upcoming: (
        await this.db.query<{
          id: string;
          title: string;
          scheduled_for: string;
        }>(
          `select id::text, title, scheduled_for::text from public.live_sessions
            where tenant_id=$1::uuid and branch_id=$2::uuid and status='SCHEDULED'
              and scheduled_for > now() - interval '1 hour' and id <> coalesce($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
            order by scheduled_for limit 5`,
          [tenant_id, branch_id, s.rows[0]?.id ?? null],
        )
      ).rows.map((u) => ({
        id: u.id,
        title: u.title,
        scheduledFor: new Date(u.scheduled_for).toISOString(),
      })),
    };
    if (!s.rowCount) return { ...base, session: null, products: [] };
    const v = this.view(s.rows[0]);
    return {
      ...base,
      session: {
        id: v.id,
        title: v.title,
        status: v.status,
        videoProvider: v.videoProvider,
        embedUrl: v.embedUrl,
        externalUrl: v.videoUrl,
        thumbnailUrl: v.thumbnailUrl,
        viewers: v.viewers,
        scheduledFor: v.scheduledFor,
        startedAt: v.startedAt,
        endedAt: v.endedAt,
        pinnedProductId: v.pinnedProductId,
        chatEnabled: v.chatEnabled,
      },
      products: await this.products(this.db, tenant_id, branch_id, v.id),
    };
  }

  /** L2: heartbeat of an open live page; answers how many are watching. */
  /**
   * L4: a token that lets a page listen to «live:<id>» on Supabase Realtime. Listen only: the policy
   * of migration live_realtime_private_v1 allows reading that one topic and nobody but the database sends.
   */
  async realtimePass(sessionId: string) {
    const id = uuid(sessionId, 'sessionId');
    const r = await this.db.query<{ id: string }>(
      'select id::text from public.live_sessions where id=$1::uuid',
      [id],
    );
    if (!r.rows[0]) throw new NotFoundException('Vivo no encontrado.');
    const secret = process.env.SUPABASE_JWT_SECRET?.trim();
    if (!secret)
      throw new ServiceUnavailableException('Realtime no está configurado.');
    const topic = `live:${id}`;
    const accessToken = sign(
      { role: 'authenticated', live_topic: topic },
      secret,
      {
        algorithm: 'HS256',
        audience: 'authenticated',
        expiresIn: LIVE_REALTIME_TTL_SECONDS,
        issuer: 'flashcommerce-api',
        subject: `live-viewer:${id}`,
      },
    );
    return {
      topic,
      accessToken,
      expiresAt: new Date(
        Date.now() + LIVE_REALTIME_TTL_SECONDS * 1000,
      ).toISOString(),
    };
  }

  async watch(sessionId: string, input: { viewer?: unknown }) {
    const id = uuid(sessionId, 'sessionId');
    const viewer = input?.viewer;
    if (typeof viewer !== 'string' || !VIEWER_ID.test(viewer))
      throw new BadRequestException('viewer no es válido.');
    const r = await this.db.query<{ live: boolean }>(
      "select status='LIVE' as live from public.live_sessions where id=$1::uuid",
      [id],
    );
    if (!r.rows[0]?.live) return { viewers: 0 };
    return { viewers: this.viewers.touch(id, viewer) };
  }

  async publicMessages(sessionId: string, after?: string) {
    const id = uuid(sessionId, 'sessionId');
    const r = await this.db.query<{
      id: string;
      author_name: string;
      body: string;
      created_at: string;
    }>(
      `select m.id::text, m.author_name, m.body, m.created_at::text from public.live_chat_messages m
        join public.live_sessions s on s.id=m.session_id
        where m.session_id=$1::uuid and m.hidden_at is null and m.id > $2::bigint and s.status <> 'ENDED'
        order by m.id desc limit 50`,
      [id, /^\d+$/.test(after ?? '') ? after : '0'],
    );
    return {
      messages: r.rows.reverse().map((m) => ({
        id: m.id,
        author: m.author_name,
        body: m.body,
        at: m.created_at,
      })),
    };
  }

  /** A verified customer (store recovery session of the same business) writes in the chat. */
  async postMessage(
    sessionId: string,
    input: { body?: unknown },
    cookieHeader: string | undefined,
  ) {
    const id = uuid(sessionId, 'sessionId');
    const body = text(input?.body, 'Mensaje', 280);
    const raw = this.recovery.extractCustomerRecoverySessionToken(cookieHeader);
    const who = raw
      ? await this.recovery.findCustomerRecoverySessionByToken(raw)
      : null;
    if (!who)
      throw new UnauthorizedException('Ingresa con tu teléfono para comentar.');
    return this.db.withTransaction(async (c) => {
      const s = await c.query<{ status: string; chat_enabled: boolean }>(
        'select status, chat_enabled from public.live_sessions where id=$1::uuid and tenant_id=$2::uuid for share',
        [id, who.tenant_id],
      );
      if (!s.rowCount) throw new NotFoundException('Sesión no encontrada.');
      if (s.rows[0].status !== 'LIVE' || !s.rows[0].chat_enabled)
        throw new ConflictException('El chat no está abierto.');
      const blocked = await c.query(
        'select 1 from public.live_chat_blocks where tenant_id=$1::uuid and customer_account_id=$2::uuid',
        [who.tenant_id, who.customer_account_id],
      );
      if (blocked.rowCount)
        throw new ForbiddenException(
          'No puedes comentar en los vivos de este negocio.',
        );
      const recent = await c.query(
        "select 1 from public.live_chat_messages where session_id=$1::uuid and customer_account_id=$2::uuid and created_at > now() - interval '3 seconds'",
        [id, who.customer_account_id],
      );
      if (recent.rowCount)
        throw new ConflictException(
          'Espera unos segundos antes de volver a comentar.',
        );
      const a = await c.query<{ full_name: string | null }>(
        'select full_name from public.customer_accounts where id=$1::uuid and tenant_id=$2::uuid',
        [who.customer_account_id, who.tenant_id],
      );
      const author = (
        a.rows[0]?.full_name?.trim().split(/\s+/)[0] ||
        `Cliente ${who.phone_normalized.slice(-2)}`
      ).slice(0, 60);
      const m = await c.query<{ id: string; created_at: string }>(
        'insert into public.live_chat_messages (tenant_id, session_id, customer_account_id, author_name, body) values ($1::uuid,$2::uuid,$3::uuid,$4,$5) returning id::text, created_at::text',
        [who.tenant_id, id, who.customer_account_id, author, body],
      );
      return { id: m.rows[0].id, author, body, at: m.rows[0].created_at };
    });
  }
}
