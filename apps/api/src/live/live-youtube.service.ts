import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

import { DatabaseService } from '../core/database/database.service';
import type { StaffSessionPrincipal } from '../core/staff/staff.types';
import { LiveFollowsService } from './live-follows.service';

type Staff = Pick<StaffSessionPrincipal, 'tenantId' | 'branchId' | 'userId'>;

const SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
const STATE_TTL_SECONDS = 10 * 60;
const CHECK_EVERY_MS = 60_000;
/** A live ends in the store after two checks in a row without it, so one failed call never ends it. */
const MISSES_TO_END = 2;
const YT_ID = /^[A-Za-z0-9_-]{6,20}$/;

export interface YoutubeConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  key: Buffer;
}

/** Reads the Google client and the token key from the environment; null when V4 is not configured. */
export function youtubeConfig(
  env: NodeJS.ProcessEnv = process.env,
): YoutubeConfig | null {
  const clientId = env.YOUTUBE_CLIENT_ID?.trim();
  const clientSecret = env.YOUTUBE_CLIENT_SECRET?.trim();
  const redirectUri = env.YOUTUBE_REDIRECT_URI?.trim();
  const rawKey = env.YOUTUBE_TOKEN_KEY?.trim();
  if (!clientId || !clientSecret || !redirectUri || !rawKey) return null;
  const key = Buffer.from(rawKey, 'base64');
  if (key.length !== 32 || !redirectUri.startsWith('https://')) return null;
  return { clientId, clientSecret, redirectUri, key };
}

/** AES-256-GCM: iv.tag.ciphertext, base64url. */
export function encryptToken(key: Buffer, plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), data]
    .map((b) => b.toString('base64url'))
    .join('.');
}

export function decryptToken(key: Buffer, sealed: string): string {
  const [iv, tag, data] = sealed
    .split('.')
    .map((p) => Buffer.from(p, 'base64url'));
  const d = createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString('utf8');
}

interface StatePayload {
  t: string;
  b: string;
  u: string;
  e: number;
  n: string;
}

/** Signed OAuth state: who asked to connect, valid for 10 minutes. */
export function signState(key: Buffer, staff: Staff, now = Date.now()): string {
  const payload: StatePayload = {
    t: staff.tenantId,
    b: staff.branchId,
    u: staff.userId,
    e: Math.floor(now / 1000) + STATE_TTL_SECONDS,
    n: randomBytes(8).toString('base64url'),
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', key)
    .update(`yt-state.${body}`)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifyState(
  key: Buffer,
  state: string,
  now = Date.now(),
): Staff | null {
  const [body, sig] = (state ?? '').split('.');
  if (!body || !sig) return null;
  const want = createHmac('sha256', key).update(`yt-state.${body}`).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const p = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as StatePayload;
    if (typeof p.e !== 'number' || p.e < Math.floor(now / 1000)) return null;
    return { tenantId: p.t, branchId: p.b, userId: p.u };
  } catch {
    return null;
  }
}

export interface YoutubeBroadcast {
  videoId: string;
  title: string;
}

/** Google calls, kept apart so tests can replace them. */
export class YoutubeApi {
  constructor(private readonly cfg: YoutubeConfig) {}

  authUrl(state: string) {
    const q = new URLSearchParams({
      client_id: this.cfg.clientId,
      redirect_uri: this.cfg.redirectUri,
      response_type: 'code',
      scope: SCOPE,
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'false',
      state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${q.toString()}`;
  }

  private async token(params: Record<string, string>) {
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.cfg.clientId,
        client_secret: this.cfg.clientSecret,
        ...params,
      }),
    });
    const j = (await r.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      scope?: string;
      error?: string;
    };
    return { ok: r.ok, ...j };
  }

  exchange(code: string) {
    return this.token({
      code,
      grant_type: 'authorization_code',
      redirect_uri: this.cfg.redirectUri,
    });
  }

  refresh(refreshToken: string) {
    return this.token({
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });
  }

  async revoke(token: string) {
    await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }),
    }).catch(() => undefined);
  }

  private async get<T>(path: string, accessToken: string) {
    const r = await fetch(`https://www.googleapis.com/youtube/v3/${path}`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    if (!r.ok) {
      // Keep YouTube's reason (e.g. liveStreamingNotEnabled) so the card can say what to fix.
      const body = (await r.json().catch(() => null)) as {
        error?: { errors?: { reason?: string }[] };
      } | null;
      const reason = body?.error?.errors?.[0]?.reason;
      throw new Error(
        `YOUTUBE_HTTP_${r.status}${reason ? `:${reason.slice(0, 60)}` : ''}`,
      );
    }
    return (await r.json()) as T;
  }

  async channel(accessToken: string) {
    const j = await this.get<{
      items?: {
        id: string;
        snippet?: {
          title?: string;
          customUrl?: string;
          thumbnails?: { default?: { url?: string } };
        };
      }[];
    }>('channels?part=snippet&mine=true', accessToken);
    const c = j.items?.[0];
    if (!c) return null;
    return {
      id: c.id,
      title: c.snippet?.title?.slice(0, 200) || 'Canal de YouTube',
      handle: c.snippet?.customUrl?.slice(0, 100) ?? null,
      thumbnailUrl: c.snippet?.thumbnails?.default?.url?.slice(0, 500) ?? null,
    };
  }

  /** The channel's live broadcast that is on air now, if any. */
  async activeBroadcast(accessToken: string): Promise<YoutubeBroadcast | null> {
    const j = await this.get<{
      items?: { id: string; snippet?: { title?: string } }[];
    }>(
      'liveBroadcasts?part=snippet&broadcastStatus=active&broadcastType=all&maxResults=5',
      accessToken,
    );
    const b = j.items?.find((i) => YT_ID.test(i.id));
    return b
      ? {
          videoId: b.id,
          title: (b.snippet?.title || 'Vivo en YouTube').slice(0, 120),
        }
      : null;
  }
}

/** What the shop can fix, from the last failed check. */
export function problemOf(
  lastError: string | null | undefined,
): 'LIVE_NOT_ENABLED' | 'CHECK_FAILED' | null {
  if (!lastError || lastError === 'invalid_grant') return null;
  if (lastError.includes('liveStreamingNotEnabled')) return 'LIVE_NOT_ENABLED';
  return 'CHECK_FAILED';
}

interface ConnectionRow {
  last_error?: string | null;
  tenant_id: string;
  branch_id: string;
  channel_title: string;
  channel_handle: string | null;
  channel_thumbnail_url: string | null;
  refresh_token_enc: string;
  status: 'CONNECTED' | 'NEEDS_RECONNECT';
  connected_at: string;
  last_checked_at: string | null;
  live_video_id: string | null;
  live_session_id: string | null;
  missed_checks: number;
}

/**
 * V4: a branch connects its YouTube channel (read-only). Every minute FastPay asks YouTube whether the
 * channel is on air; if so the live appears in the store (a scheduled live is started with that video,
 * otherwise a new live is created), and when YouTube ends it the store live ends too.
 */
@Injectable()
export class LiveYoutubeService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(LiveYoutubeService.name);
  private readonly cfg = youtubeConfig();
  api: YoutubeApi | null = this.cfg ? new YoutubeApi(this.cfg) : null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<unknown> | undefined;
  private stopped = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly follows: LiveFollowsService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.cfg || process.env.LIVE_YOUTUBE_SCHEDULER === 'off') return;
    this.timer = setInterval(() => void this.tick(), CHECK_EVERY_MS);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  private need() {
    if (!this.cfg || !this.api)
      throw new ServiceUnavailableException(
        'La conexión con YouTube no está disponible por ahora.',
      );
    return { cfg: this.cfg, api: this.api };
  }

  // -------------------------------------------------------------------- staff

  async status(staff: Staff) {
    const r = await this.db.query<
      ConnectionRow & {
        live_title: string | null;
        live_started_at: string | null;
        live_status: string | null;
      }
    >(
      `select c.channel_title, c.channel_handle, c.channel_thumbnail_url, c.status, c.live_video_id,
              c.connected_at::text, c.last_checked_at::text, c.live_session_id::text, c.last_error,
              s.title as live_title, s.started_at::text as live_started_at, s.status as live_status
         from public.live_youtube_connections c
         left join public.live_sessions s on s.id=c.live_session_id
        where c.tenant_id=$1::uuid and c.branch_id=$2::uuid`,
      [staff.tenantId, staff.branchId],
    );
    const c = r.rows[0];
    return {
      available: !!this.cfg,
      connection: c
        ? {
            status: c.status,
            channelTitle: c.channel_title,
            channelHandle: c.channel_handle,
            thumbnailUrl: c.channel_thumbnail_url,
            connectedAt: c.connected_at,
            lastCheckedAt: c.last_checked_at,
            problem: problemOf(c.last_error),
            live:
              c.live_session_id && c.live_status === 'LIVE'
                ? {
                    sessionId: c.live_session_id,
                    videoId: c.live_video_id,
                    title: c.live_title,
                    startedAt: c.live_started_at,
                  }
                : null,
          }
        : null,
    };
  }

  connectUrl(staff: Staff) {
    const { cfg, api } = this.need();
    return { url: api.authUrl(signState(cfg.key, staff)) };
  }

  /** Google sends the browser back here. Returns the Ops page to open with the outcome. */
  async callback(q: { code?: unknown; state?: unknown; error?: unknown }) {
    const done = (result: string) => `/ops?tab=LIVE&youtube=${result}`;
    if (!this.cfg || !this.api) return done('error');
    const staff =
      typeof q.state === 'string' ? verifyState(this.cfg.key, q.state) : null;
    if (!staff) return done('error');
    if (q.error !== undefined || typeof q.code !== 'string' || !q.code)
      return done('denied');
    try {
      const t = await this.api.exchange(q.code);
      if (!t.ok || !t.access_token) return done('error');
      if (!t.refresh_token) return done('error');
      if (t.scope && !t.scope.split(' ').includes(SCOPE)) return done('denied');
      const ch = await this.api.channel(t.access_token);
      if (!ch) return done('nochannel');
      await this.db.query(
        `insert into public.live_youtube_connections
           (tenant_id, branch_id, channel_id, channel_title, channel_handle, channel_thumbnail_url, refresh_token_enc, status, connected_by_staff_user_id)
         values ($1::uuid,$2::uuid,$3,$4,$5,$6,$7,'CONNECTED',$8::uuid)
         on conflict (tenant_id, branch_id) do update set channel_id=excluded.channel_id, channel_title=excluded.channel_title,
           channel_handle=excluded.channel_handle, channel_thumbnail_url=excluded.channel_thumbnail_url,
           refresh_token_enc=excluded.refresh_token_enc, status='CONNECTED', connected_by_staff_user_id=excluded.connected_by_staff_user_id,
           connected_at=now(), last_error=null, missed_checks=0, updated_at=now()`,
        [
          staff.tenantId,
          staff.branchId,
          ch.id,
          ch.title,
          ch.handle,
          ch.thumbnailUrl,
          encryptToken(this.cfg.key, t.refresh_token),
          staff.userId,
        ],
      );
      void this.tick();
      return done('connected');
    } catch (e) {
      this.logger.warn(
        `YOUTUBE_CONNECT_FAILED: ${e instanceof Error ? e.message : 'unknown'}`,
      );
      return done('error');
    }
  }

  async disconnect(staff: Staff) {
    const r = await this.db.query<{ refresh_token_enc: string }>(
      'delete from public.live_youtube_connections where tenant_id=$1::uuid and branch_id=$2::uuid returning refresh_token_enc',
      [staff.tenantId, staff.branchId],
    );
    const row = r.rows[0];
    if (row && this.cfg && this.api) {
      try {
        await this.api.revoke(
          decryptToken(this.cfg.key, row.refresh_token_enc),
        );
      } catch {
        // The connection is gone either way; Google drops unused tokens later.
      }
    }
    return { disconnected: true };
  }

  // ---------------------------------------------------------------- detection

  tick() {
    if (this.stopped || !this.cfg) return Promise.resolve();
    if (this.running) return this.running;
    const work = this.checkAll()
      .catch((e: unknown) =>
        this.logger.error(
          `LIVE_YOUTUBE_TICK_FAILED: ${e instanceof Error ? e.message : 'unknown'}`,
        ),
      )
      .finally(() => (this.running = undefined));
    this.running = work;
    return work;
  }

  private async checkAll() {
    const r = await this.db.query<ConnectionRow>(
      `select c.tenant_id::text, c.branch_id::text, c.refresh_token_enc, c.status, c.live_video_id,
              c.live_session_id::text, c.missed_checks
         from public.live_youtube_connections c
         join public.tenant_products tp on tp.tenant_id=c.tenant_id and tp.product='LIVE' and tp.status='ACTIVE'
        where c.status='CONNECTED' limit 200`,
    );
    for (const c of r.rows) {
      if (this.stopped) return;
      await this.check(c).catch(async (e: unknown) => {
        const msg = e instanceof Error ? e.message : 'unknown';
        this.logger.warn(`LIVE_YOUTUBE_CHECK_FAILED: ${msg}`);
        await this.db
          .query(
            `update public.live_youtube_connections set last_error=$3, last_checked_at=now(), updated_at=now()
              where tenant_id=$1::uuid and branch_id=$2::uuid`,
            [c.tenant_id, c.branch_id, msg.slice(0, 200)],
          )
          .catch(() => undefined);
      });
    }
  }

  /** One branch: refresh the access token, ask YouTube what is on air, and update the store live. */
  async check(
    c: Pick<
      ConnectionRow,
      | 'tenant_id'
      | 'branch_id'
      | 'refresh_token_enc'
      | 'live_video_id'
      | 'live_session_id'
      | 'missed_checks'
    >,
  ) {
    const { cfg, api } = this.need();
    const where = [c.tenant_id, c.branch_id];
    const t = await api.refresh(decryptToken(cfg.key, c.refresh_token_enc));
    if (!t.access_token) {
      if (t.error === 'invalid_grant') {
        // Permission removed, password changed or the 7-day test grant expired: ask to connect again.
        await this.db.query(
          `update public.live_youtube_connections set status='NEEDS_RECONNECT', last_error='invalid_grant', last_checked_at=now(), updated_at=now()
            where tenant_id=$1::uuid and branch_id=$2::uuid`,
          where,
        );
      }
      return;
    }
    const b = await api.activeBroadcast(t.access_token);
    if (b) {
      await this.showLive(c, b);
      return;
    }
    const missed = c.missed_checks + 1;
    if (c.live_session_id && missed >= MISSES_TO_END) {
      await this.db.query(
        `update public.live_sessions set status='ENDED', ended_at=now(), updated_at=now()
          where id=$1::uuid and tenant_id=$2::uuid and status='LIVE' and video_provider='YOUTUBE' and video_ref=$3`,
        [c.live_session_id, c.tenant_id, c.live_video_id],
      );
    }
    const ended = !!c.live_session_id && missed >= MISSES_TO_END;
    await this.db.query(
      `update public.live_youtube_connections set last_checked_at=now(), last_error=null, missed_checks=$3,
         live_video_id=case when $4 then null else live_video_id end,
         live_session_id=case when $4 then null else live_session_id end, updated_at=now()
        where tenant_id=$1::uuid and branch_id=$2::uuid`,
      [...where, ended ? 0 : missed, ended],
    );
  }

  private async showLive(
    c: Pick<ConnectionRow, 'tenant_id' | 'branch_id'>,
    b: YoutubeBroadcast,
  ) {
    const url = `https://www.youtube.com/watch?v=${b.videoId}`;
    const started = await this.db.withTransaction(async (tx) => {
      const live = await tx.query<{ id: string; video_ref: string | null }>(
        `select id::text, video_ref from public.live_sessions
          where tenant_id=$1::uuid and branch_id=$2::uuid and status='LIVE' for update`,
        [c.tenant_id, c.branch_id],
      );
      let sessionId: string | null = null;
      let startedNow = false;
      if (live.rowCount) {
        // The store already has a live on air: only follow it if it is this video.
        if (live.rows[0].video_ref === b.videoId) sessionId = live.rows[0].id;
      } else {
        // A scheduled live keeps its title and products; otherwise a new live is created.
        const sched = await tx.query<{ id: string }>(
          `select id::text from public.live_sessions
            where tenant_id=$1::uuid and branch_id=$2::uuid and status='SCHEDULED'
            order by (video_ref=$3) desc nulls last, coalesce(scheduled_for, created_at) asc limit 1 for update`,
          [c.tenant_id, c.branch_id, b.videoId],
        );
        if (sched.rowCount) {
          sessionId = sched.rows[0].id;
          await tx.query(
            `update public.live_sessions set status='LIVE', started_at=now(), video_provider='YOUTUBE', video_url=$2, video_ref=$3, updated_at=now()
              where id=$1::uuid`,
            [sessionId, url, b.videoId],
          );
        } else {
          const ins = await tx.query<{ id: string }>(
            `insert into public.live_sessions (tenant_id, branch_id, title, video_provider, video_url, video_ref, status, started_at)
             values ($1::uuid,$2::uuid,$3,'YOUTUBE',$4,$5,'LIVE',now()) returning id::text`,
            [c.tenant_id, c.branch_id, b.title, url, b.videoId],
          );
          sessionId = ins.rows[0].id;
        }
        startedNow = true;
      }
      await tx.query(
        `update public.live_youtube_connections set last_checked_at=now(), last_error=null, missed_checks=0,
           live_video_id=$3, live_session_id=$4::uuid, updated_at=now()
          where tenant_id=$1::uuid and branch_id=$2::uuid`,
        [c.tenant_id, c.branch_id, sessionId ? b.videoId : null, sessionId],
      );
      return startedNow ? sessionId : null;
    });
    if (started) void this.follows.notifyStart(started);
  }
}
