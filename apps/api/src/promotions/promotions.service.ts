import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { commercialLinks } from '../core/staff/staff-commercial-links.service';
import {
  STORE_ADDRESS_COLUMNS,
  type StoreAddress,
} from '../platform/store-domains';
import { DatabaseService } from '../core/database/database.service';
import type { PoolClient } from 'pg';
import type { StaffSessionPrincipal } from '../core/staff/staff.types';
import { type PromoTemplate, PromoSender, promoText } from './promo-sender';

/** CRM stage 2 (design/crm/PLAN.md): per-store consent, monthly quota, sends and their log. */
export const AUDIENCES = ['ALL', 'INACTIVE_60', 'TAG'] as const;
export type Audience = (typeof AUDIENCES)[number];
export const TEMPLATES: PromoTemplate[] = ['TEXT_PROMO', 'COME_BACK'];
const BODY_MAX = 120;
const SCHEDULE_MAX_DAYS = 30;
const LA_PAZ = 'America/La_Paz';

/** The text the buyer accepts in the checkout. Kept with each consent. */
export const consentText = (store: string) =>
  `Quiero recibir promociones de ${store} por WhatsApp.`;

/** The store's text goes inside an approved template: no links or phone numbers, FastPay adds the store link. */
export function promoBody(value: unknown): string {
  if (typeof value !== 'string')
    throw new BadRequestException('Escribe el texto de la promoción.');
  const body = value
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.\s]+$/, '');
  if (!body) throw new BadRequestException('Escribe el texto de la promoción.');
  if (body.length > BODY_MAX)
    throw new BadRequestException(
      `El texto admite hasta ${BODY_MAX} caracteres.`,
    );
  if (/https?:|www\.|\.(com|bo|net|org)\b/i.test(body))
    throw new BadRequestException(
      'Quita el enlace: el enlace a tu tienda se agrega solo.',
    );
  if (/\d[\d\s-]{6,}\d/.test(body))
    throw new BadRequestException('Quita el número de teléfono del texto.');
  return body;
}

export function isBaja(text: unknown): boolean {
  return typeof text === 'string' && /^\s*baja[\s.!]*$/i.test(text);
}

const STATUS_RANK: Record<string, number> = {
  QUEUED: 0,
  SENT: 1,
  DELIVERED: 2,
  READ: 3,
};

// Phones with an active consent for the store, with the data each audience needs.
const CONSENTED = `
  consented as (
    select c.phone, c.granted_at,
           (select max(o.created_at) from public.orders o
             where o.tenant_id = c.tenant_id and o.status <> 'CANCELLED' and o.customer_phone is not null
               and right(regexp_replace(o.customer_phone, '\\D', '', 'g'), 8) = c.phone) as last_at,
           (select o.customer_name from public.orders o
             where o.tenant_id = c.tenant_id and o.customer_phone is not null
               and right(regexp_replace(o.customer_phone, '\\D', '', 'g'), 8) = c.phone
             order by o.created_at desc limit 1) as order_name,
           s.first_name, coalesce(s.tags, '{}') as tags
      from public.fastpay_promo_consents c
      left join public.fastpay_store_contacts s on s.tenant_id = c.tenant_id and s.phone = c.phone
     where c.tenant_id = $1::uuid and c.revoked_at is null
  )`;

@Injectable()
export class PromotionsService {
  private readonly logger = new Logger(PromotionsService.name);
  constructor(
    private readonly database: DatabaseService,
    private readonly sender: PromoSender,
  ) {}

  get enabled() {
    return this.sender.enabled;
  }

  private tenant(principal: StaffSessionPrincipal): string {
    if (
      !['ADMIN', 'MANAGER'].includes(principal.role) ||
      principal.passwordChangeRequired
    )
      throw new ForbiddenException('Promotions access denied');
    if (!this.enabled)
      throw new NotFoundException('Promotions are not available');
    return principal.tenantId;
  }

  // ---------------------------------------------------------------- consent

  /** «Quiero recibir promociones de {tienda} por WhatsApp.» ticked in the checkout of this order. */
  async consentFromOrder(orderId: string): Promise<void> {
    if (!this.enabled) return;
    await this.database.query(
      `insert into public.fastpay_promo_consents (tenant_id, phone, source, consent_text, order_id)
       select o.tenant_id, right(regexp_replace(o.customer_phone, '\\D', '', 'g'), 8), 'CHECKOUT',
              'Quiero recibir promociones de ' || t.name || ' por WhatsApp.', o.id
         from public.orders o join public.tenants t on t.id = o.tenant_id
        where o.id = $1::uuid and o.customer_phone is not null
          and right(regexp_replace(o.customer_phone, '\\D', '', 'g'), 8) ~ '^[67][0-9]{7}$'
       on conflict (tenant_id, phone) where revoked_at is null do nothing`,
      [orderId],
    );
  }

  private async customerPhone(
    customerId: string,
  ): Promise<{ phone: string; marketing: boolean }> {
    const { rows } = await this.database.query<{
      phone: string | null;
      marketing: boolean;
    }>(
      `select phone_normalized as phone, marketing_accepted_at is not null as marketing
         from public.fastpay_customers where id = $1::uuid and status = 'ACTIVE' and phone_verified_at is not null`,
      [customerId],
    );
    if (!rows[0]?.phone) throw new NotFoundException('Account not found');
    return { phone: rows[0].phone, marketing: rows[0].marketing };
  }

  /** Mi cuenta → Promociones: every store this phone allowed, plus FastPay's own promotions. */
  async accountList(customerId: string) {
    if (!this.enabled)
      throw new NotFoundException('Promotions are not available');
    const { phone, marketing } = await this.customerPhone(customerId);
    const { rows } = await this.database.query<{
      id: string;
      store: string;
      color: string | null;
      source: string;
      granted_at: Date;
    }>(
      `select c.id::text, t.name as store, b.brand_color as color, c.source, c.granted_at
         from public.fastpay_promo_consents c
         join public.tenants t on t.id = c.tenant_id
         left join public.tenant_branding b on b.tenant_id = c.tenant_id
        where c.phone = $1::text and c.revoked_at is null
        order by c.granted_at desc`,
      [phone],
    );
    return {
      stores: rows.map((r) => ({
        id: r.id,
        store: r.store,
        color: r.color,
        source: r.source,
        since: r.granted_at.toISOString(),
      })),
      fastpay: marketing,
    };
  }

  async accountRevoke(customerId: string, consentId: string) {
    if (!this.enabled)
      throw new NotFoundException('Promotions are not available');
    const { phone } = await this.customerPhone(customerId);
    if (consentId === 'fastpay') {
      await this.database.query(
        'update public.fastpay_customers set marketing_accepted_at = null where id = $1::uuid',
        [customerId],
      );
      return { removed: true };
    }
    if (!/^[0-9a-f-]{36}$/i.test(consentId))
      throw new NotFoundException('Consent not found');
    const { rowCount } = await this.database.query(
      `update public.fastpay_promo_consents set revoked_at = now(), revoked_source = 'ACCOUNT'
        where id = $1::uuid and phone = $2::text and revoked_at is null`,
      [consentId, phone],
    );
    if (!rowCount) throw new NotFoundException('Consent not found');
    return { removed: true };
  }

  /** A reply «BAJA»: withdraws consent for the store of the last promotion this phone received. */
  async inbound(phone: string, text: unknown): Promise<boolean> {
    if (!isBaja(text) || !/^[67]\d{7}$/.test(phone)) return false;
    const { rowCount } = await this.database.query(
      `update public.fastpay_promo_consents c set revoked_at = now(), revoked_source = 'BAJA'
         from (select m.tenant_id from public.fastpay_promo_messages m
                where m.phone = $1::text and m.sent_at is not null order by m.sent_at desc limit 1) last
        where c.tenant_id = last.tenant_id and c.phone = $1::text and c.revoked_at is null`,
      [phone],
    );
    return Boolean(rowCount);
  }

  /** Delivery status from the provider. Never moves backwards; FAILED only before delivery. */
  async status(
    providerId: string,
    status: string,
    errorCode?: string,
  ): Promise<void> {
    const next = {
      sent: 'SENT',
      delivered: 'DELIVERED',
      read: 'READ',
      failed: 'FAILED',
    }[status];
    if (!next || !providerId) return;
    await this.database.query(
      `update public.fastpay_promo_messages set status = $2::text, error_code = coalesce($3::text, error_code), updated_at = now()
        where provider_id = $1::text
          and case $2::text when 'FAILED' then status in ('QUEUED', 'SENT')
                            else (case status when 'QUEUED' then 0 when 'SENT' then 1 when 'DELIVERED' then 2 when 'READ' then 3 else 9 end) < $4::int end`,
      [
        providerId,
        next,
        errorCode?.slice(0, 40) ?? null,
        STATUS_RANK[next] ?? 0,
      ],
    );
  }

  // ---------------------------------------------------------------- staff

  /** ACTIVE: the store pays a plan with a quota. TRIAL: free days, no payment yet. NO_PLAN: no self-service plan. */
  private async plan(tenant: string) {
    const { rows } = await this.database.query<{
      plan: string | null;
      quota: number | null;
      paid: boolean;
      month: Date;
      renews: Date;
    }>(
      `select p.name as plan, p.promo_quota as quota,
              (ts.paid_until >= current_date and exists (
                 select 1 from public.tenant_subscription_payments x where x.tenant_id = ts.tenant_id and x.voided_at is null)) as paid,
              date_trunc('month', now() at time zone '${LA_PAZ}')::date as month,
              (date_trunc('month', now() at time zone '${LA_PAZ}') + interval '1 month')::date as renews
         from (select $1::uuid as tenant_id) me
         left join public.tenant_subscriptions ts on ts.tenant_id = me.tenant_id
         left join public.platform_plans p on p.code = ts.plan_code`,
      [tenant],
    );
    const r = rows[0];
    const state: 'ACTIVE' | 'TRIAL' | 'NO_PLAN' = !r?.plan
      ? 'NO_PLAN'
      : r.paid
        ? 'ACTIVE'
        : 'TRIAL';
    return {
      state,
      planName: r?.plan ?? null,
      quota: r?.quota ?? 0,
      month: r.month,
      renews: r.renews,
    };
  }

  private async usage(
    tenant: string,
    month: Date | string,
    client: Pick<PoolClient, 'query'> = this.database as unknown as Pick<
      PoolClient,
      'query'
    >,
  ) {
    const { rows } = await client.query<{ used: number; reserved: number }>(
      `select count(*) filter (where m.status in ('SENT', 'DELIVERED', 'READ'))::int as used,
              count(*) filter (where m.status = 'QUEUED')::int as reserved
         from public.fastpay_promo_messages m join public.fastpay_promo_campaigns c on c.id = m.campaign_id
        where c.tenant_id = $1::uuid and c.quota_month = $2::date`,
      [tenant, month],
    );
    return rows[0] ?? { used: 0, reserved: 0 };
  }

  async overview(principal: StaffSessionPrincipal) {
    const tenant = this.tenant(principal);
    const plan = await this.plan(tenant);
    const use = await this.usage(tenant, plan.month);
    const { rows } = await this.database.query<{
      id: string;
      template: string;
      body: string | null;
      audience: string;
      audience_tag: string | null;
      status: string;
      scheduled_for: Date | null;
      sent_at: Date | null;
      created_at: Date;
      recipients: number;
      delivered: number;
      read: number;
      failed: number;
    }>(
      `select c.id::text, c.template, c.body, c.audience, c.audience_tag, c.status, c.scheduled_for, c.sent_at, c.created_at, c.recipients,
              count(*) filter (where m.status in ('DELIVERED', 'READ'))::int as delivered,
              count(*) filter (where m.status = 'READ')::int as read,
              count(*) filter (where m.status = 'FAILED')::int as failed
         from public.fastpay_promo_campaigns c left join public.fastpay_promo_messages m on m.campaign_id = c.id
        where c.tenant_id = $1::uuid group by c.id order by coalesce(c.sent_at, c.scheduled_for, c.created_at) desc limit 50`,
      [tenant],
    );
    const { rows: store } = await this.database.query<
      StoreAddress & { name: string; code: string; category: string | null }
    >(
      `select t.name, t.code, t.business_category as category, ${STORE_ADDRESS_COLUMNS} from public.tenants t where t.id = $1::uuid`,
      [tenant],
    );
    return {
      store: store[0]?.name ?? '',
      link: store[0] ? this.storeLink(store[0]) : '',
      state: plan.state,
      plan: plan.planName,
      quota: plan.quota,
      month: plan.month,
      renewsOn: plan.renews,
      used: use.used,
      reserved: use.reserved,
      left: Math.max(0, plan.quota - use.used - use.reserved),
      campaigns: rows.map((r) => ({
        id: r.id,
        template: r.template,
        body: r.body,
        audience: r.audience,
        tag: r.audience_tag,
        status: r.status,
        scheduledFor:
          r.status === 'SCHEDULED'
            ? (r.scheduled_for?.toISOString() ?? null)
            : null,
        at: (r.sent_at ?? r.scheduled_for ?? r.created_at).toISOString(),
        recipients: r.recipients,
        delivered: r.delivered,
        read: r.read,
        failed: r.failed,
      })),
    };
  }

  /** How many contacts with permission each audience reaches right now. */
  async audiences(principal: StaffSessionPrincipal) {
    const tenant = this.tenant(principal);
    const { rows } = await this.database.query<{
      all: number;
      inactive: number;
      tags: { tag: string; count: number }[] | null;
    }>(
      `with ${CONSENTED}
       select count(*)::int as all,
              count(*) filter (where last_at is null or last_at < now() - interval '60 days')::int as inactive,
              (select json_agg(json_build_object('tag', tag, 'count', n) order by n desc, tag)
                 from (select t as tag, count(*)::int as n from consented, unnest(tags) t group by t) x) as tags
         from consented`,
      [tenant],
    );
    return {
      all: rows[0]?.all ?? 0,
      inactive60: rows[0]?.inactive ?? 0,
      tags: rows[0]?.tags ?? [],
    };
  }

  async create(
    principal: StaffSessionPrincipal,
    input: {
      template?: unknown;
      body?: unknown;
      audience?: unknown;
      tag?: unknown;
      scheduledFor?: unknown;
    },
  ) {
    const tenant = this.tenant(principal);
    const template = TEMPLATES.find((t) => t === input.template);
    if (!template) throw new BadRequestException('Elige el mensaje.');
    const body = template === 'TEXT_PROMO' ? promoBody(input.body) : null;
    const audience = AUDIENCES.find((a) => a === input.audience);
    if (!audience) throw new BadRequestException('Elige a quién enviarla.');
    const tag =
      audience === 'TAG' && typeof input.tag === 'string'
        ? input.tag.trim().slice(0, 30)
        : null;
    if (audience === 'TAG' && !tag)
      throw new BadRequestException('Elige la etiqueta.');
    let scheduledFor: Date | null = null;
    if (
      input.scheduledFor !== undefined &&
      input.scheduledFor !== null &&
      input.scheduledFor !== ''
    ) {
      scheduledFor =
        typeof input.scheduledFor === 'string'
          ? new Date(input.scheduledFor)
          : new Date(NaN);
      const now = Date.now();
      if (
        Number.isNaN(scheduledFor.getTime()) ||
        scheduledFor.getTime() < now + 5 * 60_000
      )
        throw new BadRequestException(
          'Elige una fecha y hora con al menos 5 minutos de anticipación.',
        );
      if (scheduledFor.getTime() > now + SCHEDULE_MAX_DAYS * 86_400_000)
        throw new BadRequestException(
          `Puedes programar hasta ${SCHEDULE_MAX_DAYS} días adelante.`,
        );
    }
    const plan = await this.plan(tenant);
    if (plan.state !== 'ACTIVE')
      throw new ForbiddenException(
        'Las promociones se activan cuando pagues tu plan.',
      );

    return this.database.withTransaction(async (client) => {
      // One send at a time per store, so two people cannot both spend the last messages of the quota.
      await client.query('select pg_advisory_xact_lock(hashtext($1))', [
        `promo:${tenant}`,
      ]);
      const month = (
        await client.query<{ month: string }>(
          `select to_char(date_trunc('month', coalesce($1::timestamptz, now()) at time zone '${LA_PAZ}'), 'YYYY-MM-DD') as month`,
          [scheduledFor],
        )
      ).rows[0].month;
      const { rows: phones } = await client.query<{ phone: string }>(
        `with ${CONSENTED}
         select phone from consented
          where $2::text = 'ALL'
             or ($2::text = 'INACTIVE_60' and (last_at is null or last_at < now() - interval '60 days'))
             or ($2::text = 'TAG' and exists (select 1 from unnest(tags) t where lower(t) = lower($3::text)))`,
        [tenant, audience, tag],
      );
      if (!phones.length)
        throw new BadRequestException(
          'Nadie de ese grupo te dio permiso para promociones.',
        );
      const use = await this.usage(tenant, month, client);
      const left = plan.quota - use.used - use.reserved;
      if (phones.length > left)
        throw new ConflictException({
          code: 'QUOTA',
          left: Math.max(0, left),
          message: `Te faltan ${phones.length - Math.max(0, left)} mensajes de cupo. Elige menos destinatarios o espera a que se renueve.`,
        });
      const { rows } = await client.query<{ id: string }>(
        `insert into public.fastpay_promo_campaigns (tenant_id, created_by, template, body, audience, audience_tag, quota_month, scheduled_for, recipients)
         values ($1::uuid, $2::uuid, $3::text, $4::text, $5::text, $6::text, $7::date, coalesce($8::timestamptz, now()), $9::int)
         returning id::text`,
        [
          tenant,
          principal.userId,
          template,
          body,
          audience,
          tag,
          month,
          scheduledFor,
          phones.length,
        ],
      );
      await client.query(
        `insert into public.fastpay_promo_messages (campaign_id, tenant_id, phone)
         select $1::uuid, $2::uuid, unnest($3::text[])`,
        [rows[0].id, tenant, phones.map((p) => p.phone)],
      );
      return {
        id: rows[0].id,
        recipients: phones.length,
        scheduled: Boolean(scheduledFor),
      };
    });
  }

  async detail(principal: StaffSessionPrincipal, id: string) {
    const tenant = this.tenant(principal);
    if (!/^[0-9a-f-]{36}$/i.test(id))
      throw new NotFoundException('Promotion not found');
    const { rows } = await this.database.query<
      StoreAddress & {
        template: PromoTemplate;
        body: string | null;
        audience: string;
        audience_tag: string | null;
        status: string;
        scheduled_for: Date | null;
        sent_at: Date | null;
        created_at: Date;
        recipients: number;
        store: string;
        code: string;
        category: string | null;
      }
    >(
      `select c.template, c.body, c.audience, c.audience_tag, c.status, c.scheduled_for, c.sent_at, c.created_at, c.recipients,
              t.name as store, t.code, t.business_category as category, ${STORE_ADDRESS_COLUMNS}
         from public.fastpay_promo_campaigns c join public.tenants t on t.id = c.tenant_id
        where c.id = $1::uuid and c.tenant_id = $2::uuid`,
      [id, tenant],
    );
    const c = rows[0];
    if (!c) throw new NotFoundException('Promotion not found');
    const { rows: messages } = await this.database.query<{
      phone: string;
      status: string;
      error_code: string | null;
      updated_at: Date;
      name: string | null;
      revoked_at: Date | null;
      revoked_source: string | null;
    }>(
      `select m.phone, m.status, m.error_code, m.updated_at,
              coalesce(nullif(trim(concat_ws(' ', s.first_name, s.last_name)), ''),
                (select o.customer_name from public.orders o where o.tenant_id = m.tenant_id and o.customer_phone is not null
                   and right(regexp_replace(o.customer_phone, '\\D', '', 'g'), 8) = m.phone order by o.created_at desc limit 1)) as name,
              k.revoked_at, k.revoked_source
         from public.fastpay_promo_messages m
         left join public.fastpay_store_contacts s on s.tenant_id = m.tenant_id and s.phone = m.phone
         left join lateral (select revoked_at, revoked_source from public.fastpay_promo_consents
                             where tenant_id = m.tenant_id and phone = m.phone order by granted_at desc limit 1) k on true
        where m.campaign_id = $1::uuid order by m.id`,
      [id],
    );
    const link = this.storeLink(c);
    return {
      id,
      template: c.template,
      body: c.body,
      audience: c.audience,
      tag: c.audience_tag,
      status: c.status,
      scheduledFor:
        c.status === 'SCHEDULED'
          ? (c.scheduled_for?.toISOString() ?? null)
          : null,
      at: (c.sent_at ?? c.scheduled_for ?? c.created_at).toISOString(),
      recipients: c.recipients,
      preview: promoText({
        template: c.template,
        store: c.store,
        value: c.template === 'TEXT_PROMO' ? (c.body ?? '') : 'Ana',
        link,
      }),
      charged: messages.filter((m) =>
        ['SENT', 'DELIVERED', 'READ'].includes(m.status),
      ).length,
      messages: messages.map((m) => ({
        phone: m.phone,
        name: m.name ?? 'Sin nombre',
        status: m.status,
        error: m.error_code,
        at: m.updated_at.toISOString(),
        unsubscribedAt:
          m.revoked_source === 'BAJA' && m.revoked_at
            ? m.revoked_at.toISOString()
            : null,
      })),
    };
  }

  /** The store page the message links to. Never a free URL. */
  storeLink(
    store: StoreAddress & { code: string; category: string | null },
  ): string {
    try {
      return commercialLinks(
        process.env.FLASH_CUSTOMER_URL,
        store.code,
        'x',
        store.category,
        store,
      ).commerceUrl.replace(/^https:\/\//, '');
    } catch {
      throw new ServiceUnavailableException(
        'Public customer URL is not configured',
      );
    }
  }

  // ---------------------------------------------------------------- dispatch

  /** Sends what is due. Each message re-checks consent just before it leaves. */
  async dispatch(limit = 200): Promise<number> {
    if (!this.enabled) return 0;
    const { rows: due } = await this.database.query<{ id: string }>(
      `update public.fastpay_promo_campaigns set status = 'SENDING'
        where status in ('SCHEDULED', 'SENDING') and scheduled_for <= now() returning id::text`,
    );
    let sent = 0;
    for (const { id } of due) {
      const { rows: batch } = await this.database.query<
        StoreAddress & {
          mid: string;
          phone: string;
          template: PromoTemplate;
          body: string | null;
          store: string;
          code: string;
          category: string | null;
          consented: boolean;
          first: string | null;
        }
      >(
        `select m.id::text as mid, m.phone, c.template, c.body, t.name as store, t.code, t.business_category as category, ${STORE_ADDRESS_COLUMNS},
                exists (select 1 from public.fastpay_promo_consents k where k.tenant_id = m.tenant_id and k.phone = m.phone and k.revoked_at is null) as consented,
                coalesce(s.first_name, split_part((select o.customer_name from public.orders o where o.tenant_id = m.tenant_id and o.customer_phone is not null
                   and right(regexp_replace(o.customer_phone, '\\D', '', 'g'), 8) = m.phone order by o.created_at desc limit 1), ' ', 1)) as first
           from public.fastpay_promo_messages m
           join public.fastpay_promo_campaigns c on c.id = m.campaign_id
           join public.tenants t on t.id = c.tenant_id
           left join public.fastpay_store_contacts s on s.tenant_id = m.tenant_id and s.phone = m.phone
          where m.campaign_id = $1::uuid and m.status = 'QUEUED' order by m.id limit $2::int`,
        [id, limit - sent],
      );
      for (const m of batch) {
        if (!m.consented) {
          await this.database.query(
            `update public.fastpay_promo_messages set status = 'SKIPPED', updated_at = now() where id = $1::bigint`,
            [m.mid],
          );
          continue;
        }
        const result = await this.sender.send({
          phone: m.phone,
          template: m.template,
          store: m.store,
          value:
            m.template === 'TEXT_PROMO'
              ? (m.body ?? '')
              : m.first?.trim() || 'de nuevo',
          link: this.storeLink(m),
        });
        const simulated = this.sender.mode === 'simulated';
        await this.database.query(
          `update public.fastpay_promo_messages
              set status = $2::text, provider_id = $3::text, error_code = $4::text, sent_at = case when $2::text = 'FAILED' then null else now() end, updated_at = now()
            where id = $1::bigint and status = 'QUEUED'`,
          result.ok
            ? [m.mid, simulated ? 'DELIVERED' : 'SENT', result.providerId, null]
            : [m.mid, 'FAILED', null, result.error],
        );
        sent += 1;
      }
      await this.database.query(
        `update public.fastpay_promo_campaigns set status = 'SENT', sent_at = now()
          where id = $1::uuid and not exists (select 1 from public.fastpay_promo_messages where campaign_id = $1::uuid and status = 'QUEUED')`,
        [id],
      );
      if (sent >= limit) break;
    }
    if (sent) this.logger.log(`Promotions: ${sent} messages processed`);
    return sent;
  }
}
