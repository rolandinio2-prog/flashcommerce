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
import {
  LAYOUT_ERROR,
  STORE_LAYOUTS,
  assertModelFits,
  collectionWords,
  modelsFor,
  showcaseWords,
} from './store-models';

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
  'coverTitle',
  'houseDishes',
  'storyTitle',
  'storyText',
  'storyImageId',
  'picksTitle',
  'picks',
  'entriesTitle',
  'entries',
  'pieceTitle',
  'pieceText',
  'pieceImageId',
  'noticeText',
  'noticeLink',
  'noticeCategoryId',
  'showcaseTitle',
  'phrases',
  'videosTitle',
] as const;
export type DesignField = (typeof DESIGN_FIELDS)[number];
/** Every value is text or null; the lists are their JSON, always written by `listText`. */
type Design = Record<DesignField, string | null>;
export type HouseDish = { productId: string; fireImageId: string | null };
/** Colección: a category with its photo and a phrase. */
export type CategoryEntry = {
  categoryId: string;
  imageId: string | null;
  phrase: string | null;
};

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
  coverTitle: 'cover_title',
  houseDishes: 'house_dishes',
  storyTitle: 'story_title',
  storyText: 'story_text',
  storyImageId: 'story_image_id',
  picksTitle: 'picks_title',
  picks: 'picks',
  entriesTitle: 'entries_title',
  entries: 'entries',
  pieceTitle: 'piece_title',
  pieceText: 'piece_text',
  pieceImageId: 'piece_image_id',
  noticeText: 'notice_text',
  noticeLink: 'notice_link',
  noticeCategoryId: 'notice_category_id',
  showcaseTitle: 'showcase_title',
  phrases: 'phrases',
  videosTitle: 'videos_title',
};
const IMAGE_FIELDS = [
  'logoImageId',
  'coverImageId',
  'storyImageId',
  'pieceImageId',
] as const;
const LIST_FIELDS = ['houseDishes', 'picks', 'entries', 'phrases'] as const;
/** Read as text, like the ids they are compared with. */
const ID_FIELDS: readonly string[] = [...IMAGE_FIELDS, 'noticeCategoryId'];
export const MAX_HOUSE_DISHES = 3;
export const MAX_PICKS = 8;
export const MAX_ENTRIES = 3;
export const MAX_PHRASES = 4;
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

/** One fixed key order, so the draft and the published value can be compared as text. */
const listText = (list: unknown[]) =>
  list.length ? JSON.stringify(list) : null;

const dishesText = (list: HouseDish[]) =>
  listText(
    list.map(({ productId, fireImageId }) => ({ productId, fireImageId })),
  );
const entriesText = (list: CategoryEntry[]) =>
  listText(
    list.map(({ categoryId, imageId, phrase }) => ({
      categoryId,
      imageId,
      phrase,
    })),
  );

const parseList = <T>(v: string | null | undefined): T[] =>
  v ? (JSON.parse(v) as T[]) : [];
export const parseDishes = (v: string | null) => parseList<HouseDish>(v);

const uuid = (v: unknown, error: string) => {
  if (typeof v !== 'string' || !UUID.test(v))
    throw new BadRequestException(error);
  return v.toLowerCase();
};

function normalizePicks(v: unknown): string | null {
  if (v === null) return null;
  if (!Array.isArray(v) || v.length > MAX_PICKS)
    throw new BadRequestException(`Elige hasta ${MAX_PICKS} productos.`);
  const list = v.map((id) => uuid(id, 'El producto no es válido.'));
  if (new Set(list).size !== list.length)
    throw new BadRequestException('Ese producto ya está en la lista.');
  return listText(list);
}

/** Short phrases in their order; an empty one is left out. */
function normalizePhrases(v: unknown): string | null {
  if (v === null) return null;
  if (!Array.isArray(v) || v.length > MAX_PHRASES)
    throw new BadRequestException(`Escribe hasta ${MAX_PHRASES} frases.`);
  return listText(
    v
      .map((phrase: unknown) => text(phrase, 40, 'La frase'))
      .filter((phrase) => phrase !== null),
  );
}

function normalizeEntries(v: unknown): string | null {
  if (v === null) return null;
  if (!Array.isArray(v) || v.length > MAX_ENTRIES)
    throw new BadRequestException(`Elige hasta ${MAX_ENTRIES} categorías.`);
  const list = v.map((e: unknown) => {
    const {
      categoryId,
      imageId = null,
      phrase = null,
    } = (e ?? {}) as Record<string, unknown>;
    return {
      categoryId: uuid(categoryId, 'La categoría no es válida.'),
      imageId:
        imageId === null ? null : uuid(imageId, 'La imagen no es válida.'),
      phrase: text(phrase, 80, 'La frase'),
    };
  });
  if (new Set(list.map((e) => e.categoryId)).size !== list.length)
    throw new BadRequestException('Esa categoría ya está en la lista.');
  return entriesText(list);
}

function normalizeDishes(v: unknown): string | null {
  if (v === null) return null;
  if (!Array.isArray(v) || v.length > MAX_HOUSE_DISHES)
    throw new BadRequestException(`Elige hasta ${MAX_HOUSE_DISHES} platos.`);
  const list = v.map((d: unknown) => {
    const { productId, fireImageId = null } = (d ?? {}) as Record<
      string,
      unknown
    >;
    if (typeof productId !== 'string' || !UUID.test(productId))
      throw new BadRequestException('El plato no es válido.');
    if (
      fireImageId !== null &&
      (typeof fireImageId !== 'string' || !UUID.test(fireImageId))
    )
      throw new BadRequestException('La imagen no es válida.');
    return {
      productId: productId.toLowerCase(),
      fireImageId: fireImageId?.toLowerCase() ?? null,
    };
  });
  if (new Set(list.map((d) => d.productId)).size !== list.length)
    throw new BadRequestException('Ese plato ya está en la lista.');
  return dishesText(list);
}

/** Normalizes and validates one field of the draft. Images are checked against the business later. */
export function normalizeField(field: DesignField, v: unknown): string | null {
  switch (field) {
    case 'logoImageId':
    case 'coverImageId':
    case 'storyImageId':
    case 'pieceImageId':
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
      if (typeof v !== 'string' || !STORE_LAYOUTS.includes(v))
        throw new BadRequestException(LAYOUT_ERROR);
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
    case 'coverTitle':
      return text(v, 60, 'El título de la portada');
    case 'storyTitle':
      return text(v, 80, 'El título de la historia');
    case 'storyText':
      return text(v, 400, 'Tu historia');
    case 'houseDishes':
      return normalizeDishes(v);
    case 'picks':
      return normalizePicks(v);
    case 'entries':
      return normalizeEntries(v);
    case 'phrases':
      return normalizePhrases(v);
    case 'noticeText':
      return text(v, 80, 'El aviso');
    case 'noticeLink':
      return text(v, 30, 'El texto del enlace');
    case 'noticeCategoryId':
      return v === null ? null : uuid(v, 'La categoría no es válida.');
    case 'picksTitle':
    case 'entriesTitle':
    case 'showcaseTitle':
    case 'videosTitle':
      return text(v, 60, 'El título de la sección');
    case 'pieceTitle':
      return text(v, 80, 'El título de la pieza');
    case 'pieceText':
      return text(v, 400, 'El texto de la pieza');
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

/** Something already in the list that was deleted leaves it; any other unknown one is refused. */
export function keepOwn<T>(
  list: T[],
  idOf: (item: T) => string,
  own: { id: string }[],
  saved: string[],
  error: string,
): T[] {
  const found = new Set(own.map((r) => r.id));
  if (list.some((x) => !found.has(idOf(x)) && !saved.includes(idOf(x))))
    throw new NotFoundException(error);
  return list.filter((x) => found.has(idOf(x)));
}

const selectColumn = (f: DesignField) =>
  f === 'promoEndsAt'
    ? `to_char(promo_ends_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`
    : `${COLUMN[f]}${ID_FIELDS.includes(f) || (LIST_FIELDS as readonly string[]).includes(f) ? '::text' : ''}`;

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
    published.houseDishes = dishesText(parseDishes(published.houseDishes));
    published.picks = listText(parseList<string>(published.picks));
    published.entries = entriesText(parseList(published.entries));
    published.phrases = listText(parseList<string>(published.phrases));
    const draft = Object.fromEntries(
      Object.entries(row?.draft ?? {}).filter(([k]) =>
        (DESIGN_FIELDS as readonly string[]).includes(k),
      ),
    ) as Partial<Design>;
    return { published, draft, publishedAt: row?.publishedAt ?? null };
  }

  private view(
    state: Awaited<ReturnType<StoreDesignService['read']>>,
    store: Awaited<ReturnType<StoreDesignService['store']>>,
  ) {
    const shape = (d: Design) => ({
      ...d,
      logoUrl: d.logoImageId ? imageUrl(d.logoImageId) : null,
      coverUrl: d.coverImageId ? imageUrl(d.coverImageId) : null,
      storyImageUrl: d.storyImageId ? imageUrl(d.storyImageId) : null,
      houseDishes: parseDishes(d.houseDishes).map((x) => ({
        ...x,
        fireImageUrl: x.fireImageId ? imageUrl(x.fireImageId) : null,
      })),
      pieceImageUrl: d.pieceImageId ? imageUrl(d.pieceImageId) : null,
      picks: parseList<string>(d.picks),
      phrases: parseList<string>(d.phrases),
      entries: parseList<CategoryEntry>(d.entries).map((x) => ({
        ...x,
        imageUrl: x.imageId ? imageUrl(x.imageId) : null,
      })),
      contrast: d.brandColor
        ? Math.round(contrastWithWhite(d.brandColor) * 10) / 10
        : null,
    });
    const merged = { ...state.published, ...state.draft };
    return {
      businessName: store.name,
      dishes: store.dishes,
      categories: store.categories,
      words: collectionWords(store.category),
      showcaseWords: showcaseWords(store.category),
      models: modelsFor(store.category, merged.storeLayout),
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
    const r = await c.query<{
      name: string;
      business_category: string;
      store_subdomain: string | null;
    }>(
      'select name, business_category, store_subdomain from public.tenants where id=$1::uuid',
      [tenantId],
    );
    // What the models can show: products («Platos de la casa», «Productos para elegir») and categories.
    const dishes = await c.query<{
      id: string;
      name: string;
      imageUrl: string | null;
      colors: string[];
      sizes: string[];
    }>(
      `select p.id::text, p.name, p.image_url as "imageUrl",
         array(select v.variant_color_hex from public.products v where v.tenant_id=p.tenant_id and v.presentation_parent_id=p.id
           and v.active and v.variant_color_hex is not null group by 1 order by min(v.presentation_sort_order)) as colors,
         array(select v.variant_size from public.products v where v.tenant_id=p.tenant_id and v.presentation_parent_id=p.id
           and v.active and v.variant_size is not null group by 1 order by min(v.presentation_sort_order)) as sizes
        from public.products p
        where p.tenant_id=$1::uuid and p.active and p.presentation_parent_id is null and p.garnish_parent_id is null
        order by p.name limit 500`,
      [tenantId],
    );
    const categories = await c.query<{
      id: string;
      name: string;
      imageUrl: string | null;
    }>(
      `select g.id::text, g.name, (select p.image_url from public.products p where p.tenant_id=g.tenant_id and p.category_id=g.id
           and p.active and p.presentation_parent_id is null and p.garnish_parent_id is null and p.image_url is not null
           order by p.name limit 1) as "imageUrl"
        from public.product_categories g where g.tenant_id=$1::uuid and g.active order by g.sort_order, g.name`,
      [tenantId],
    );
    return {
      dishes: dishes.rows,
      categories: categories.rows,
      name: r.rows[0]?.name ?? '',
      category: r.rows[0]?.business_category ?? null,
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
      const store = await this.store(c, p.tenantId);
      if (values.storeLayout)
        assertModelFits(values.storeLayout, store.category);
      const dishes = parseDishes(values.houseDishes ?? null);
      const picks = parseList<string>(values.picks);
      const entries = parseList<CategoryEntry>(values.entries);
      const images = [
        ...new Set(
          [
            ...IMAGE_FIELDS.map((f) => values[f]),
            ...dishes.map((d) => d.fireImageId),
            ...entries.map((e) => e.imageId),
          ].filter((id): id is string => Boolean(id)),
        ),
      ];
      if (images.length) {
        const own = await c.query(
          'select 1 from public.catalog_images where tenant_id=$1::uuid and id=any($2::uuid[])',
          [p.tenantId, images],
        );
        if (own.rowCount !== images.length)
          throw new NotFoundException('Imagen no encontrada.');
      }
      if (values.noticeCategoryId) {
        const own = await c.query(
          'select 1 from public.product_categories where tenant_id=$1::uuid and id=$2::uuid',
          [p.tenantId, values.noticeCategoryId],
        );
        if (!own.rowCount)
          throw new NotFoundException('Categoría no encontrada.');
      }
      await c.query(
        'insert into public.tenant_branding (tenant_id) values ($1::uuid) on conflict (tenant_id) do nothing',
        [p.tenantId],
      );
      const state = await this.read(c, p.tenantId, true);
      if (dishes.length) {
        const own = await c.query<{ id: string }>(
          `select id::text from public.products where tenant_id=$1::uuid and id=any($2::uuid[])
             and presentation_parent_id is null and garnish_parent_id is null`,
          [p.tenantId, dishes.map((d) => d.productId)],
        );
        values.houseDishes = dishesText(
          keepOwn(
            dishes,
            (d) => d.productId,
            own.rows,
            [state.published, state.draft].flatMap((d) =>
              parseDishes(d.houseDishes ?? null).map((x) => x.productId),
            ),
            'Plato no encontrado.',
          ),
        );
      }
      const saved = <T>(field: 'picks' | 'entries') =>
        [state.published, state.draft].flatMap((d) => parseList<T>(d[field]));
      if (picks.length) {
        const own = await c.query<{ id: string }>(
          `select id::text from public.products where tenant_id=$1::uuid and id=any($2::uuid[])
             and presentation_parent_id is null and garnish_parent_id is null`,
          [p.tenantId, picks],
        );
        values.picks = listText(
          keepOwn(
            picks,
            (id) => id,
            own.rows,
            saved<string>('picks'),
            'Producto no encontrado.',
          ),
        );
      }
      if (entries.length) {
        const own = await c.query<{ id: string }>(
          'select id::text from public.product_categories where tenant_id=$1::uuid and id=any($2::uuid[])',
          [p.tenantId, entries.map((e) => e.categoryId)],
        );
        values.entries = entriesText(
          keepOwn(
            entries,
            (e) => e.categoryId,
            own.rows,
            saved<CategoryEntry>('entries').map((e) => e.categoryId),
            'Categoría no encontrada.',
          ),
        );
      }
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
      return this.view({ ...state, draft }, store);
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
