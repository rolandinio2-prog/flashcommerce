import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';

import { DatabaseService } from '../core/database/database.service';
import type { StaffSessionPrincipal } from '../core/staff/staff.types';
import {
  MAX_SIMULATED_BYTES,
  MAX_VIDEO_SECONDS,
  type VideoProviderName,
  cloudflareConfig,
  cloudflareDelete,
  cloudflareDirectUpload,
  playback,
  sniffVideo,
  videoProvider,
} from './video-provider';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[A-Z0-9_-]{2,40}$/i;

interface VideoRow {
  id: string;
  product_id: string;
  product_name: string;
  provider: VideoProviderName;
  provider_uid: string | null;
  status: string;
  duration_seconds: string | null;
  title: string | null;
  published: boolean;
  sort_order: number;
  view_count: number;
  add_count: number;
  error_message: string | null;
  created_at: string;
  image_url: string | null;
}

const VIDEO_SELECT = `select v.id::text, v.product_id::text, p.name as product_name, v.provider, v.provider_uid, v.status,
  v.duration_seconds::text, v.title, v.published, v.sort_order, v.view_count, v.add_count, v.error_message,
  v.created_at::text, p.image_url
  from public.product_videos v join public.products p on p.tenant_id=v.tenant_id and p.id=v.product_id`;

/**
 * R5c: short product videos. Ops uploads them (one-time upload URL from the provider), the store shows
 * the ready and published ones on the product and in a swipeable feed with a buy button.
 */
@Injectable()
export class VideosService {
  private readonly logger = new Logger(VideosService.name);

  constructor(private readonly db: DatabaseService) {}

  private view(v: VideoRow) {
    return {
      id: v.id,
      productId: v.product_id,
      productName: v.product_name,
      status: v.status,
      durationSeconds:
        v.duration_seconds == null ? null : Number(v.duration_seconds),
      title: v.title,
      published: v.published,
      sortOrder: v.sort_order,
      views: v.view_count,
      adds: v.add_count,
      error: v.error_message,
      createdAt: v.created_at,
      playback:
        v.status === 'READY'
          ? {
              ...playback(v.provider, v.id, v.provider_uid),
              posterUrl:
                playback(v.provider, v.id, v.provider_uid).posterUrl ??
                v.image_url,
            }
          : null,
    };
  }

  private async settings(tenantId: string) {
    const r = await this.db.query<{
      enabled: boolean;
      lim: number;
      used: number;
      commerce: boolean;
    }>(
      `select t.videos_enabled as enabled, t.video_limit as lim,
              (select count(*)::int from public.product_videos v where v.tenant_id=t.id) as used,
              exists(select 1 from public.tenant_products tp where tp.tenant_id=t.id and tp.product='COMMERCE' and tp.status='ACTIVE') as commerce
         from public.tenants t where t.id=$1::uuid`,
      [tenantId],
    );
    if (!r.rowCount) throw new NotFoundException('Negocio no encontrado.');
    return r.rows[0];
  }

  // ------------------------------------------------------------------- ops

  async list(staff: StaffSessionPrincipal) {
    const s = await this.settings(staff.tenantId);
    const rows = await this.db.query<VideoRow>(
      `${VIDEO_SELECT} where v.tenant_id=$1::uuid order by v.sort_order, v.created_at desc`,
      [staff.tenantId],
    );
    return {
      provider: videoProvider(),
      enabled: s.enabled && s.commerce,
      limit: s.lim,
      used: s.used,
      maxSeconds: MAX_VIDEO_SECONDS,
      maxBytes:
        videoProvider() === 'SIMULATED'
          ? MAX_SIMULATED_BYTES
          : 200 * 1024 * 1024,
      videos: rows.rows.map((v) => this.view(v)),
    };
  }

  /** Starts an upload: creates the video row and returns where the browser must send the file. */
  async create(
    staff: StaffSessionPrincipal,
    input: { productId?: unknown; durationSeconds?: unknown; title?: unknown },
  ) {
    const provider = videoProvider();
    if (!provider)
      throw new ServiceUnavailableException(
        'Los videos todavía no están disponibles en la plataforma.',
      );
    const s = await this.settings(staff.tenantId);
    if (!s.enabled || !s.commerce)
      throw new ForbiddenException(
        'Los videos no están activos para este negocio.',
      );
    if (s.used >= s.lim)
      throw new ConflictException(
        `Llegaste al límite de ${s.lim} videos. Borra alguno para subir otro.`,
      );
    const productId =
      typeof input?.productId === 'string' && UUID.test(input.productId)
        ? input.productId
        : null;
    if (!productId)
      throw new BadRequestException('Elige el producto del video.');
    const duration =
      input?.durationSeconds == null ? null : Number(input.durationSeconds);
    if (
      duration !== null &&
      (!Number.isFinite(duration) ||
        duration <= 0 ||
        duration > MAX_VIDEO_SECONDS + 0.9)
    )
      throw new BadRequestException(
        `El video debe durar como máximo ${MAX_VIDEO_SECONDS} segundos.`,
      );
    const title =
      typeof input?.title === 'string' && input.title.trim()
        ? input.title.trim().slice(0, 120)
        : null;
    const prod = await this.db.query<{ root: string }>(
      'select coalesce(presentation_parent_id, id)::text as root from public.products where tenant_id=$1::uuid and id=$2::uuid',
      [staff.tenantId, productId],
    );
    if (!prod.rowCount) throw new NotFoundException('Producto no encontrado.');

    let uid: string | null = null;
    let uploadUrl: string;
    if (provider === 'CLOUDFLARE') {
      const up = await cloudflareDirectUpload(cloudflareConfig()!, {
        tenant: staff.tenantCode,
        product: prod.rows[0].root,
      }).catch((e: unknown) => {
        this.logger.error(
          `VIDEO_UPLOAD_URL_FAILED ${e instanceof Error ? e.message : 'unknown'}`,
        );
        throw new ServiceUnavailableException(
          'No se pudo preparar la subida. Intenta de nuevo.',
        );
      });
      uid = up.uid;
      uploadUrl = up.uploadUrl;
    }
    const r = await this.db.query<{ id: string }>(
      `insert into public.product_videos (tenant_id, product_id, provider, provider_uid, status, duration_seconds, title, sort_order, created_by_staff_user_id)
       values ($1::uuid,$2::uuid,$3,$4,'UPLOADING',$5,$6,
               coalesce((select max(sort_order)+1 from public.product_videos where tenant_id=$1::uuid),0),$7::uuid)
       returning id::text`,
      [
        staff.tenantId,
        prod.rows[0].root,
        provider,
        uid,
        duration,
        title,
        staff.userId,
      ],
    );
    const id = r.rows[0].id;
    if (provider === 'SIMULATED') uploadUrl = `/api/v1/ops/videos/${id}/file`;
    return {
      id,
      upload: {
        provider,
        url: uploadUrl!,
        // Stream takes a multipart form (field "file"); the simulator takes the raw file body.
        method: 'POST' as const,
        format:
          provider === 'CLOUDFLARE' ? ('form' as const) : ('raw' as const),
      },
    };
  }

  /** SIMULATED provider: receives the raw file and marks the video ready. */
  async receiveSimulated(
    staff: StaffSessionPrincipal,
    id: string,
    bytes: unknown,
    declaredType: string | undefined,
  ) {
    if (!UUID.test(id)) throw new NotFoundException();
    if (!Buffer.isBuffer(bytes) || !bytes.length)
      throw new BadRequestException('Envía el video como archivo.');
    if (bytes.length > MAX_SIMULATED_BYTES)
      throw new PayloadTooLargeException(
        'En pruebas el video puede pesar hasta 18 MB.',
      );
    const type = sniffVideo(bytes);
    if (!type || (declaredType && !declaredType.startsWith('video/')))
      throw new BadRequestException('Solo se aceptan videos MP4, MOV o WEBM.');
    await this.db.withTransaction(async (c) => {
      const v = await c.query<{ status: string; provider: string }>(
        'select status, provider from public.product_videos where tenant_id=$1::uuid and id=$2::uuid for update',
        [staff.tenantId, id],
      );
      if (!v.rowCount) throw new NotFoundException('Video no encontrado.');
      if (
        v.rows[0].provider !== 'SIMULATED' ||
        v.rows[0].status !== 'UPLOADING'
      )
        throw new ConflictException('Este video ya se subió.');
      await c.query(
        `insert into public.product_video_files (video_id, content_type, byte_size, bytes) values ($1::uuid,$2,$3,$4)`,
        [id, type, bytes.length, bytes],
      );
      await c.query(
        "update public.product_videos set status='READY', updated_at=now() where id=$1::uuid",
        [id],
      );
    });
    return this.one(staff.tenantId, id);
  }

  private async one(tenantId: string, id: string) {
    const r = await this.db.query<VideoRow>(
      `${VIDEO_SELECT} where v.tenant_id=$1::uuid and v.id=$2::uuid`,
      [tenantId, id],
    );
    if (!r.rowCount) throw new NotFoundException('Video no encontrado.');
    return this.view(r.rows[0]);
  }

  async update(
    staff: StaffSessionPrincipal,
    id: string,
    input: {
      published?: unknown;
      sortOrder?: unknown;
      title?: unknown;
      productId?: unknown;
    },
  ) {
    if (!UUID.test(id)) throw new NotFoundException();
    const sets: string[] = [];
    const values: unknown[] = [staff.tenantId, id];
    if (typeof input?.published === 'boolean') {
      values.push(input.published);
      sets.push(`published=$${values.length}`);
    }
    if (Number.isInteger(input?.sortOrder)) {
      values.push(Math.max(-1000, Math.min(100000, input.sortOrder as number)));
      sets.push(`sort_order=$${values.length}`);
    }
    if (input?.title !== undefined) {
      values.push(
        typeof input.title === 'string' && input.title.trim()
          ? input.title.trim().slice(0, 120)
          : null,
      );
      sets.push(`title=$${values.length}`);
    }
    if (input?.productId !== undefined) {
      if (typeof input.productId !== 'string' || !UUID.test(input.productId))
        throw new BadRequestException('Producto no válido.');
      const p = await this.db.query<{ root: string }>(
        'select coalesce(presentation_parent_id, id)::text as root from public.products where tenant_id=$1::uuid and id=$2::uuid',
        [staff.tenantId, input.productId],
      );
      if (!p.rowCount) throw new NotFoundException('Producto no encontrado.');
      values.push(p.rows[0].root);
      sets.push(`product_id=$${values.length}::uuid`);
    }
    if (!sets.length) throw new BadRequestException('Nada que cambiar.');
    const r = await this.db.query(
      `update public.product_videos set ${sets.join(', ')}, updated_at=now() where tenant_id=$1::uuid and id=$2::uuid`,
      values,
    );
    if (!r.rowCount) throw new NotFoundException('Video no encontrado.');
    return this.one(staff.tenantId, id);
  }

  async remove(staff: StaffSessionPrincipal, id: string) {
    if (!UUID.test(id)) throw new NotFoundException();
    const r = await this.db.query<{
      provider: string;
      provider_uid: string | null;
    }>(
      'delete from public.product_videos where tenant_id=$1::uuid and id=$2::uuid returning provider, provider_uid',
      [staff.tenantId, id],
    );
    if (!r.rowCount) throw new NotFoundException('Video no encontrado.');
    const c = cloudflareConfig();
    if (r.rows[0].provider === 'CLOUDFLARE' && r.rows[0].provider_uid && c)
      void cloudflareDelete(c, r.rows[0].provider_uid);
    return { deleted: true };
  }

  // ----------------------------------------------------------------- public

  /** Ready, published videos of a branch's store with their product (feed and product pages). */
  async feed(tenantCode: unknown, branchCode: unknown) {
    if (
      typeof tenantCode !== 'string' ||
      typeof branchCode !== 'string' ||
      !CODE.test(tenantCode) ||
      !CODE.test(branchCode)
    )
      throw new NotFoundException();
    if (videoProvider() === null) return { videos: [] };
    const r = await this.db.query<
      VideoRow & {
        price: string;
        currency: string;
        is_available: boolean;
        available_quantity: number | null;
        has_presentations: boolean;
      }
    >(
      `${VIDEO_SELECT}
         join public.tenants t on t.id=v.tenant_id
         join public.branches b on b.tenant_id=t.id and b.code=$2
         join public.branch_products bp on bp.tenant_id=v.tenant_id and bp.branch_id=b.id and bp.product_id=v.product_id
        where t.code=$1 and t.status='ACTIVE' and b.status='ACTIVE' and t.videos_enabled
          and exists(select 1 from public.tenant_products tp where tp.tenant_id=t.id and tp.product='COMMERCE' and tp.status='ACTIVE')
          and v.status='READY' and v.published and p.active
        order by v.sort_order, v.created_at desc limit 100`.replace(
        'select v.id::text',
        `select bp.price::text as price, bp.currency, bp.is_available, bp.available_quantity,
                exists(select 1 from public.products ch where ch.tenant_id=p.tenant_id and ch.presentation_parent_id=p.id) as has_presentations,
                v.id::text`,
      ),
      [tenantCode.toUpperCase(), branchCode.toUpperCase()],
    );
    return {
      videos: r.rows.map((v) => ({
        ...this.view(v),
        product: {
          id: v.product_id,
          name: v.product_name,
          imageUrl: v.image_url,
          price: Number(v.price),
          currency: v.currency,
          available:
            v.is_available &&
            (v.available_quantity == null || v.available_quantity > 0),
          hasPresentations: v.has_presentations,
        },
      })),
    };
  }

  /** Counts a view or an add-to-cart from the store (anonymous; throttled by the controller). */
  async track(id: string, event: unknown) {
    if (!UUID.test(id) || (event !== 'view' && event !== 'add'))
      throw new BadRequestException();
    await this.db.query(
      `update public.product_videos set ${event === 'view' ? 'view_count=view_count+1' : 'add_count=add_count+1'}
        where id=$1::uuid and status='READY' and published`,
      [id],
    );
    return { ok: true };
  }

  async readSimulatedFile(id: string) {
    if (!UUID.test(id)) throw new NotFoundException();
    const r = await this.db.query<{ content_type: string; bytes: Buffer }>(
      `select f.content_type, f.bytes from public.product_video_files f
         join public.product_videos v on v.id=f.video_id
         join public.tenants t on t.id=v.tenant_id
        where f.video_id=$1::uuid and v.status='READY' and t.status='ACTIVE'`,
      [id],
    );
    if (!r.rowCount) throw new NotFoundException();
    return r.rows[0];
  }

  /** Stream webhook: the video finished processing (or failed). */
  async cloudflareReady(payload: unknown) {
    const p = payload as {
      uid?: unknown;
      readyToStream?: unknown;
      duration?: unknown;
      status?: { state?: unknown; errReasonText?: unknown };
    };
    if (typeof p?.uid !== 'string') throw new BadRequestException();
    const failed = p.status?.state === 'error';
    const ready = p.readyToStream === true;
    const duration =
      typeof p.duration === 'number' && p.duration > 0 ? p.duration : null;
    if (!failed && !ready) return { ok: true };
    const tooLong = duration !== null && duration > MAX_VIDEO_SECONDS + 0.9;
    await this.db.query(
      `update public.product_videos set status=$2, duration_seconds=coalesce($3, duration_seconds), error_message=$4, updated_at=now()
        where provider='CLOUDFLARE' and provider_uid=$1`,
      [
        p.uid,
        failed || tooLong ? 'ERROR' : 'READY',
        tooLong ? null : duration,
        failed
          ? String(
              (typeof p.status?.errReasonText === 'string' &&
                p.status.errReasonText) ||
                'El video no se pudo procesar.',
            ).slice(0, 300)
          : tooLong
            ? `El video dura más de ${MAX_VIDEO_SECONDS} segundos.`
            : null,
      ],
    );
    return { ok: true };
  }

  // --------------------------------------------------------------- platform

  async platformSettings(tenantId: string) {
    if (!UUID.test(tenantId)) throw new NotFoundException();
    const s = await this.settings(tenantId);
    const stats = await this.db.query<{
      seconds: string;
      views: string;
      adds: string;
    }>(
      `select coalesce(sum(duration_seconds),0)::text as seconds, coalesce(sum(view_count),0)::text as views,
              coalesce(sum(add_count),0)::text as adds
         from public.product_videos where tenant_id=$1::uuid`,
      [tenantId],
    );
    return {
      provider: videoProvider(),
      enabled: s.enabled,
      limit: s.lim,
      used: s.used,
      storedMinutes: Math.round(Number(stats.rows[0].seconds) / 6) / 10,
      views: Number(stats.rows[0].views),
      adds: Number(stats.rows[0].adds),
    };
  }

  async setPlatformSettings(
    actorUserId: string,
    tenantId: string,
    input: { enabled?: unknown; limit?: unknown },
  ) {
    if (!UUID.test(tenantId)) throw new NotFoundException();
    const limit = input?.limit === undefined ? null : Number(input.limit);
    if (
      limit !== null &&
      (!Number.isInteger(limit) || limit < 0 || limit > 500)
    )
      throw new BadRequestException('Límite: de 0 a 500 videos.');
    if (input?.enabled !== undefined && typeof input.enabled !== 'boolean')
      throw new BadRequestException('Valor no válido.');
    await this.db.withTransaction(async (c) => {
      const r = await c.query(
        `update public.tenants set videos_enabled=coalesce($2, videos_enabled), video_limit=coalesce($3, video_limit), updated_at=now()
          where id=$1::uuid`,
        [tenantId, input?.enabled ?? null, limit],
      );
      if (!r.rowCount) throw new NotFoundException('Negocio no encontrado.');
      await c.query(
        "insert into public.platform_audit_events (actor_user_id, action, tenant_id, details) values ($1::uuid,'VIDEOS_SETTINGS_CHANGED',$2::uuid,$3::jsonb)",
        [
          actorUserId,
          tenantId,
          JSON.stringify({ enabled: input?.enabled, limit }),
        ],
      );
    });
    return this.platformSettings(tenantId);
  }
}
