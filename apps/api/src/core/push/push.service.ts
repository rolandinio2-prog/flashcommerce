import { BadRequestException, Injectable, Logger } from '@nestjs/common';

import { DatabaseService } from '../database/database.service';
import {
  type FcmConfig,
  type PushMessage,
  type PushProviderName,
  type PushSendResult,
  fcmAssertion,
  fcmBody,
  fcmConfig,
  fcmTokenIsDead,
  pushProvider,
} from './push-provider';

const PLATFORMS = new Set(['ANDROID', 'IOS']);

function requireToken(input: unknown): string {
  const token = typeof input === 'string' ? input.trim() : '';
  if (!token || token.length > 4096 || /\s/.test(token)) {
    throw new BadRequestException('Invalid push token');
  }
  return token;
}

/** M2: phones that receive push, and the notices the platform sends to them. */
/** "Nuevo envío asignado · Pedido #62" + pickup → destination (+ cash to collect). */
export function assignedMessage(
  deliveryId: string,
  branchName: string | null,
  info?: {
    order_number: string | null;
    pickup: string | null;
    address: string | null;
    cash: string | null;
    currency: string | null;
  },
): PushMessage {
  const order = info?.order_number ? ` · Pedido #${info.order_number}` : '';
  const pickup = info?.pickup || branchName;
  const route = [pickup ? `Recoge en ${pickup}` : null, info?.address ? `Lleva a ${info.address}` : null]
    .filter(Boolean)
    .join(' → ');
  const cash =
    info?.cash && Number(info.cash) > 0
      ? ` Cobra ${info.currency === 'BOB' || !info.currency ? 'Bs' : info.currency} ${Number(info.cash).toFixed(2)} al entregar.`
      : '';
  const body = `${route ? route + '.' : 'Tienes un envío nuevo.'}${cash} Toca para verlo y aceptarlo.`;
  return {
    title: `Nuevo envío asignado${order}`.slice(0, 120),
    body: body.slice(0, 300),
    data: {
      kind: 'DELIVERY_ASSIGNED',
      deliveryId,
      ...(info?.order_number ? { orderNumber: info.order_number } : {}),
    },
    tag: `delivery-${deliveryId}`,
  };
}

@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private accessToken: { value: string; expiresAt: number } | null = null;

  constructor(private readonly db: DatabaseService) {}

  /** A driver's phone registers (or refreshes) its token; a token used by another driver moves here. */
  async registerDriverDevice(
    tenantId: string,
    driverId: string,
    tokenInput: unknown,
    platformInput: unknown,
  ) {
    const token = requireToken(tokenInput);
    const platform =
      typeof platformInput === 'string'
        ? platformInput.trim().toUpperCase()
        : '';
    if (!PLATFORMS.has(platform)) {
      throw new BadRequestException('platform must be ANDROID or IOS');
    }
    await this.db.query(
      `insert into public.push_devices (tenant_id, audience, driver_id, platform, token)
       values ($1::uuid, 'DRIVER', $2::uuid, $3, $4)
       on conflict (token) do update set
         tenant_id = excluded.tenant_id, audience = 'DRIVER', driver_id = excluded.driver_id,
         platform = excluded.platform, status = 'ACTIVE', disabled_reason = null,
         last_seen_at = now(), updated_at = now()`,
      [tenantId, driverId, platform, token],
    );
    return { registered: true, pushEnabled: pushProvider() !== null };
  }

  /** On sign-out the phone stops receiving this driver's notices. */
  async unregisterDriverDevice(
    tenantId: string,
    driverId: string,
    tokenInput: unknown,
  ) {
    const token = requireToken(tokenInput);
    await this.db.query(
      `update public.push_devices
          set status = 'DISABLED', disabled_reason = 'Signed out', updated_at = now()
        where token = $1 and tenant_id = $2::uuid and driver_id = $3::uuid`,
      [token, tenantId, driverId],
    );
    return { registered: false };
  }

  /**
   * The driver's notice history ("Avisos"): the last 30 days, newest first, one row per notice even
   * when it went to several phones, with the order number and the delivery's current state.
   */
  async driverNotices(tenantId: string, driverId: string) {
    const rows = await this.db.query<{
      id: string;
      kind: string;
      title: string;
      body: string;
      delivery_id: string | null;
      order_number: string | number | null;
      delivery_status: string | null;
      created_at: Date;
    }>(
      `select n.id, n.kind, n.title, n.body, n.delivery_id, o.order_number, d.status as delivery_status, n.created_at
         from (select distinct on (m.kind, coalesce(m.data->>'deliveryId', m.id::text))
                      m.id::text, m.kind, m.title, m.body, m.data->>'deliveryId' as delivery_id, m.created_at
                 from public.push_messages m
                where m.tenant_id = $1::uuid and m.driver_id = $2::uuid and m.status = 'SENT'
                  and m.created_at > now() - interval '30 days'
                order by m.kind, coalesce(m.data->>'deliveryId', m.id::text), m.created_at desc) n
         left join public.deliveries d
           on d.tenant_id = $1::uuid
          and n.delivery_id ~ '^[0-9a-f-]{36}$' and d.id = n.delivery_id::uuid
         left join public.orders o on o.id = d.order_id
        order by n.created_at desc
        limit 50`,
      [tenantId, driverId],
    );
    return {
      notices: rows.rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        title: r.title,
        body: r.body,
        deliveryId: r.delivery_id,
        // order_number is bigint: pg returns it as a string.
        orderNumber: r.order_number === null ? null : Number(r.order_number),
        deliveryStatus: r.delivery_status,
        createdAt: r.created_at.toISOString(),
      })),
    };
  }

  /**
   * "Nuevo envío asignado", sent by the outbox after the assignment is committed. Never throws: a
   * push failure must not stop the outbox (the driver screen still refreshes on its own).
   */
  async sendDriverAssigned(
    tenantId: string,
    driverId: string,
    deliveryId: string,
    branchName: string | null,
  ): Promise<void> {
    try {
      // What the driver needs at a glance: order, where to pick up, where to go, cash to collect.
      const info = await this.db.query<{
        order_number: string | null;
        pickup: string | null;
        address: string | null;
        cash: string | null;
        currency: string | null;
      }>(
        `select o.order_number::text, coalesce(d.pickup_name, b.name) as pickup, d.address_text as address,
                p.amount::text as cash, p.currency
           from public.deliveries d
           join public.orders o on o.id = d.order_id and o.tenant_id = d.tenant_id
           left join public.branches b on b.id = d.branch_id
           left join public.order_payments p
             on p.order_id = o.id and p.tenant_id = o.tenant_id and p.method = 'CASH'
            and p.provider = 'DRIVER_COD' and p.status = 'AWAITING_CONFIRMATION'
          where d.id = $1::uuid and d.tenant_id = $2::uuid
          limit 1`,
        [deliveryId, tenantId],
      );
      await this.sendToDriver(
        tenantId,
        driverId,
        'DELIVERY_ASSIGNED',
        assignedMessage(deliveryId, branchName, info.rows[0]),
      );
    } catch (e: unknown) {
      this.logger.warn(
        `Push DELIVERY_ASSIGNED failed: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  async sendToDriver(
    tenantId: string,
    driverId: string,
    kind: string,
    message: PushMessage,
  ): Promise<number> {
    const provider = pushProvider();
    if (!provider) return 0;
    const devices = await this.db.query<{ id: string; token: string; platform: string }>(
      `select id::text, token, platform from public.push_devices
        where tenant_id = $1::uuid and driver_id = $2::uuid and status = 'ACTIVE'`,
      [tenantId, driverId],
    );
    let sent = 0;
    for (const device of devices.rows) {
      const result = await this.deliver(provider, device.token, message, device.platform === 'IOS' ? 'IOS' : 'ANDROID');
      if (result.ok) sent++;
      else if (result.unregistered) {
        await this.db.query(
          `update public.push_devices
              set status = 'DISABLED', disabled_reason = 'Token no longer valid', updated_at = now()
            where id = $1::uuid`,
          [device.id],
        );
      }
      await this.db.query(
        `insert into public.push_messages
           (tenant_id, device_id, driver_id, provider, kind, title, body, data, status, error_message)
         values ($1::uuid, $2::uuid, $10::uuid, $3, $4, $5, $6, $7::jsonb, $8, $9)`,
        [
          tenantId,
          device.id,
          provider,
          kind,
          message.title,
          message.body,
          JSON.stringify(message.data),
          result.ok ? 'SENT' : 'FAILED',
          result.ok ? null : result.error.slice(0, 300),
          driverId,
        ],
      );
    }
    return sent;
  }

  private async deliver(
    provider: PushProviderName,
    token: string,
    message: PushMessage,
    platform: 'ANDROID' | 'IOS',
  ): Promise<PushSendResult> {
    if (provider === 'SIMULATED') return { ok: true };
    const config = fcmConfig();
    if (!config)
      return { ok: false, unregistered: false, error: 'FCM not configured' };
    const response = await fetch(
      `https://fcm.googleapis.com/v1/projects/${config.projectId}/messages:send`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${await this.fcmAccessToken(config)}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(fcmBody(token, message, platform)),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (response.ok) return { ok: true };
    const text = await response.text().catch(() => '');
    return {
      ok: false,
      unregistered: fcmTokenIsDead(response.status, text),
      error: `FCM ${response.status}: ${text}`,
    };
  }

  /** OAuth token for FCM, reused until a minute before it expires. */
  private async fcmAccessToken(config: FcmConfig): Promise<string> {
    const now = Date.now();
    if (this.accessToken && this.accessToken.expiresAt - 60_000 > now) {
      return this.accessToken.value;
    }
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: fcmAssertion(config, Math.floor(now / 1000)),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new Error(`FCM OAuth ${response.status}`);
    }
    const json = (await response.json()) as {
      access_token: string;
      expires_in: number;
    };
    this.accessToken = {
      value: json.access_token,
      expiresAt: now + json.expires_in * 1000,
    };
    return json.access_token;
  }
}
