import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';

import { DatabaseService } from '../core/database/database.service';
import { PushService } from '../core/push/push.service';

const CODE = /^[A-Za-z0-9_-]{1,80}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOURCES = new Set(['STORE', 'ORDER', 'LIVE']);
const ZONE = 'America/La_Paz';

type Device = { id: string; token: string; platform: string };
type PhoneInput = { token?: unknown; platform?: unknown };

/** «19:00» in Bolivia. */
export const boliviaHour = (iso: string | Date) =>
  new Date(iso).toLocaleTimeString('es-BO', {
    timeZone: ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

export function liveStartedMessage(s: {
  id: string;
  title: string;
  store: string;
  tenantCode: string;
  branchCode: string;
}) {
  return {
    title: `${s.store} está en vivo`.slice(0, 120),
    body: `${s.title}. Entra y compra mientras miras.`.slice(0, 240),
    data: { kind: 'LIVE_STARTED', url: liveUrl(s) },
    tag: `live-${s.id}`,
    androidChannel: 'vivos',
  };
}

export function liveReminderMessage(
  s: {
    id: string;
    title: string;
    store: string;
    tenantCode: string;
    branchCode: string;
    scheduledFor: string;
  },
  now: Date = new Date(),
) {
  const min = Math.max(
    1,
    Math.round((Date.parse(s.scheduledFor) - now.getTime()) / 60_000),
  );
  const when = min === 1 ? 'En 1 minuto' : `En ${min} minutos`;
  return {
    title: `${when}: ${s.title}`.slice(0, 120),
    body: `${s.store} empieza su vivo a las ${boliviaHour(s.scheduledFor)}.`,
    data: { kind: 'LIVE_REMINDER', url: liveUrl(s) },
    tag: `live-${s.id}`,
    androidChannel: 'vivos',
  };
}

const liveUrl = (s: { tenantCode: string; branchCode: string }) =>
  `/live/${encodeURIComponent(s.tenantCode)}/${encodeURIComponent(s.branchCode)}`;

/**
 * L3: customers follow a store from the FastPay app, or ask for one scheduled live. Only phones that
 * asked receive notices: followers when a store starts its first live of the day, and «Avisarme» phones
 * 15 minutes before and when that live starts.
 */
@Injectable()
export class LiveFollowsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LiveFollowsService.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly db: DatabaseService,
    private readonly push: PushService,
  ) {}

  onModuleInit() {
    if (process.env.LIVE_REMINDERS_SCHEDULER === 'off') return;
    this.timer = setInterval(() => void this.sendReminders(), 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tenant(code: unknown) {
    if (typeof code !== 'string' || !CODE.test(code))
      throw new NotFoundException('Tienda no encontrada.');
    const r = await this.db.query<{ id: string }>(
      `select t.id::text from public.tenants t
        where upper(t.code)=upper($1) and t.status='ACTIVE'
          and exists(select 1 from public.tenant_products p where p.tenant_id=t.id and p.product='LIVE' and p.status='ACTIVE')`,
      [code],
    );
    if (!r.rows[0]) throw new NotFoundException('Esta tienda no hace vivos.');
    return r.rows[0].id;
  }

  /** Whether this phone follows the store (and asked for the given live). */
  async state(input: PhoneInput & { tenant?: unknown; sessionId?: unknown }) {
    const tenantId = await this.tenant(input?.tenant);
    const device = await this.push.customerDevice(
      input?.token,
      input?.platform,
    );
    const sessionId =
      typeof input?.sessionId === 'string' && UUID.test(input.sessionId)
        ? input.sessionId
        : null;
    const r = await this.db.query<{ following: boolean; reminding: boolean }>(
      `select exists(select 1 from public.live_store_follows where tenant_id=$1::uuid and device_id=$2::uuid) as following,
              exists(select 1 from public.live_reminders where tenant_id=$1::uuid and device_id=$2::uuid and session_id=$3::uuid) as reminding`,
      [tenantId, device, sessionId],
    );
    return r.rows[0];
  }

  async follow(
    input: PhoneInput & {
      tenant?: unknown;
      follow?: unknown;
      source?: unknown;
    },
  ) {
    if (typeof input?.follow !== 'boolean')
      throw new BadRequestException('follow no es válido.');
    const source =
      typeof input.source === 'string' && SOURCES.has(input.source)
        ? input.source
        : 'STORE';
    const tenantId = await this.tenant(input.tenant);
    const device = await this.push.customerDevice(input.token, input.platform);
    if (input.follow)
      await this.db.query(
        `insert into public.live_store_follows (tenant_id, device_id, source) values ($1::uuid, $2::uuid, $3)
         on conflict (tenant_id, device_id) do nothing`,
        [tenantId, device, source],
      );
    else
      await this.db.query(
        'delete from public.live_store_follows where tenant_id=$1::uuid and device_id=$2::uuid',
        [tenantId, device],
      );
    return { following: input.follow };
  }

  /** «Avisarme cuando empiece» on a scheduled live (on: false takes it back). */
  async remind(sessionId: string, input: PhoneInput & { on?: unknown }) {
    if (!UUID.test(sessionId))
      throw new NotFoundException('Vivo no encontrado.');
    if (typeof input?.on !== 'boolean')
      throw new BadRequestException('on no es válido.');
    const s = await this.db.query<{ tenant_id: string; status: string }>(
      'select tenant_id::text, status from public.live_sessions where id=$1::uuid',
      [sessionId],
    );
    if (!s.rows[0]) throw new NotFoundException('Vivo no encontrado.');
    if (input.on && s.rows[0].status !== 'SCHEDULED')
      throw new ConflictException('Este vivo ya empezó o terminó.');
    const device = await this.push.customerDevice(input.token, input.platform);
    if (input.on)
      await this.db.query(
        `insert into public.live_reminders (tenant_id, session_id, device_id) values ($1::uuid, $2::uuid, $3::uuid)
         on conflict (session_id, device_id) do nothing`,
        [s.rows[0].tenant_id, sessionId, device],
      );
    else
      await this.db.query(
        'delete from public.live_reminders where session_id=$1::uuid and device_id=$2::uuid',
        [sessionId, device],
      );
    return { reminding: input.on };
  }

  /** Phones that follow the store and can still receive notices. */
  async followers(tenantId: string) {
    const r = await this.db.query<{ n: number }>(
      `select count(*)::int as n from public.live_store_follows f
         join public.push_devices d on d.id=f.device_id and d.status='ACTIVE'
        where f.tenant_id=$1::uuid`,
      [tenantId],
    );
    return r.rows[0]?.n ?? 0;
  }

  /**
   * A live went on air: its «Avisarme» phones always hear it; the store's followers only for the first
   * live of the day (Bolivia time). Runs once per live and never throws.
   */
  async notifyStart(sessionId: string) {
    try {
      const claimed = await this.db.withTransaction(async (tx) => {
        // One start notice at a time per store, so two lives starting together cannot both reach followers.
        await tx.query(
          'select pg_advisory_xact_lock(hashtext(tenant_id::text)) from public.live_sessions where id=$1::uuid',
          [sessionId],
        );
        return tx.query<{
          id: string;
          tenant_id: string;
          title: string;
          store: string;
          tenant_code: string;
          branch_code: string;
          followers: boolean;
        }>(
          `with s as (
           select l.* from public.live_sessions l where l.id=$1::uuid and l.status='LIVE' and l.start_notified_at is null
           for update
         ), first_today as (
           select not exists(
             select 1 from public.live_sessions o, s
              where o.tenant_id=s.tenant_id and o.id<>s.id and o.followers_notified
                and (o.start_notified_at at time zone '${ZONE}')::date = (now() at time zone '${ZONE}')::date) as ok
         )
         update public.live_sessions l set start_notified_at=now(), followers_notified=(select ok from first_today)
           from s join public.tenants t on t.id=s.tenant_id join public.branches b on b.id=s.branch_id
          where l.id=s.id
         returning l.id::text, l.tenant_id::text, l.title, t.name as store, t.code as tenant_code, b.code as branch_code,
                   l.followers_notified as followers`,
          [sessionId],
        );
      });
      const s = claimed.rows[0];
      if (!s) return 0;
      const devices = await this.db.query<Device>(
        `select d.id::text, d.token, d.platform from public.push_devices d
          where d.status='ACTIVE' and d.audience='CUSTOMER' and (
            exists(select 1 from public.live_reminders r where r.session_id=$1::uuid and r.device_id=d.id)
            or ($3 and exists(select 1 from public.live_store_follows f where f.tenant_id=$2::uuid and f.device_id=d.id)))`,
        [s.id, s.tenant_id, s.followers],
      );
      const sent = await this.push.sendToCustomers(
        s.tenant_id,
        devices.rows,
        'LIVE_STARTED',
        liveStartedMessage({
          id: s.id,
          title: s.title,
          store: s.store,
          tenantCode: s.tenant_code,
          branchCode: s.branch_code,
        }),
      );
      this.logger.log(
        `LIVE_STARTED_NOTICE ${JSON.stringify({ tenant: s.tenant_code, devices: devices.rows.length, sent, followers: s.followers })}`,
      );
      return sent;
    } catch (e: unknown) {
      this.logger.warn(
        `LIVE_STARTED_NOTICE failed: ${e instanceof Error ? e.message : String(e)}`,
      );
      return 0;
    }
  }

  /** Every minute: scheduled lives starting within 15 minutes tell their «Avisarme» phones once. */
  async sendReminders() {
    try {
      const due = await this.db.query<{
        id: string;
        tenant_id: string;
        title: string;
        store: string;
        tenant_code: string;
        branch_code: string;
        scheduled_for: string;
      }>(
        `update public.live_sessions l set reminder_sent_at=now()
           from public.tenants t, public.branches b
          where t.id=l.tenant_id and b.id=l.branch_id and l.status='SCHEDULED' and l.reminder_sent_at is null
            and l.scheduled_for between now() and now() + interval '15 minutes'
            and exists(select 1 from public.live_reminders r where r.session_id=l.id)
         returning l.id::text, l.tenant_id::text, l.title, t.name as store, t.code as tenant_code,
                   b.code as branch_code, l.scheduled_for::text`,
      );
      for (const s of due.rows) {
        const devices = await this.db.query<Device>(
          `select d.id::text, d.token, d.platform from public.live_reminders r
             join public.push_devices d on d.id=r.device_id and d.status='ACTIVE'
            where r.session_id=$1::uuid`,
          [s.id],
        );
        await this.push.sendToCustomers(
          s.tenant_id,
          devices.rows,
          'LIVE_REMINDER',
          liveReminderMessage({
            id: s.id,
            title: s.title,
            store: s.store,
            tenantCode: s.tenant_code,
            branchCode: s.branch_code,
            scheduledFor: s.scheduled_for,
          }),
        );
      }
      return due.rows.length;
    } catch (e: unknown) {
      this.logger.warn(
        `LIVE_REMINDER failed: ${e instanceof Error ? e.message : String(e)}`,
      );
      return 0;
    }
  }
}
