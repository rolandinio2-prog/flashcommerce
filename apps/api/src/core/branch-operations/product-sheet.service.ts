import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { isPromotionCategory } from '../../commerce/cart/sauce-pricing';
import { DatabaseService } from '../database/database.service';
import type { StaffSessionPrincipal } from '../staff/staff.types';
import {
  BranchOperationsService,
  changeReason,
  objectInput,
  priceInput,
} from './branch-operations.service';
import { ClothingCatalogService, MAX_PHOTOS } from './clothing-catalog.service';
import { text } from './product-lifecycle.service';
import {
  gridInput,
  ProductVariantsService,
  type Child,
} from './product-variants.service';

/*
 * T8 «Administración, producto abierto»: everything of one product on a single page, saved in one transaction.
 * Every field but the revision and the reason is optional: what is not sent does not change.
 */

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Root = {
  id: string;
  name: string;
  sku: string;
  description: string | null;
  category_id: string;
  category_slug: string;
  image_url: string | null;
  parent: string | null;
  price: string;
  currency: string;
  available: boolean;
  stock: number | null;
};
type Presentation = { id: string; price: string; available: boolean };

function flag(value: unknown) {
  if (typeof value !== 'boolean')
    throw new BadRequestException('Indica si el producto está disponible.');
  return value;
}

export function sheetInput(input: unknown) {
  const v = objectInput(input, [
    'revision',
    'reason',
    'name',
    'description',
    'categoryId',
    'price',
    'available',
    'photos',
    'variants',
    'presentations',
  ]);
  const reason = changeReason(v.reason);
  if (typeof v.revision !== 'string' || !/^[a-f0-9]{64}$/.test(v.revision))
    throw new BadRequestException('Recarga el producto antes de guardar.');
  if (
    v.categoryId !== undefined &&
    (typeof v.categoryId !== 'string' || !UUID.test(v.categoryId))
  )
    throw new BadRequestException('Categoría no disponible.');
  if (v.variants !== undefined && v.presentations !== undefined)
    throw new BadRequestException(
      'Un producto con tamaños no puede tener tallas y colores.',
    );
  let presentations: Presentation[] | undefined;
  if (v.presentations !== undefined) {
    if (!Array.isArray(v.presentations) || v.presentations.length > 12)
      throw new BadRequestException('Revisa los tamaños del producto.');
    presentations = v.presentations.map((raw) => {
      const o = objectInput(raw, ['id', 'price', 'available']);
      if (typeof o.id !== 'string' || !UUID.test(o.id))
        throw new BadRequestException('Revisa los tamaños del producto.');
      return {
        id: o.id,
        price: priceInput(o.price),
        available: flag(o.available),
      };
    });
    if (new Set(presentations.map((x) => x.id)).size !== presentations.length)
      throw new BadRequestException('Hay tamaños repetidos.');
  }
  return {
    revision: v.revision,
    reason,
    name: v.name === undefined ? undefined : text(v.name, 85),
    description:
      v.description === undefined
        ? undefined
        : text(v.description, 1000, false) || null,
    categoryId: v.categoryId,
    price: v.price === undefined ? undefined : priceInput(v.price),
    available: v.available === undefined ? undefined : flag(v.available),
    photos: v.photos,
    variants:
      v.variants === undefined
        ? undefined
        : gridInput({
            ...objectInput(v.variants, [
              'revision',
              'colors',
              'sizes',
              'cells',
            ]),
            reason,
          }),
    presentations,
  };
}

/** The name of a size or colour starts with the product's name: a new name replaces only that part. */
export function renamed(child: string, before: string, after: string) {
  return child.startsWith(before)
    ? (after + child.slice(before.length)).slice(0, 160)
    : child;
}

@Injectable()
export class ProductSheetService {
  constructor(
    private readonly db: DatabaseService,
    private readonly operations: BranchOperationsService,
    private readonly variants: ProductVariantsService,
    private readonly clothing: ClothingCatalogService,
  ) {}

  private async root(
    c: PoolClient,
    p: StaffSessionPrincipal,
    id: string,
    lock: boolean,
  ) {
    const r = await c.query<Root>(
      `select p.id::text,p.name,p.sku,p.description,p.category_id::text,k.slug as category_slug,p.image_url,
              p.presentation_parent_id::text as parent,bp.price::text,bp.currency,bp.is_available as available,bp.available_quantity as stock
         from public.products p
         join public.product_categories k on k.tenant_id=p.tenant_id and k.id=p.category_id
         join public.branch_products bp on bp.tenant_id=p.tenant_id and bp.product_id=p.id and bp.branch_id=$2::uuid
        where p.tenant_id=$1::uuid and p.id=$3::uuid and p.active ${lock ? 'for update of p,bp' : ''}`,
      [p.tenantId, p.branchId, id],
    );
    const row = r.rows[0];
    if (!row || row.parent)
      throw new NotFoundException('Producto no disponible en esta sucursal.');
    return row;
  }

  private async read(
    c: PoolClient,
    p: StaffSessionPrincipal,
    id: string,
    lock: boolean,
  ) {
    const root = await this.root(c, p, id, lock);
    const children = await this.variants.children(c, p, id, lock);
    const live = children.filter((x) => x.active && x.available !== null);
    const photos = await this.clothing.photosOf(c, p.tenantId, id);
    const available = live.length
      ? live.some((x) => x.available)
      : root.available;
    // Stock is left out on purpose: a sale while the page is open must not block a new name or photo.
    // The size table has its own revision, which does include it.
    const revision = createHash('sha256')
      .update(
        JSON.stringify([
          root.id,
          root.name,
          root.description,
          root.category_id,
          root.price,
          available,
          photos.map((x) => [x.imageId, x.color]),
          live.filter((x) => !x.size).map((x) => [x.id, x.price, x.available]),
        ]),
      )
      .digest('hex');
    return { root, children, live, photos, available, revision };
  }

  async get(p: StaffSessionPrincipal, id: string) {
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p);
      const { root, children, live, photos, available, revision } =
        await this.read(c, p, id, false);
      const grid = this.variants.gridOf(root, children);
      const labels = await c.query<{ id: string; label: string | null }>(
        'select id::text,presentation_label as label from public.products where tenant_id=$1::uuid and presentation_parent_id=$2::uuid and active',
        [p.tenantId, id],
      );
      const label = new Map(labels.rows.map((x) => [x.id, x.label]));
      return {
        id: root.id,
        revision,
        name: root.name,
        description: root.description ?? '',
        categoryId: root.category_id,
        price: root.price,
        currency: root.currency,
        priceLocked: isPromotionCategory(p, root.category_slug),
        available,
        stock: root.stock,
        photos,
        maxPhotos: MAX_PHOTOS,
        variants: { revision: this.variants.revision(root, children), ...grid },
        presentations: live
          .filter((x) => !x.size)
          .map((x) => ({
            id: x.id,
            label: label.get(x.id) ?? '',
            price: x.price ?? root.price,
            available: x.available === true,
          })),
      };
    });
  }

  async save(p: StaffSessionPrincipal, id: string, input: unknown) {
    const v = sheetInput(input);
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p, true);
      const now = await this.read(c, p, id, true);
      const { root, children, live } = now;
      if (now.revision !== v.revision)
        throw new ConflictException(
          'El producto cambió en otra sesión. Recarga la página antes de guardar.',
        );
      if (
        v.variants &&
        this.variants.revision(root, children) !== v.variants.revision
      )
        throw new ConflictException(
          'El stock cambió mientras editabas, por ejemplo por una venta. Recarga la página y vuelve a poner tus cambios.',
        );
      const plain = live.filter((x) => !x.size);
      const name = v.name ?? root.name;
      const description =
        v.description === undefined ? root.description : v.description;
      const categoryId = v.categoryId ?? root.category_id;
      const price = v.price ?? root.price;
      let available = v.available ?? now.available;

      if (
        isPromotionCategory(p, root.category_slug) &&
        Number(price) !== Number(root.price)
      )
        throw new ConflictException(
          'El precio adicional de salsas pertenece a la regla de dos incluidas y Bs 7 por adicional.',
        );
      if (categoryId !== root.category_id)
        await this.checkCategory(c, p, root, categoryId, plain.length > 0);

      if (
        name !== root.name ||
        description !== root.description ||
        categoryId !== root.category_id
      ) {
        await c.query(
          'update public.products set name=$3,description=$4,category_id=$5::uuid,updated_at=clock_timestamp() where tenant_id=$1::uuid and id=$2::uuid',
          [p.tenantId, id, name, description, categoryId],
        );
        // Every size, hidden ones included: they come back when the size is added again.
        for (const x of children)
          await c.query(
            'update public.products set name=$3,description=$4,category_id=$5::uuid,updated_at=clock_timestamp() where tenant_id=$1::uuid and id=$2::uuid',
            [
              p.tenantId,
              x.id,
              renamed(x.name, root.name, name),
              description,
              categoryId,
            ],
          );
      }

      if (v.presentations) {
        const sent = new Map(v.presentations.map((x) => [x.id, x]));
        if (
          sent.size !== plain.length ||
          plain.some((x) => !sent.has(x.id)) ||
          !plain.length
        )
          throw new ConflictException(
            'Los tamaños de este producto cambiaron. Recarga la página antes de guardar.',
          );
        for (const x of v.presentations)
          await this.setBranchProduct(c, p, x.id, x.price, x.available);
        available = v.presentations.some((x) => x.available);
      } else if (!v.variants)
        for (const x of live)
          await this.setBranchProduct(
            c,
            p,
            x.id,
            // A size without its own price follows the price of the garment.
            this.follows(x, root) ? price : (x.price ?? price),
            v.available ?? x.available === true,
          );
      await this.setBranchProduct(c, p, id, price, available);

      if (v.variants)
        await this.variants.apply(
          c,
          p,
          {
            ...root,
            name,
            description,
            category_id: categoryId,
            price,
          },
          await this.variants.children(c, p, id),
          v.variants.grid,
          v.reason,
          available,
        );
      if (v.photos !== undefined)
        await this.clothing.applyPhotos(c, p, id, { photos: v.photos });

      await this.operations.audit(
        c,
        p,
        'PRODUCT_UPDATED',
        id,
        v.reason,
        {
          name: root.name,
          description: root.description,
          categoryId: root.category_id,
          price: root.price,
          available: now.available,
          presentations: plain.map((x) => ({
            id: x.id,
            price: x.price,
            available: x.available,
          })),
        },
        {
          name,
          description,
          categoryId,
          price,
          available,
          ...(v.presentations ? { presentations: v.presentations } : {}),
        },
      );
      return { saved: true };
    });
  }

  private follows(x: Child, root: Root) {
    return (
      !!x.size && (x.price === null || Number(x.price) === Number(root.price))
    );
  }

  private setBranchProduct(
    c: PoolClient,
    p: StaffSessionPrincipal,
    productId: string,
    price: string,
    available: boolean,
  ) {
    return c.query(
      `update public.branch_products set price=$4::numeric,is_available=$5,updated_at=clock_timestamp()
        where tenant_id=$1::uuid and branch_id=$2::uuid and product_id=$3::uuid
          and (price is distinct from $4::numeric or is_available is distinct from $5)`,
      [p.tenantId, p.branchId, productId, price, available],
    );
  }

  private async checkCategory(
    c: PoolClient,
    p: StaffSessionPrincipal,
    root: Root,
    categoryId: string,
    hasPresentations: boolean,
  ) {
    const r = await c.query<{ slug: string; requires_rice: boolean }>(
      'select slug,requires_rice from public.product_categories where tenant_id=$1::uuid and id=$2::uuid and active for share',
      [p.tenantId, categoryId],
    );
    const next = r.rows[0];
    if (!next) throw new BadRequestException('Categoría no disponible.');
    if (
      isPromotionCategory(p, root.category_slug) ||
      isPromotionCategory(p, next.slug)
    )
      throw new ConflictException(
        'Las salsas tienen su propia regla de precio: no se pueden cambiar de categoría.',
      );
    if (next.requires_rice && !hasPresentations)
      throw new ConflictException(
        'En esa categoría cada producto necesita al menos un tamaño con su precio. Créalo como producto nuevo.',
      );
  }
}
