import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';

import { DatabaseService } from '../database/database.service';
import type { StaffSessionPrincipal } from '../staff/staff.types';
import {
  BranchOperationsService,
  objectInput,
} from './branch-operations.service';
import { LAYOUT_ERROR, STORE_LAYOUTS, assertModelFits } from './store-models';

export const MAX_IMAGE_BYTES = 512_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const imageUrl = (id: string) => `/api/v1/catalog/images/${id}`;

/** The real type of an uploaded image from its first bytes (the declared type is not trusted). */
export function sniffImage(
  bytes: Buffer,
): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  )
    return 'image/jpeg';
  if (
    bytes.length >= 8 &&
    bytes
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'image/png';
  if (
    bytes.length >= 12 &&
    bytes.toString('latin1', 0, 4) === 'RIFF' &&
    bytes.toString('latin1', 8, 12) === 'WEBP'
  )
    return 'image/webp';
  return null;
}

/** URL-safe slug from a category name; accents removed, unique per business. */
export function slugify(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'categoria'
  );
}

function categoryName(value: unknown) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.trim().length > 60 ||
    // eslint-disable-next-line no-control-regex -- intentionally rejects control characters in user input
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw new BadRequestException(
      'El nombre de la categoría debe tener de 1 a 60 caracteres.',
    );
  return value.trim();
}

/**
 * R4c: lets a business ADMIN set up its own catalog: categories, product photos and the logo.
 * Same authorization as the rest of branch configuration (an ADMIN session of the branch).
 */
@Injectable()
export class CatalogSetupService {
  constructor(
    private readonly db: DatabaseService,
    private readonly operations: BranchOperationsService,
  ) {}

  async listCategories(p: StaffSessionPrincipal) {
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p);
      const r = await c.query<{
        id: string;
        name: string;
        slug: string;
        sort_order: number;
        active: boolean;
        requires_rice: boolean;
        offers_rice: boolean;
        products: number;
      }>(
        `select c.id::text, c.name, c.slug, c.sort_order, c.active, c.requires_rice,
                exists(select 1 from public.tenants t where t.id=c.tenant_id and t.business_category='COMIDA') as offers_rice,
                (select count(*)::int from public.products p where p.tenant_id=c.tenant_id and p.category_id=c.id and p.active and p.presentation_parent_id is null) as products
           from public.product_categories c where c.tenant_id=$1::uuid order by c.sort_order, c.name`,
        [p.tenantId],
      );
      return {
        categories: r.rows.map((x) => ({
          id: x.id,
          name: x.name,
          slug: x.slug,
          sortOrder: x.sort_order,
          active: x.active,
          productCount: x.products,
          requiresRice: x.requires_rice,
          // The server decides who may turn it on; whoever has it on can always turn it off.
          canRequireRice: x.offers_rice || x.requires_rice,
        })),
      };
    });
  }

  async createCategory(p: StaffSessionPrincipal, input: unknown) {
    const name = categoryName(objectInput(input, ['name']).name);
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p, true);
      const same = await c.query(
        'select 1 from public.product_categories where tenant_id=$1::uuid and lower(name)=lower($2)',
        [p.tenantId, name],
      );
      if (same.rowCount)
        throw new ConflictException('Ya existe una categoría con ese nombre.');
      const base = slugify(name);
      const taken = await c.query<{ slug: string }>(
        "select slug from public.product_categories where tenant_id=$1::uuid and (slug=$2 or slug like $2 || '-%')",
        [p.tenantId, base],
      );
      const used = new Set(taken.rows.map((r) => r.slug));
      let slug = base;
      for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
      const r = await c.query<{ id: string }>(
        `insert into public.product_categories (tenant_id, name, slug, sort_order)
         values ($1::uuid, $2, $3, (select coalesce(max(sort_order), -1) + 1 from public.product_categories where tenant_id=$1::uuid))
         returning id::text`,
        [p.tenantId, name, slug],
      );
      await this.operations.audit(
        c,
        p,
        'CATEGORY_CREATED',
        r.rows[0].id,
        'Configuración del catálogo',
        {},
        { name, slug },
      );
      return { id: r.rows[0].id, name, slug };
    });
  }

  /** Rename, (de)activate or move a category one place up/down. */
  async updateCategory(p: StaffSessionPrincipal, id: string, input: unknown) {
    const v = objectInput(input, ['name', 'active', 'move', 'requiresRice']);
    if (v.active !== undefined && typeof v.active !== 'boolean')
      throw new BadRequestException('active no es válido.');
    if (v.requiresRice !== undefined && typeof v.requiresRice !== 'boolean')
      throw new BadRequestException('requiresRice no es válido.');
    if (v.move !== undefined && v.move !== 'up' && v.move !== 'down')
      throw new BadRequestException('move no es válido.');
    const name = v.name === undefined ? undefined : categoryName(v.name);
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p, true);
      const all = await c.query<{
        id: string;
        name: string;
        active: boolean;
        requires_rice: boolean;
        sort_order: number;
      }>(
        'select id::text, name, active, requires_rice, sort_order from public.product_categories where tenant_id=$1::uuid order by sort_order, name for update',
        [p.tenantId],
      );
      const i = all.rows.findIndex((r) => r.id === id);
      if (i < 0) throw new NotFoundException('Categoría no encontrada.');
      const before = all.rows[i];
      if (
        name &&
        all.rows.some(
          (r) => r.id !== id && r.name.toLowerCase() === name.toLowerCase(),
        )
      )
        throw new ConflictException('Ya existe una categoría con ese nombre.');
      if (v.requiresRice === true && !before.requires_rice)
        await this.assertCanRequireRice(c, p.tenantId, id);
      if (
        name !== undefined ||
        v.active !== undefined ||
        v.requiresRice !== undefined
      )
        await c.query(
          'update public.product_categories set name=coalesce($3,name), active=coalesce($4,active), requires_rice=coalesce($5,requires_rice), updated_at=now() where tenant_id=$1::uuid and id=$2::uuid',
          [
            p.tenantId,
            id,
            name ?? null,
            v.active ?? null,
            v.requiresRice ?? null,
          ],
        );
      if (v.move) {
        const order = all.rows.map((r) => r.id);
        const j = v.move === 'up' ? i - 1 : i + 1;
        if (j >= 0 && j < order.length) {
          [order[i], order[j]] = [order[j], order[i]];
          for (const [k, cid] of order.entries())
            await c.query(
              'update public.product_categories set sort_order=$3 where tenant_id=$1::uuid and id=$2::uuid',
              [p.tenantId, cid, k],
            );
        }
      }
      await this.operations.audit(
        c,
        p,
        'CATEGORY_UPDATED',
        id,
        'Configuración del catálogo',
        {
          name: before.name,
          active: before.active,
          requiresRice: before.requires_rice,
        },
        {
          name: name ?? before.name,
          active: v.active ?? before.active,
          requiresRice: v.requiresRice ?? before.requires_rice,
          move: v.move ?? null,
        },
      );
      return { updated: true };
    });
  }

  /** Only food businesses, and the rice is chosen after the size: every product needs one. */
  private async assertCanRequireRice(
    c: { query: DatabaseService['query'] },
    tenantId: string,
    categoryId: string,
  ) {
    const r = await c.query<{ food: boolean; without_size: string | null }>(
      `select t.business_category='COMIDA' as food,
              (select r.name from public.products r
                where r.tenant_id=t.id and r.category_id=$2::uuid and r.active and r.presentation_parent_id is null
                  and not exists (select 1 from public.products k
                                   where k.tenant_id=r.tenant_id and k.presentation_parent_id=r.id and k.active)
                order by r.name limit 1) as without_size
         from public.tenants t where t.id=$1::uuid`,
      [tenantId, categoryId],
    );
    if (!r.rows[0]?.food)
      throw new ConflictException(
        'Elegir el arroz es solo para negocios de comida.',
      );
    if (r.rows[0].without_size)
      throw new ConflictException(
        `Para pedir el arroz, cada producto necesita al menos un tamaño con su precio. Falta en ${r.rows[0].without_size}.`,
      );
  }

  /** Stores an image already resized by the browser. Returns its public URL. */
  async uploadImage(
    p: StaffSessionPrincipal,
    bytes: unknown,
    declaredType: string | undefined,
  ) {
    if (!Buffer.isBuffer(bytes) || !bytes.length)
      throw new BadRequestException('Envía la imagen como archivo.');
    if (bytes.length > MAX_IMAGE_BYTES)
      throw new PayloadTooLargeException('La imagen supera 500 KB.');
    const type = sniffImage(bytes);
    if (!type || (declaredType && declaredType.split(';')[0].trim() !== type))
      throw new BadRequestException(
        'Solo se aceptan imágenes JPG, PNG o WEBP.',
      );
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p, true);
      const r = await c.query<{ id: string }>(
        `insert into public.catalog_images (tenant_id, content_type, byte_size, sha256, bytes, created_by_staff_user_id)
         values ($1::uuid,$2,$3,$4,$5,$6::uuid) returning id::text`,
        [
          p.tenantId,
          type,
          bytes.length,
          createHash('sha256').update(bytes).digest('hex'),
          bytes,
          p.userId,
        ],
      );
      return {
        id: r.rows[0].id,
        url: imageUrl(r.rows[0].id),
        contentType: type,
        byteSize: bytes.length,
      };
    });
  }

  private async ownImage(
    c: {
      query: (
        text: string,
        values?: unknown[],
      ) => Promise<{ rowCount: number | null }>;
    },
    tenantId: string,
    imageId: unknown,
  ) {
    if (imageId === null) return null;
    if (typeof imageId !== 'string' || !UUID.test(imageId))
      throw new BadRequestException('imageId no es válido.');
    const r = await c.query(
      'select 1 from public.catalog_images where tenant_id=$1::uuid and id=$2::uuid',
      [tenantId, imageId],
    );
    if (!r.rowCount) throw new NotFoundException('Imagen no encontrada.');
    return imageId;
  }

  /** Photo of a product and of all its presentations (they are shown as one card). */
  async setProductImage(
    p: StaffSessionPrincipal,
    productId: string,
    input: unknown,
  ) {
    const v = objectInput(input, ['imageId']);
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p, true);
      const imageId = await this.ownImage(c, p.tenantId, v.imageId ?? null);
      const prod = await c.query<{ root: string; image_url: string | null }>(
        'select coalesce(presentation_parent_id, id)::text as root, image_url from public.products where tenant_id=$1::uuid and id=$2::uuid',
        [p.tenantId, productId],
      );
      if (!prod.rowCount)
        throw new NotFoundException('Producto no encontrado.');
      const url = imageId ? imageUrl(imageId) : null;
      await c.query(
        'update public.products set image_url=$3, updated_at=now() where tenant_id=$1::uuid and (id=$2::uuid or presentation_parent_id=$2::uuid)',
        [p.tenantId, prod.rows[0].root, url],
      );
      // V2: with a gallery, the single photo is its cover; removing the photo removes the gallery.
      if (imageId)
        await c.query(
          'update public.product_photos set image_id=$3::uuid where tenant_id=$1::uuid and product_id=$2::uuid and sort_order=0',
          [p.tenantId, prod.rows[0].root, imageId],
        );
      else
        await c.query(
          'delete from public.product_photos where tenant_id=$1::uuid and product_id=$2::uuid',
          [p.tenantId, prod.rows[0].root],
        );
      await this.operations.audit(
        c,
        p,
        'PRODUCT_IMAGE_SET',
        prod.rows[0].root,
        'Configuración del catálogo',
        { imageUrl: prod.rows[0].image_url },
        { imageUrl: url },
      );
      return { imageUrl: url };
    });
  }

  async getBranding(p: StaffSessionPrincipal) {
    const r = await this.db.query<{
      logo_image_id: string | null;
      store_layout: string;
    }>(
      'select logo_image_id::text, store_layout from public.tenant_branding where tenant_id=$1::uuid',
      [p.tenantId],
    );
    const id = r.rows[0]?.logo_image_id;
    return {
      logoUrl: id ? imageUrl(id) : null,
      storeLayout: r.rows[0]?.store_layout ?? 'VITRINA',
    };
  }

  /** W1: the business chooses how its store looks on a computer. */
  async setStoreLayout(p: StaffSessionPrincipal, input: unknown) {
    const v = objectInput(input, ['storeLayout']);
    const layout = v.storeLayout;
    if (typeof layout !== 'string' || !STORE_LAYOUTS.includes(layout)) {
      throw new BadRequestException(LAYOUT_ERROR);
    }
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p, true);
      const tenant = await c.query<{ business_category: string }>(
        'select business_category from public.tenants where id=$1::uuid',
        [p.tenantId],
      );
      assertModelFits(layout, tenant.rows[0]?.business_category ?? null);
      const before = await c.query<{ store_layout: string }>(
        'select store_layout from public.tenant_branding where tenant_id=$1::uuid for update',
        [p.tenantId],
      );
      await c.query(
        `insert into public.tenant_branding (tenant_id, store_layout) values ($1::uuid,$2)
         on conflict (tenant_id) do update set store_layout=excluded.store_layout, updated_at=now()`,
        [p.tenantId, layout],
      );
      await this.operations.audit(
        c,
        p,
        'STORE_LAYOUT_SET',
        null,
        'Configuración del catálogo',
        { storeLayout: before.rows[0]?.store_layout ?? 'VITRINA' },
        { storeLayout: layout },
      );
      return { storeLayout: layout };
    });
  }

  async setLogo(p: StaffSessionPrincipal, input: unknown) {
    const v = objectInput(input, ['imageId']);
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p, true);
      const imageId = await this.ownImage(c, p.tenantId, v.imageId ?? null);
      await c.query(
        `insert into public.tenant_branding (tenant_id, logo_image_id) values ($1::uuid,$2::uuid)
         on conflict (tenant_id) do update set logo_image_id=excluded.logo_image_id, updated_at=now()`,
        [p.tenantId, imageId],
      );
      await this.operations.audit(
        c,
        p,
        'LOGO_SET',
        null,
        'Configuración del catálogo',
        {},
        { imageId },
      );
      return { logoUrl: imageId ? imageUrl(imageId) : null };
    });
  }

  /** Public, immutable: the id changes whenever the image changes. */
  async readImage(id: string) {
    if (!UUID.test(id)) throw new NotFoundException();
    const r = await this.db.query<{
      content_type: string;
      bytes: Buffer;
      sha256: string;
    }>(
      'select content_type, bytes, sha256 from public.catalog_images where id=$1::uuid',
      [id],
    );
    if (!r.rowCount) throw new NotFoundException();
    return r.rows[0];
  }
}
