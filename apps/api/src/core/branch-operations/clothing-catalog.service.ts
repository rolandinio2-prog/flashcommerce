import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import type { PoolClient } from 'pg';

import { DatabaseService } from '../database/database.service';
import type { StaffSessionPrincipal } from '../staff/staff.types';
import {
  BranchOperationsService,
  objectInput,
} from './branch-operations.service';
import { imageUrl } from './catalog-setup.service';

export const MAX_PHOTOS = 6;
export const MAX_MEASURES = 6;
export const MAX_GUIDE_ROWS = 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// eslint-disable-next-line no-control-regex -- rejects control characters in user input
const CONTROL = /[\u0000-\u001f\u007f]/;

function label(v: unknown, field: string, max: number) {
  if (
    typeof v !== 'string' ||
    !v.trim() ||
    v.trim().length > max ||
    CONTROL.test(v)
  )
    throw new BadRequestException(`${field}: de 1 a ${max} caracteres.`);
  return v.trim();
}

export interface PhotoInput {
  imageId: string;
  color: string | null;
}

/** Validates the photo list of a garment: up to 6, no repeats, colours from the garment. */
export function photosInput(input: unknown, colors: string[]): PhotoInput[] {
  const v = objectInput(input, ['photos']);
  if (!Array.isArray(v.photos) || v.photos.length > MAX_PHOTOS)
    throw new BadRequestException(`Hasta ${MAX_PHOTOS} fotos por producto.`);
  const seen = new Set<string>();
  return v.photos.map((raw) => {
    const p = objectInput(raw, ['imageId', 'color']);
    if (typeof p.imageId !== 'string' || !UUID.test(p.imageId))
      throw new BadRequestException('imageId no es válido.');
    if (seen.has(p.imageId))
      throw new BadRequestException('Una foto está repetida.');
    seen.add(p.imageId);
    let color: string | null = null;
    if (p.color !== undefined && p.color !== null) {
      color = label(p.color, 'Color', 40);
      if (!colors.includes(color))
        throw new BadRequestException(
          `El color «${color}» no es de esta prenda.`,
        );
    }
    return { imageId: p.imageId, color };
  });
}

export interface GuideInput {
  measures: string[];
  rows: { size: string; values: (number | null)[] }[];
}

/** Validates a size guide: 1–6 measures, 1–30 sizes, values in cm (0–999.9) or empty. */
export function guideInput(input: unknown): GuideInput {
  const v = objectInput(input, ['measures', 'rows']);
  if (
    !Array.isArray(v.measures) ||
    !v.measures.length ||
    v.measures.length > MAX_MEASURES
  )
    throw new BadRequestException(`De 1 a ${MAX_MEASURES} medidas.`);
  const measures = v.measures.map((m) => label(m, 'Medida', 30));
  if (new Set(measures.map((m) => m.toLowerCase())).size !== measures.length)
    throw new BadRequestException('Hay una medida repetida.');
  if (
    !Array.isArray(v.rows) ||
    !v.rows.length ||
    v.rows.length > MAX_GUIDE_ROWS
  )
    throw new BadRequestException(`De 1 a ${MAX_GUIDE_ROWS} tallas.`);
  const sizes = new Set<string>();
  const rows = v.rows.map((raw) => {
    const r = objectInput(raw, ['size', 'values']);
    const size = label(r.size, 'Talla', 20).toUpperCase();
    if (sizes.has(size))
      throw new BadRequestException(`La talla ${size} está repetida.`);
    sizes.add(size);
    if (!Array.isArray(r.values) || r.values.length !== measures.length)
      throw new BadRequestException(
        'Cada talla debe tener un valor por medida.',
      );
    const values = r.values.map((x) => {
      if (x === null || x === '') return null;
      const n = typeof x === 'number' ? x : Number(x);
      if (!Number.isFinite(n) || n < 0 || n > 999.9)
        throw new BadRequestException(
          'Las medidas van en centímetros, de 0 a 999.9.',
        );
      return Math.round(n * 10) / 10;
    });
    return { size, values };
  });
  return { measures, rows };
}

/**
 * V2 clothing catalog: photos of a garment (each can be tied to one of its colours) and the size guide
 * of a category. The first photo is also the product's image_url, so every other screen keeps working.
 */
@Injectable()
export class ClothingCatalogService {
  constructor(
    private readonly db: DatabaseService,
    private readonly operations: BranchOperationsService,
  ) {}

  private async root(c: PoolClient, tenantId: string, productId: string) {
    const r = await c.query<{ root: string; category_id: string }>(
      `select coalesce(presentation_parent_id, id)::text as root, category_id::text
         from public.products where tenant_id=$1::uuid and id=$2::uuid`,
      [tenantId, productId],
    );
    if (!r.rowCount) throw new NotFoundException('Producto no encontrado.');
    return r.rows[0];
  }

  private async colors(c: PoolClient, tenantId: string, root: string) {
    const r = await c.query<{ name: string; hex: string | null }>(
      `select variant_color as name, min(variant_color_hex) as hex from public.products
        where tenant_id=$1::uuid and presentation_parent_id=$2::uuid and active and variant_color is not null
        group by variant_color order by min(presentation_sort_order)`,
      [tenantId, root],
    );
    return r.rows;
  }

  private async photoList(c: PoolClient, tenantId: string, root: string) {
    const r = await c.query<{ image_id: string; variant_color: string | null }>(
      `select image_id::text, variant_color from public.product_photos
        where tenant_id=$1::uuid and product_id=$2::uuid order by sort_order`,
      [tenantId, root],
    );
    return r.rows.map((p) => ({
      imageId: p.image_id,
      url: imageUrl(p.image_id),
      color: p.variant_color,
    }));
  }

  /** Photos of a product; one that only has the old single photo shows it as its first photo. */
  async photosOf(c: PoolClient, tenantId: string, root: string) {
    const photos = await this.photoList(c, tenantId, root);
    if (!photos.length) {
      const old = await c.query<{ image_url: string | null }>(
        'select image_url from public.products where tenant_id=$1::uuid and id=$2::uuid',
        [tenantId, root],
      );
      const m = /\/api\/v1\/catalog\/images\/([0-9a-f-]{36})$/i.exec(
        old.rows[0]?.image_url ?? '',
      );
      if (m) photos.push({ imageId: m[1], url: imageUrl(m[1]), color: null });
    }
    return photos;
  }

  async getPhotos(p: StaffSessionPrincipal, productId: string) {
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p);
      const q = c;
      const { root } = await this.root(q, p.tenantId, productId);
      const photos = await this.photosOf(q, p.tenantId, root);
      return {
        productId: root,
        photos,
        colors: await this.colors(q, p.tenantId, root),
        max: MAX_PHOTOS,
      };
    });
  }

  async savePhotos(
    p: StaffSessionPrincipal,
    productId: string,
    input: unknown,
  ) {
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p, true);
      const { root } = await this.root(c, p.tenantId, productId);
      return this.applyPhotos(c, p, root, input);
    });
  }

  /** Replaces the photos of a product inside the caller's transaction. */
  async applyPhotos(
    c: PoolClient,
    p: StaffSessionPrincipal,
    root: string,
    input: unknown,
  ) {
    const q = c;
    const colors = (await this.colors(q, p.tenantId, root)).map((x) => x.name);
    const photos = photosInput(input, colors);
    if (photos.length) {
      const own = await c.query(
        'select 1 from public.catalog_images where tenant_id=$1::uuid and id = any($2::uuid[])',
        [p.tenantId, photos.map((x) => x.imageId)],
      );
      if (own.rowCount !== photos.length)
        throw new NotFoundException('Imagen no encontrada.');
    }
    const before = await this.photoList(q, p.tenantId, root);
    await c.query(
      'delete from public.product_photos where tenant_id=$1::uuid and product_id=$2::uuid',
      [p.tenantId, root],
    );
    for (const [i, ph] of photos.entries())
      await c.query(
        `insert into public.product_photos (tenant_id, product_id, image_id, sort_order, variant_color)
           values ($1::uuid,$2::uuid,$3::uuid,$4,$5)`,
        [p.tenantId, root, ph.imageId, i, ph.color],
      );
    // The cover is the product's photo everywhere else (cards, cart, Ops).
    const cover = photos[0] ? imageUrl(photos[0].imageId) : null;
    await c.query(
      'update public.products set image_url=$3, updated_at=now() where tenant_id=$1::uuid and (id=$2::uuid or presentation_parent_id=$2::uuid)',
      [p.tenantId, root, cover],
    );
    await this.operations.audit(
      c,
      p,
      'PRODUCT_PHOTOS_SAVED',
      root,
      'Configuración del catálogo',
      { photos: before.map(({ imageId, color }) => ({ imageId, color })) },
      { photos },
    );
    return {
      productId: root,
      photos: await this.photoList(q, p.tenantId, root),
      coverUrl: cover,
    };
  }

  /** The guide of a category plus the sizes its garments use, so the form can offer them. */
  async getGuide(p: StaffSessionPrincipal, categoryId: string) {
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p);
      const cat = await c.query<{ name: string }>(
        'select name from public.product_categories where tenant_id=$1::uuid and id=$2::uuid',
        [p.tenantId, categoryId],
      );
      if (!cat.rowCount)
        throw new NotFoundException('Categoría no encontrada.');
      const g = await c.query<{
        measures: string[];
        rows: GuideInput['rows'];
        updated_at: string;
      }>(
        `select measures, rows, updated_at::text from public.category_size_guides
          where tenant_id=$1::uuid and category_id=$2::uuid`,
        [p.tenantId, categoryId],
      );
      const sizes = await c.query<{ size: string }>(
        `select v.variant_size as size from public.products v
           join public.products root on root.id=v.presentation_parent_id and root.tenant_id=v.tenant_id
          where v.tenant_id=$1::uuid and root.category_id=$2::uuid and v.active and v.variant_size is not null
          group by v.variant_size order by min(v.presentation_sort_order), v.variant_size`,
        [p.tenantId, categoryId],
      );
      return {
        categoryId,
        categoryName: cat.rows[0].name,
        guide: g.rowCount
          ? {
              measures: g.rows[0].measures,
              rows: g.rows[0].rows,
              updatedAt: g.rows[0].updated_at,
            }
          : null,
        sizes: sizes.rows.map((s) => s.size),
      };
    });
  }

  async saveGuide(
    p: StaffSessionPrincipal,
    categoryId: string,
    input: unknown,
  ) {
    const guide = guideInput(input);
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p, true);
      const cat = await c.query(
        'select 1 from public.product_categories where tenant_id=$1::uuid and id=$2::uuid',
        [p.tenantId, categoryId],
      );
      if (!cat.rowCount)
        throw new NotFoundException('Categoría no encontrada.');
      const before = await c.query<{ measures: string[]; rows: unknown }>(
        'select measures, rows from public.category_size_guides where tenant_id=$1::uuid and category_id=$2::uuid',
        [p.tenantId, categoryId],
      );
      await c.query(
        `insert into public.category_size_guides (tenant_id, category_id, measures, rows, updated_by_staff_user_id)
         values ($1::uuid,$2::uuid,$3::text[],$4::jsonb,$5::uuid)
         on conflict (tenant_id, category_id) do update set measures=excluded.measures, rows=excluded.rows,
           updated_by_staff_user_id=excluded.updated_by_staff_user_id, updated_at=now()`,
        [
          p.tenantId,
          categoryId,
          guide.measures,
          JSON.stringify(guide.rows),
          p.userId,
        ],
      );
      await this.operations.audit(
        c,
        p,
        'SIZE_GUIDE_SAVED',
        categoryId,
        'Configuración del catálogo',
        before.rows[0] ?? null,
        guide,
      );
      return { categoryId, guide };
    });
  }

  async deleteGuide(p: StaffSessionPrincipal, categoryId: string) {
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p, true);
      const r = await c.query<{ measures: string[]; rows: unknown }>(
        'delete from public.category_size_guides where tenant_id=$1::uuid and category_id=$2::uuid returning measures, rows',
        [p.tenantId, categoryId],
      );
      if (r.rowCount)
        await this.operations.audit(
          c,
          p,
          'SIZE_GUIDE_SAVED',
          categoryId,
          'Configuración del catálogo',
          r.rows[0],
          null,
        );
      return { categoryId, guide: null };
    });
  }
}
