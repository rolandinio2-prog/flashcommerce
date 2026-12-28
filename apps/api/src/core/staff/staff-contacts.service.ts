import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { recoveryPhone } from '../../commerce/order/recovery-access';
import { DatabaseService } from '../database/database.service';
import type { StaffSessionPrincipal } from './staff.types';

/** CRM stage 1 (design/crm/PLAN.md): the people who ordered from the store plus the ones it added. */
export const CONTACT_FILTERS = [
  'ALL',
  'WITH_PERMISSION',
  'INACTIVE_60',
] as const;
export type ContactFilter = (typeof CONTACT_FILTERS)[number];

const LIST_LIMIT = 200;
const HISTORY_LIMIT = 20;
const MAX_TAGS = 10;

export interface ContactSummary {
  phone: string;
  name: string;
  orders: number;
  lastOrderAt: string | null;
  tags: string[];
  /** An active promotion consent for this store (stage 2). */
  permission: boolean;
}

export interface ContactInput {
  firstName?: unknown;
  lastName?: unknown;
  phone?: unknown;
  email?: unknown;
  tags?: unknown;
  note?: unknown;
}

/** An 8-digit Bolivian mobile, or null. */
export function contactPhone(value: unknown): string | null {
  const phone = recoveryPhone(value);
  return /^[67]\d{7}$/.test(phone) ? phone : null;
}

function text(
  value: unknown,
  max: number,
  field: string,
  required: boolean,
): string | null {
  if (value === undefined || value === null || value === '') {
    if (required) throw new BadRequestException(`Escribe ${field}.`);
    return null;
  }
  if (typeof value !== 'string')
    throw new BadRequestException(`Revisa ${field}.`);
  const clean = value.replace(/\s+/g, ' ').trim();
  if (!clean) {
    if (required) throw new BadRequestException(`Escribe ${field}.`);
    return null;
  }
  if (clean.length > max)
    throw new BadRequestException(
      `${field[0].toUpperCase()}${field.slice(1)} admite hasta ${max} caracteres.`,
    );
  return clean;
}

export function contactTags(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value))
    throw new BadRequestException('Revisa las etiquetas.');
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of value) {
    const tag = text(raw, 30, 'la etiqueta', true) as string;
    const key = tag.toLocaleLowerCase('es');
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }
  if (tags.length > MAX_TAGS)
    throw new BadRequestException(
      `Un contacto admite hasta ${MAX_TAGS} etiquetas.`,
    );
  return tags;
}

function email(value: unknown): string | null {
  const clean = text(value, 254, 'el correo', false);
  if (clean && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean))
    throw new BadRequestException('Revisa el correo.');
  return clean ? clean.toLowerCase() : null;
}

// The store's orders by phone. Cancelled orders do not count as purchases.
const ORDERS = `
  orders_by_phone as (
    select right(regexp_replace(o.customer_phone, '\\D', '', 'g'), 8) as phone, o.customer_name, o.created_at
      from public.orders o
     where o.tenant_id = $1::uuid and o.status <> 'CANCELLED' and o.customer_phone is not null
  ),
  bought as (
    select phone, count(*)::int as orders, max(created_at) as last_at,
           (array_agg(customer_name order by created_at desc))[1] as order_name
      from orders_by_phone where phone ~ '^[67][0-9]{7}$' group by phone
  )`;

/**
 * The digits to look for in the phones, only when the search is written like a phone: a name or a tag with
 * a number in it («Talla 7») would otherwise match every phone with that digit.
 */
export function phoneSearch(search: string): string {
  if (!/^[+\d\s().-]+$/.test(search)) return '';
  // The phones are stored without the country code.
  return search.replace(/^\s*(?:\+|00)\s*591/, '').replace(/\D/g, '');
}

@Injectable()
export class StaffContactsService {
  constructor(private readonly database: DatabaseService) {}

  private tenant(principal: StaffSessionPrincipal): string {
    if (
      !['ADMIN', 'MANAGER'].includes(principal.role) ||
      principal.passwordChangeRequired
    )
      throw new ForbiddenException('Contacts access denied');
    return principal.tenantId;
  }

  async list(
    principal: StaffSessionPrincipal,
    filter: unknown,
    query: unknown,
  ) {
    const tenant = this.tenant(principal);
    const which: ContactFilter =
      filter === 'INACTIVE_60' || filter === 'WITH_PERMISSION' ? filter : 'ALL';
    const search =
      typeof query === 'string'
        ? query.replace(/\s+/g, ' ').trim().slice(0, 60)
        : '';
    const digits = phoneSearch(search);
    const { rows } = await this.database.query<{
      phone: string;
      name: string;
      orders: number;
      last_at: Date | null;
      tags: string[] | null;
      inactive: boolean;
      permission: boolean;
      matches: boolean;
    }>(
      `with ${ORDERS},
       everyone as (
         select coalesce(c.phone, b.phone) as phone,
                coalesce(nullif(trim(concat_ws(' ', c.first_name, c.last_name)), ''), b.order_name, 'Sin nombre') as name,
                coalesce(b.orders, 0) as orders, b.last_at, c.tags
           from bought b
           full join (select * from public.fastpay_store_contacts where tenant_id = $1::uuid) c on c.phone = b.phone
       )
       select e.*,
              (e.last_at is null or e.last_at < now() - interval '60 days') as inactive,
              exists (select 1 from public.fastpay_promo_consents k where k.tenant_id = $1::uuid and k.phone = e.phone and k.revoked_at is null) as permission,
              ($2::text = '' or e.name ilike '%' || $2::text || '%' or ($3::text <> '' and e.phone like '%' || $3::text || '%')
                or exists (select 1 from unnest(coalesce(e.tags, '{}')) t where t ilike '%' || $2::text || '%')) as matches
         from everyone e`,
      [tenant, search.replace(/[%_\\]/g, (c) => `\\${c}`), digits],
    );
    const all = rows.length;
    const inactive = rows.filter((r) => r.inactive).length;
    const withPermission = rows.filter((r) => r.permission).length;
    const shown = rows
      .filter(
        (r) =>
          r.matches &&
          (which === 'ALL' ||
            (which === 'INACTIVE_60' ? r.inactive : r.permission)),
      )
      .sort(
        (a, b) =>
          (b.last_at?.getTime() ?? 0) - (a.last_at?.getTime() ?? 0) ||
          a.name.localeCompare(b.name, 'es'),
      );
    return {
      counts: { all, withPermission, inactive60: inactive },
      total: shown.length,
      contacts: shown.slice(0, LIST_LIMIT).map((r): ContactSummary => ({
        phone: r.phone,
        name: r.name,
        orders: r.orders,
        lastOrderAt: r.last_at ? r.last_at.toISOString() : null,
        tags: r.tags ?? [],
        permission: r.permission,
      })),
    };
  }

  async detail(principal: StaffSessionPrincipal, phoneParam: string) {
    const tenant = this.tenant(principal);
    const phone = contactPhone(phoneParam);
    if (!phone) throw new NotFoundException('Contact not found');
    const [contact, bought, history, consent, promos] = await Promise.all([
      this.database.query<{
        first_name: string | null;
        last_name: string | null;
        email: string | null;
        note: string | null;
        tags: string[];
        source: string;
        created_at: Date;
      }>(
        `select first_name, last_name, email, note, tags, source, created_at
           from public.fastpay_store_contacts where tenant_id = $1::uuid and phone = $2`,
        [tenant, phone],
      ),
      this.database.query<{
        orders: number;
        last_at: Date | null;
        order_name: string | null;
      }>(
        `with ${ORDERS} select orders, last_at, order_name from bought where phone = $2`,
        [tenant, phone],
      ),
      this.database.query<{
        order_number: string;
        total: string;
        order_type: string;
        status: string;
        created_at: Date;
      }>(
        `select o.order_number::text, o.total::text, o.order_type, o.status, o.created_at
           from public.orders o
          where o.tenant_id = $1::uuid and o.customer_phone is not null
            and right(regexp_replace(o.customer_phone, '\\D', '', 'g'), 8) = $2
          order by o.created_at desc limit ${HISTORY_LIMIT}`,
        [tenant, phone],
      ),
      this.database.query<{ granted_at: Date; source: string }>(
        `select granted_at, source from public.fastpay_promo_consents
          where tenant_id = $1::uuid and phone = $2::text and revoked_at is null`,
        [tenant, phone],
      ),
      this.database.query<{
        body: string | null;
        template: string;
        status: string;
        sent_at: Date;
      }>(
        `select c.body, c.template, m.status, m.sent_at
           from public.fastpay_promo_messages m join public.fastpay_promo_campaigns c on c.id = m.campaign_id
          where m.tenant_id = $1::uuid and m.phone = $2::text and m.sent_at is not null
          order by m.sent_at desc limit ${HISTORY_LIMIT}`,
        [tenant, phone],
      ),
    ]);
    const row = contact.rows[0];
    const sum = bought.rows[0];
    if (!row && !sum) throw new NotFoundException('Contact not found');
    const manualName = row
      ? [row.first_name, row.last_name].filter(Boolean).join(' ')
      : '';
    return {
      phone,
      name: manualName || sum?.order_name || 'Sin nombre',
      email: row?.email ?? null,
      note: row?.note ?? null,
      tags: row?.tags ?? [],
      addedByStore: row?.source === 'MANUAL',
      promotions: consent.rows[0]
        ? {
            since: consent.rows[0].granted_at.toISOString(),
            source: consent.rows[0].source,
          }
        : null,
      messages: promos.rows.map((m) => ({
        title:
          m.template === 'TEXT_PROMO' ? (m.body ?? '') : 'Volver a comprar',
        status: m.status,
        sentAt: m.sent_at.toISOString(),
      })),
      orders: sum?.orders ?? 0,
      lastOrderAt: sum?.last_at ? sum.last_at.toISOString() : null,
      history: history.rows.map((h) => ({
        orderNumber: h.order_number,
        total: Number(h.total),
        orderType: h.order_type,
        status: h.status,
        createdAt: h.created_at.toISOString(),
      })),
    };
  }

  async create(principal: StaffSessionPrincipal, input: ContactInput) {
    const tenant = this.tenant(principal);
    const firstName = text(input.firstName, 60, 'el nombre', true);
    const lastName = text(input.lastName, 60, 'el apellido', true);
    const phone = contactPhone(input.phone);
    if (!phone)
      throw new BadRequestException(
        'Escribe un celular de Bolivia de 8 dígitos que empiece en 6 o 7.',
      );
    const mail = email(input.email);
    const tags = contactTags(input.tags);
    const note = text(input.note, 500, 'la nota', false);
    const { rows } = await this.database.query<{ id: string }>(
      `with ${ORDERS}
       insert into public.fastpay_store_contacts (tenant_id, phone, first_name, last_name, email, note, tags, source)
       select $1::uuid, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text[], 'MANUAL'
        where not exists (select 1 from bought where phone = $2::text)
       on conflict (tenant_id, phone) do nothing
       returning id::text`,
      [tenant, phone, firstName, lastName, mail, note, tags],
    );
    if (!rows[0])
      throw new ConflictException('Ese celular ya está en tus contactos.');
    return this.detail(principal, phone);
  }

  async update(
    principal: StaffSessionPrincipal,
    phoneParam: string,
    input: ContactInput,
  ) {
    const tenant = this.tenant(principal);
    const phone = contactPhone(phoneParam);
    if (!phone) throw new NotFoundException('Contact not found');
    const hasTags = input.tags !== undefined;
    const hasNote = input.note !== undefined;
    if (!hasTags && !hasNote)
      throw new BadRequestException('Nothing to change');
    const tags = hasTags ? contactTags(input.tags) : [];
    const note = hasNote ? text(input.note, 500, 'la nota', false) : null;
    // A buyer who only ordered gets a row the first time the store tags them or writes a note.
    const { rows } = await this.database.query<{ id: string }>(
      `with ${ORDERS}
       insert into public.fastpay_store_contacts (tenant_id, phone, tags, note, source)
       select $1::uuid, $2::text, $3::text[], $4::text, 'ORDER'
        where exists (select 1 from bought where phone = $2::text)
          and not exists (select 1 from public.fastpay_store_contacts where tenant_id = $1::uuid and phone = $2::text)
       on conflict (tenant_id, phone) do nothing
       returning id::text`,
      [tenant, phone, tags, note],
    );
    if (!rows[0]) {
      const updated = await this.database.query(
        `update public.fastpay_store_contacts
            set tags = case when $3::boolean then $4::text[] else tags end,
                note = case when $5::boolean then $6::text else note end,
                updated_at = now()
          where tenant_id = $1::uuid and phone = $2::text`,
        [tenant, phone, hasTags, tags, hasNote, note],
      );
      if (!updated.rowCount) throw new NotFoundException('Contact not found');
    }
    return this.detail(principal, phone);
  }
}
