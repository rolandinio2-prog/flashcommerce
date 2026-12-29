import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import type { StaffSessionPrincipal } from '../staff/staff.types';
import {
  BranchOperationsService,
  changeReason,
  objectInput,
  priceInput,
} from './branch-operations.service';

/*
 * V1 clothing: the sizes and colours of a garment. Each colour and size is a presentation child of the garment
 * (its own price and stock in the branch), so cart, checkout and stock reservations need no change.
 * The editor sends the whole grid; combinations left out are hidden (kept for order history).
 */

const MAX_COLORS = 12;
const MAX_SIZES = 12;
const NAME = /^[\p{L}\p{N} .,'/()+-]+$/u;

export type Garment = {
  id: string;
  name: string;
  sku: string;
  category_id: string;
  description: string | null;
  image_url: string | null;
  parent: string | null;
  price: string;
  currency: string;
};
export type Child = {
  id: string;
  name: string;
  color: string | null;
  hex: string | null;
  size: string;
  active: boolean;
  price: string | null;
  stock: number | null;
  available: boolean | null;
  updated: string | null;
};

export type VariantGrid = {
  colors: { name: string; hex: string | null }[];
  sizes: string[];
  cells: {
    color: string | null;
    size: string;
    stock: number;
    price: string | null;
  }[];
};

function label(value: unknown, what: string, max: number) {
  if (typeof value !== 'string')
    throw new BadRequestException(`${what} inválido.`);
  const v = value.trim().replace(/\s+/g, ' ');
  if (!v || v.length > max || !NAME.test(v))
    throw new BadRequestException(
      `${what} inválido: usa letras y números (hasta ${max}).`,
    );
  return v;
}

export function gridInput(input: unknown) {
  const data = objectInput(input, [
    'revision',
    'colors',
    'sizes',
    'cells',
    'reason',
  ]);
  const reason = changeReason(data.reason);
  if (
    typeof data.revision !== 'string' ||
    !/^[a-f0-9]{64}$/.test(data.revision)
  )
    throw new BadRequestException('Recarga la prenda antes de guardar.');
  if (!Array.isArray(data.colors) || data.colors.length > MAX_COLORS)
    throw new BadRequestException(`Hasta ${MAX_COLORS} colores.`);
  if (
    !Array.isArray(data.sizes) ||
    !data.sizes.length ||
    data.sizes.length > MAX_SIZES
  )
    throw new BadRequestException(`Indica entre 1 y ${MAX_SIZES} tallas.`);
  const colors = data.colors.map((c) => {
    const o = objectInput(c, ['name', 'hex']);
    const hex = o.hex === null || o.hex === undefined ? null : o.hex;
    if (
      hex !== null &&
      (typeof hex !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(hex))
    )
      throw new BadRequestException('Color inválido.');
    return { name: label(o.name, 'Color', 40), hex: hex };
  });
  const sizes = data.sizes.map((s) => label(s, 'Talla', 20));
  const lower = (xs: string[]) =>
    new Set(xs.map((x) => x.toLocaleLowerCase('es'))).size === xs.length;
  if (!lower(colors.map((c) => c.name)))
    throw new BadRequestException('Hay colores repetidos.');
  if (!lower(sizes)) throw new BadRequestException('Hay tallas repetidas.');
  if (!Array.isArray(data.cells))
    throw new BadRequestException('Falta la tabla de stock.');
  const key = (color: string | null, size: string) =>
    `${color ?? ''}\u0000${size}`;
  const cells = new Map<string, VariantGrid['cells'][number]>();
  for (const raw of data.cells) {
    const o = objectInput(raw, ['color', 'size', 'stock', 'price']);
    const color =
      o.color === null ? null : colors.find((c) => c.name === o.color)?.name;
    const size = sizes.find((s) => s === o.size);
    if (color === undefined || !size || (color === null && colors.length > 0))
      throw new BadRequestException(
        'La tabla no coincide con los colores y tallas.',
      );
    if (
      typeof o.stock !== 'number' ||
      !Number.isInteger(o.stock) ||
      o.stock < 0 ||
      o.stock > 99_999
    )
      throw new BadRequestException(
        'El stock es un número entero entre 0 y 99999.',
      );
    const price =
      o.price === null || o.price === undefined ? null : priceInput(o.price);
    if (cells.has(key(color, size)))
      throw new BadRequestException('Hay combinaciones repetidas.');
    cells.set(key(color, size), { color, size, stock: o.stock, price });
  }
  const expected = (colors.length ? colors.map((c) => c.name) : [null]).flatMap(
    (c) => sizes.map((s) => key(c, s)),
  );
  if (expected.length !== cells.size || expected.some((k) => !cells.has(k)))
    throw new BadRequestException(
      'Completa el stock de todas las combinaciones (0 si está agotada).',
    );
  return {
    revision: data.revision,
    reason,
    grid: { colors, sizes, cells: [...cells.values()] },
  };
}

@Injectable()
export class ProductVariantsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly operations: BranchOperationsService,
  ) {}

  private async garment(
    c: PoolClient,
    p: StaffSessionPrincipal,
    id: string,
    lock: boolean,
  ) {
    const r = await c.query<Garment>(
      `select p.id::text,p.name,p.sku,p.category_id::text,p.description,p.image_url,p.presentation_parent_id::text as parent,
              bp.price::text,bp.currency
         from public.products p
         join public.branch_products bp on bp.tenant_id=p.tenant_id and bp.product_id=p.id and bp.branch_id=$2::uuid
        where p.tenant_id=$1::uuid and p.id=$3::uuid and p.active ${lock ? 'for update of p' : ''}`,
      [p.tenantId, p.branchId, id],
    );
    const g = r.rows[0];
    if (!g || g.parent)
      throw new NotFoundException('Prenda no disponible en esta sucursal.');
    return g;
  }

  async children(
    c: PoolClient,
    p: StaffSessionPrincipal,
    id: string,
    lock = false,
  ) {
    // Before writing, hold the stock of every size: a sale at the same moment waits instead of being overwritten.
    if (lock)
      await c.query(
        `select bp.product_id from public.branch_products bp
           join public.products p on p.tenant_id=bp.tenant_id and p.id=bp.product_id
          where bp.tenant_id=$1::uuid and bp.branch_id=$2::uuid and p.presentation_parent_id=$3::uuid
          order by bp.product_id for update of bp`,
        [p.tenantId, p.branchId, id],
      );
    const r = await c.query<Child>(
      `select p.id::text,p.name,p.variant_color as color,p.variant_color_hex as hex,p.variant_size as size,p.active,
              bp.price::text,bp.available_quantity as stock,bp.is_available as available,bp.updated_at::text as updated
         from public.products p
         left join public.branch_products bp on bp.tenant_id=p.tenant_id and bp.product_id=p.id and bp.branch_id=$2::uuid
                and bp.removed_at is null
        where p.tenant_id=$1::uuid and p.presentation_parent_id=$3::uuid
        order by p.presentation_sort_order, p.id`,
      [p.tenantId, p.branchId, id],
    );
    return r.rows;
  }

  revision(g: Pick<Garment, 'price'>, children: Child[]) {
    return createHash('sha256')
      .update(
        JSON.stringify([
          g.price,
          children.map((x) => [
            x.id,
            x.active,
            x.price,
            x.stock,
            x.available,
            x.updated,
          ]),
        ]),
      )
      .digest('hex');
  }

  /** Colours, sizes and stock of the table, keeping the units of a garment that is switched off. */
  gridOf(g: Pick<Garment, 'price'>, children: Child[]) {
    const live = children.filter(
      (x) => x.active && x.size && x.available !== null,
    );
    const colors: { name: string; hex: string | null }[] = [];
    const sizes: string[] = [];
    for (const x of live) {
      if (x.color && !colors.some((k) => k.name === x.color))
        colors.push({ name: x.color, hex: x.hex });
      if (!sizes.includes(x.size)) sizes.push(x.size);
    }
    return {
      colors,
      sizes,
      cells: live.map((x) => ({
        color: x.color,
        size: x.size,
        stock: x.stock ?? 0,
        price:
          x.price !== null && Number(x.price) !== Number(g.price)
            ? Number(x.price).toFixed(2)
            : null,
      })),
    };
  }

  /** The garment's grid: colours and sizes in order, and the stock and own price of each combination. */
  async get(p: StaffSessionPrincipal, id: string) {
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p);
      const g = await this.garment(c, p, id, false);
      const all = await this.children(c, p, id);
      const plain = all.filter((x) => x.active && !x.size);
      return {
        id: g.id,
        name: g.name,
        price: g.price,
        currency: g.currency,
        revision: this.revision(g, all),
        // A garment that already uses plain presentations (food sizes) cannot also have sizes and colours.
        hasPresentations: plain.length > 0,
        ...this.gridOf(g, all),
      };
    });
  }

  /** Saves the whole grid: creates missing combinations, updates the others, hides the ones left out. */
  async save(p: StaffSessionPrincipal, id: string, input: unknown) {
    const { revision, reason, grid } = gridInput(input);
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p, true);
      const g = await this.garment(c, p, id, true);
      const all = await this.children(c, p, id, true);
      if (this.revision(g, all) !== revision)
        throw new ConflictException(
          'La prenda cambió. Recarga antes de guardar.',
        );
      return this.apply(c, p, g, all, grid, reason, true);
    });
  }

  /** Writes the grid inside the caller's transaction, once its revision was checked. */
  async apply(
    c: PoolClient,
    p: StaffSessionPrincipal,
    g: Garment,
    all: Child[],
    grid: VariantGrid,
    reason: string,
    available: boolean,
  ) {
    if (all.some((x) => x.active && !x.size))
      throw new ConflictException(
        'Esta prenda usa tamaños con precio; no puede tener tallas y colores.',
      );
    const hex = new Map(grid.colors.map((k) => [k.name, k.hex]));
    const order = (cell: VariantGrid['cells'][number]) =>
      (grid.colors.findIndex((k) => k.name === cell.color) + 1) * 100 +
      grid.sizes.indexOf(cell.size) +
      1;
    const same = (x: Child, cell: VariantGrid['cells'][number]) =>
      x.size?.toLocaleLowerCase('es') === cell.size.toLocaleLowerCase('es') &&
      (x.color ?? '').toLocaleLowerCase('es') ===
        (cell.color ?? '').toLocaleLowerCase('es');
    const kept = new Set<string>();
    for (const cell of grid.cells) {
      const tag = cell.color
        ? `${cell.color}, talla ${cell.size}`
        : `Talla ${cell.size}`;
      const name = `${g.name} (${tag})`.slice(0, 160);
      const price = cell.price ?? g.price;
      const existing = all.find((x) => x.size && same(x, cell));
      let childId = existing?.id;
      if (childId) {
        await c.query(
          `update public.products set active=true,name=$3,presentation_label=$4,presentation_sort_order=$5,
                    variant_color=$6,variant_color_hex=$7,variant_size=$8,image_url=$9,updated_at=clock_timestamp()
              where tenant_id=$1::uuid and id=$2::uuid`,
          [
            p.tenantId,
            childId,
            name,
            tag,
            order(cell),
            cell.color,
            cell.color ? (hex.get(cell.color) ?? null) : null,
            cell.size,
            g.image_url,
          ],
        );
      } else {
        childId = randomUUID();
        await c.query(
          `insert into public.products(id,tenant_id,category_id,sku,name,description,active,presentation_parent_id,
                    presentation_label,presentation_sort_order,variant_color,variant_color_hex,variant_size,image_url)
             values($1::uuid,$2::uuid,$3::uuid,$4,$5,$6,true,$7::uuid,$8,$9,$10,$11,$12,$13)`,
          [
            childId,
            p.tenantId,
            g.category_id,
            `${g.sku}-V${childId.slice(0, 8).toUpperCase()}`,
            name,
            g.description,
            g.id,
            tag,
            order(cell),
            cell.color,
            cell.color ? (hex.get(cell.color) ?? null) : null,
            cell.size,
            g.image_url,
          ],
        );
      }
      await c.query(
        `insert into public.branch_products(tenant_id,branch_id,product_id,price,currency,is_available,available_quantity)
           values($1::uuid,$2::uuid,$3::uuid,$4::numeric,$5,$7,$6)
           on conflict (tenant_id,branch_id,product_id) do update
             set price=excluded.price,is_available=excluded.is_available,available_quantity=excluded.available_quantity,removed_at=null,updated_at=clock_timestamp()`,
        [
          p.tenantId,
          p.branchId,
          childId,
          price,
          g.currency,
          cell.stock,
          available,
        ],
      );
      const before = existing?.stock ?? null;
      if (before !== cell.stock)
        await c.query(
          `insert into public.stock_movements(tenant_id,branch_id,product_id,kind,delta,balance,actor_id)
             values($1::uuid,$2::uuid,$3::uuid,'VARIANTS',$4,$5,$6::uuid)`,
          [
            p.tenantId,
            p.branchId,
            childId,
            cell.stock - (before ?? 0),
            cell.stock,
            p.userId,
          ],
        );
      kept.add(childId);
    }
    // Combinations left out disappear from this branch; the rows stay for order history. One that this branch
    // never had (`available` null) belongs to another branch and is not touched.
    for (const x of all.filter(
      (y) => y.size && y.active && y.available !== null && !kept.has(y.id),
    )) {
      await c.query(
        `update public.branch_products set is_available=false,available_quantity=0,removed_at=clock_timestamp(),updated_at=clock_timestamp()
            where tenant_id=$1::uuid and branch_id=$2::uuid and product_id=$3::uuid`,
        [p.tenantId, p.branchId, x.id],
      );
      // The garment row is locked, so two branches cannot both think the other one still has it.
      await c.query(
        `update public.products set active=false,updated_at=clock_timestamp()
          where tenant_id=$1::uuid and id=$2::uuid
            and not exists (select 1 from public.branch_products bp
                             where bp.tenant_id=$1::uuid and bp.product_id=$2::uuid and bp.removed_at is null)`,
        [p.tenantId, x.id],
      );
    }
    await this.operations.audit(
      c,
      p,
      'PRODUCT_VARIANTS_SAVED',
      g.id,
      reason,
      { combinations: all.filter((x) => x.size && x.available).length },
      {
        colors: grid.colors.map((k) => k.name),
        sizes: grid.sizes,
        stock: grid.cells.reduce((s, x) => s + x.stock, 0),
      },
    );
    return { saved: true, combinations: grid.cells.length };
  }
}
