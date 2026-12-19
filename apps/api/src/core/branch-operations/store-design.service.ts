import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';

import { DatabaseService } from '../database/database.service';
import type { StaffSessionPrincipal } from '../staff/staff.types';
import { BranchOperationsService } from './branch-operations.service';
import { imageUrl } from './catalog-setup.service';

/**
 * P3 «Tienda»: the business edits a draft of how its store looks and publishes it in one step.
 * The public store only reads the published columns of tenant_branding.
 */

export const DESIGN_FIELDS = [
  'logoImageId',
  'coverImageId',
  'brandColor',
  'storeLayout',
  'welcomeMessage',
  'visibleHours',
  'whatsapp',
  'instagram',
  'facebook',
  'promoText',
  'promoEndsAt',
] as const;
export type DesignField = (typeof DESIGN_FIELDS)[number];
type Design = Record<DesignField, string | null>;

const COLUMN: Record<DesignField, string> = {
  logoImageId: 'logo_image_id',
  coverImageId: 'cover_image_id',
  brandColor: 'brand_color',
  storeLayout: 'store_layout',
  welcomeMessage: 'welcome_message',
  visibleHours: 'visible_hours',
  whatsapp: 'whatsapp',
  instagram: 'instagram',
  facebook: 'facebook',
  promoText: 'promo_text',
  promoEndsAt: 'promo_ends_at',
};
const LAYOUTS = ['VITRINA', 'MOSTRADOR', 'LIBRETA', 'TARJETAS'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MIN_CONTRAST = 4.5;

/** WCAG contrast of white on the color (the same as the color on white). */
export function contrastWithWhite(hex: string): number {
  const channel = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return 1.05 / (l + 0.05);
}

/** The same hue darkened until it reaches the minimum contrast. */
export function readableShade(hex: string): string {
  let [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const toHex = () =>
    `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
  for (let i = 0; i < 100 && contrastWithWhite(toHex()) < MIN_CONTRAST; i++) {
    [r, g, b] = [r, g, b].map((v) => Math.floor(v * 0.97));
  }
  return toHex();
}

const text = (v: unknown, max: number, label: string) => {
  if (v === null) return null;
  if (typeof v !== 'string')
    throw new BadRequestException(`${label} no es válido.`);
  const t = v.trim().replace(/\s+/g, ' ');
  if (t.length > max)
    throw new BadRequestException(`${label}: hasta ${max} letras.`);
  return t || null;
};

/** Normalizes and validates one field of the draft. Images are checked against the business later. */
export function normalizeField(field: DesignField, v: unknown): string | null {
  switch (field) {
    case 'logoImageId':
    case 'coverImageId':
      if (v === null) return null;
      if (typeof v !== 'string' || !UUID.test(v))
        throw new BadRequestException('La imagen no es válida.');
      return v.toLowerCase();
    case 'brandColor': {
      if (v === null) return null;
      if (typeof v !== 'string' || !/^#?[0-9a-fA-F]{6}$/.test(v.trim()))
        throw new BadRequestException('El color debe tener la forma #C8102E.');
      const c = v.trim().replace(/^#?/, '#').toUpperCase();
      return c;
    }
    case 'storeLayout':
      if (typeof v !== 'string' || !LAYOUTS.includes(v))
        throw new BadRequestException(
          'Elige Vitrina, Mostrador, Libreta o Tarjetas.',
        );
      return v;
    case 'welcomeMessage':
      return text(v, 120, 'El mensaje de bienvenida');
    case 'visibleHours':
      return text(v, 160, 'Los horarios');
    case 'whatsapp': {
      const t = text(v, 30, 'El WhatsApp');
      if (!t) return null;
      const digits = t.replace(/[\s()-]/g, '');
      const full = /^\d{8}$/.test(digits) ? `+591${digits}` : digits;
      if (!/^\+\d{8,15}$/.test(full))
        throw new BadRequestException(
          'Escribe el WhatsApp con su código de país, por ejemplo +591 70012345.',
        );
      return full;
    }
    case 'instagram': {
      const t = text(v, 120, 'El Instagram');
      if (!t) return null;
      const user = t
        .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
        .replace(/^@/, '')
        .replace(/\/.*$/, '');
      if (!/^[A-Za-z0-9._]{1,30}$/.test(user))
        throw new BadRequestException(
          'Escribe el usuario de Instagram, por ejemplo @mrpollo.bo.',
        );
      return user;
    }
    case 'facebook': {
      const t = text(v, 160, 'El Facebook');
      if (!t) return null;
      const page = t
        .replace(/^https?:\/\/(www\.|m\.)?(facebook|fb)\.com\//i, '')
        .replace(/[/?#].*$/, '');
      if (!/^[A-Za-z0-9.-]{2,100}$/.test(page))
        throw new BadRequestException(
          'Escribe el nombre de la página o su enlace de Facebook.',
        );
      return page;
    }
    case 'promoText':
      return text(v, 80, 'La promoción');
    case 'promoEndsAt': {
      if (v === null) return null;
      const t = typeof v === 'string' ? Date.parse(v) : NaN;
      if (Number.isNaN(t))
        throw new BadRequestException('La fecha de fin no es válida.');
      return new Date(t).toISOString();
    }
  }
}

const selectColumn = (f: DesignField) =>
  f === 'promoEndsAt'
    ? `to_char(promo_ends_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`
    : `${COLUMN[f]}${f.endsWith('ImageId') ? '::text' : ''}`;

const SELECT = `select ${DESIGN_FIELDS.map((f) => `${selectColumn(f)} as "${f}"`).join(', ')},
  draft, published_at::text as "publishedAt"
  from public.tenant_branding where tenant_id=$1::uuid`;

@Injectable()
export class StoreDesignService {
  constructor(
    private readonly db: DatabaseService,
    private readonly operations: BranchOperationsService,
  ) {}

  private async read(c: PoolClient, tenantId: string, lock = false) {
    const r = await c.query<
      Design & { draft: Partial<Design>; publishedAt: string | null }
    >(SELECT + (lock ? ' for update' : ''), [tenantId]);
    const row = r.rows[0];
    const published = Object.fromEntries(
      DESIGN_FIELDS.map((f) => [
        f,
        row?.[f] ?? (f === 'storeLayout' ? 'VITRINA' : null),
      ]),
    ) as Design;
    const draft = Object.fromEntries(
      Object.entries(row?.draft ?? {}).filter(([k]) =>
        (DESIGN_FIELDS as readonly string[]).includes(k),
      ),
    ) as Partial<Design>;
    return { published, draft, publishedAt: row?.publishedAt ?? null };
  }

  private view(
    state: Awaited<ReturnType<StoreDesignService['read']>>,
    store: { name: string; subdomain: string | null },
  ) {
    const shape = (d: Design) => ({
      ...d,
      logoUrl: d.logoImageId ? imageUrl(d.logoImageId) : null,
      coverUrl: d.coverImageId ? imageUrl(d.coverImageId) : null,
      contrast: d.brandColor
        ? Math.round(contrastWithWhite(d.brandColor) * 10) / 10
        : null,
    });
    const merged = { ...state.published, ...state.draft };
    return {
      businessName: store.name,
      storeHost: store.subdomain ? `${store.subdomain}.fastpay.com.bo` : null,
      published: shape(state.published),
      draft: shape(merged),
      changed: Object.keys(state.draft) as DesignField[],
      publishedAt: state.publishedAt,
      minContrast: MIN_CONTRAST,
      suggestedColor:
        merged.brandColor && contrastWithWhite(merged.brandColor) < MIN_CONTRAST
          ? readableShade(merged.brandColor)
          : null,
    };
  }

  private async store(c: PoolClient, tenantId: string) {
    const r = await c.query<{ name: string; store_subdomain: string | null }>(
      'select name, store_subdomain from public.tenants where id=$1::uuid',
      [tenantId],
    );
    return {
      name: r.rows[0]?.name ?? '',
      subdomain: r.rows[0]?.store_subdomain ?? null,
    };
  }

  async get(p: StaffSessionPrincipal) {
    return this.db.withTransaction(async (c) =>
      this.view(
        await this.read(c, p.tenantId),
        await this.store(c, p.tenantId),
      ),
    );
  }

  /** Saves some fields of the draft. A value equal to the published one leaves the draft. */
  async saveDraft(p: StaffSessionPrincipal, input: unknown) {
    if (!input || typeof input !== 'object' || Array.isArray(input))
      throw new BadRequestException('Cuerpo no válido.');
    const entries = Object.entries(input as Record<string, unknown>);
    if (!entries.length) throw new BadRequestException('No hay cambios.');
    const values: Partial<Design> = {};
    for (const [k, v] of entries) {
      if (!(DESIGN_FIELDS as readonly string[]).includes(k))
        throw new BadRequestException(`Campo desconocido: ${k}.`);
      values[k as DesignField] = normalizeField(k as DesignField, v);
    }
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p, true);
      for (const f of ['logoImageId', 'coverImageId'] as const) {
        const id = values[f];
        if (!id) continue;
        const own = await c.query(
          'select 1 from public.catalog_images where tenant_id=$1::uuid and id=$2::uuid',
          [p.tenantId, id],
        );
        if (!own.rowCount) throw new NotFoundException('Imagen no encontrada.');
      }
      await c.query(
        'insert into public.tenant_branding (tenant_id) values ($1::uuid) on conflict (tenant_id) do nothing',
        [p.tenantId],
      );
      const state = await this.read(c, p.tenantId, true);
      const draft = { ...state.draft };
      for (const [k, v] of Object.entries(values) as [
        DesignField,
        string | null,
      ][]) {
        if (state.published[k] === v) delete draft[k];
        else draft[k] = v;
      }
      await c.query(
        'update public.tenant_branding set draft=$2::jsonb, updated_at=now() where tenant_id=$1::uuid',
        [p.tenantId, JSON.stringify(draft)],
      );
      return this.view({ ...state, draft }, await this.store(c, p.tenantId));
    });
  }

  async discard(p: StaffSessionPrincipal) {
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p, true);
      await c.query(
        `update public.tenant_branding set draft='{}'::jsonb, updated_at=now() where tenant_id=$1::uuid`,
        [p.tenantId],
      );
      return this.view(
        await this.read(c, p.tenantId),
        await this.store(c, p.tenantId),
      );
    });
  }

  /** Applies every pending change together; refused while the brand color is not readable. */
  async publish(p: StaffSessionPrincipal) {
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p, true);
      const state = await this.read(c, p.tenantId, true);
      const keys = Object.keys(state.draft) as DesignField[];
      if (!keys.length)
        throw new BadRequestException('No hay cambios para publicar.');
      const promo = { ...state.published, ...state.draft };
      if (!promo.promoText !== !promo.promoEndsAt)
        throw new BadRequestException(
          'Para publicar la promoción, escribe el texto y la fecha de fin.',
        );
      if (
        state.draft.promoEndsAt &&
        Date.parse(state.draft.promoEndsAt) <= Date.now()
      )
        throw new BadRequestException(
          'La promoción debe terminar en el futuro.',
        );
      const color = state.draft.brandColor;
      if (color && contrastWithWhite(color) < MIN_CONTRAST)
        throw new BadRequestException(
          'Para publicar, elige un color que se lea bien.',
        );
      await c.query(
        `update public.tenant_branding set ${keys.map((k, i) => `${COLUMN[k]}=$${i + 2}`).join(', ')},
           draft='{}'::jsonb, published_at=now(), updated_at=now() where tenant_id=$1::uuid`,
        [p.tenantId, ...keys.map((k) => state.draft[k])],
      );
      await this.operations.audit(
        c,
        p,
        'STORE_PUBLISHED',
        null,
        'Tienda',
        Object.fromEntries(keys.map((k) => [k, state.published[k]])),
        Object.fromEntries(keys.map((k) => [k, state.draft[k]])),
      );
      return this.view(
        await this.read(c, p.tenantId),
        await this.store(c, p.tenantId),
      );
    });
  }
}
