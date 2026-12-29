import type { PoolClient } from 'pg';
import type { DatabaseService } from '../database/database.service';
import type { StaffSessionPrincipal } from '../staff/staff.types';
import type { BranchOperationsService } from './branch-operations.service';
import type { ClothingCatalogService } from './clothing-catalog.service';
import {
  ProductSheetService,
  renamed,
  sheetInput,
} from './product-sheet.service';
import { ProductVariantsService, type Child } from './product-variants.service';

const ID = '11111111-1111-4111-8111-111111111111';
const SIZE = '22222222-2222-4222-8222-222222222222';
const CATEGORY = '33333333-3333-4333-8333-333333333333';
const OTHER = '44444444-4444-4444-8444-444444444444';
const base = { revision: 'a'.repeat(64), reason: 'Corrijo el nombre' };

describe('sheetInput', () => {
  it('leaves out what was not sent', () => {
    const v = sheetInput({ ...base, name: '  Pantalón ' });
    expect(v.name).toBe('Pantalón');
    expect(v.price).toBeUndefined();
    expect(v.available).toBeUndefined();
    expect(v.variants).toBeUndefined();
  });

  it('rejects a short reason, an empty name, a zero price and unknown fields', () => {
    expect(() => sheetInput({ ...base, reason: 'no' })).toThrow(/motivo/);
    expect(() => sheetInput({ ...base, name: ' ' })).toThrow();
    expect(() => sheetInput({ ...base, price: '0' })).toThrow(/precio/);
    expect(() => sheetInput({ ...base, tenantId: ID })).toThrow(
      /no permitidos/,
    );
  });

  it('does not mix sizes with a price and the table of sizes and colours', () => {
    expect(() =>
      sheetInput({ ...base, variants: {}, presentations: [] }),
    ).toThrow(/tallas y colores/);
  });
});

it('renames only the part of a size that is the product name', () => {
  expect(renamed('Pantalon (Talla M)', 'Pantalon', 'Pantalón')).toBe(
    'Pantalón (Talla M)',
  );
  expect(renamed('Medio pollo', 'Pollo', 'Pollo a la leña')).toBe(
    'Medio pollo',
  );
});

/** One garment with a size, kept in memory: the queries that write are recorded. */
function setup(
  over: {
    slug?: string;
    nextSlug?: string;
    nextRice?: boolean;
    size?: Partial<Child>;
  } = {},
) {
  const writes: { sql: string; values: unknown[] }[] = [];
  const root = {
    id: ID,
    name: 'Pantalon',
    sku: 'PRD-1',
    description: null,
    category_id: CATEGORY,
    category_slug: over.slug ?? 'pantalones',
    image_url: null,
    parent: null,
    price: '40.00',
    currency: 'BOB',
    available: true,
    stock: null,
  };
  const size: Child = {
    id: SIZE,
    name: 'Pantalon (Talla M)',
    color: null,
    hex: null,
    size: 'M',
    active: true,
    price: '40.00',
    stock: 2,
    available: true,
    updated: '2026-12-29',
    ...over.size,
  };
  const query = (sql: string, values: unknown[] = []) => {
    if (/^\s*(update|insert|delete)/.test(sql)) {
      writes.push({ sql, values });
      return Promise.resolve({ rows: [], rowCount: 1 });
    }
    if (sql.includes('as category_slug'))
      return Promise.resolve({ rows: [root] });
    if (sql.includes('variant_color as color'))
      return Promise.resolve({ rows: [size] });
    if (sql.startsWith('select slug'))
      return Promise.resolve({
        rows: [
          {
            slug: over.nextSlug ?? 'jeans',
            requires_rice: over.nextRice ?? false,
          },
        ],
      });
    return Promise.resolve({ rows: [] });
  };
  const db = {
    withTransaction: <T>(work: (c: PoolClient) => Promise<T>) =>
      work({ query } as unknown as PoolClient),
  } as unknown as DatabaseService;
  const operations = {
    authorize: jest.fn().mockResolvedValue({}),
    audit: jest.fn().mockResolvedValue({}),
  };
  const ops = operations as unknown as BranchOperationsService;
  const clothing = {
    photosOf: jest.fn().mockResolvedValue([]),
    applyPhotos: jest.fn().mockResolvedValue({}),
  };
  const service = new ProductSheetService(
    db,
    ops,
    new ProductVariantsService(db, ops),
    clothing as unknown as ClothingCatalogService,
  );
  return { service, writes, size, operations };
}
const staff = {
  tenantId: 't',
  branchId: 'b',
  userId: 'u',
  role: 'ADMIN',
} as StaffSessionPrincipal;
/** The only branch with the two included sauces. */
const promo = {
  ...staff,
  tenantCode: 'POLLO001',
  branchCode: 'SUC001',
};
const reason = 'Corrijo el nombre';

describe('ProductSheetService.save', () => {
  it('renames the garment and its sizes, without touching stock', async () => {
    const { service, writes, operations } = setup();
    const { revision } = await service.get(staff, ID);
    await service.save(staff, ID, { revision, reason, name: 'Pantalón' });
    const names = writes
      .filter((w) => w.sql.includes('update public.products'))
      .map((w) => w.values[2]);
    expect(names).toEqual(['Pantalón', 'Pantalón (Talla M)']);
    expect(writes.some((w) => w.sql.includes('available_quantity'))).toBe(
      false,
    );
    expect(operations.authorize).toHaveBeenLastCalledWith(
      expect.anything(),
      staff,
      true,
    );
    expect(operations.audit).toHaveBeenCalledTimes(1);
  });

  it('a new price reaches the sizes without their own price', async () => {
    const { service, writes } = setup();
    const { revision } = await service.get(staff, ID);
    await service.save(staff, ID, { revision, reason, price: '45' });
    expect(writes.map((w) => [w.values[2], w.values[3]])).toEqual([
      [SIZE, '45.00'],
      [ID, '45.00'],
    ]);
  });

  it('keeps the own price of a size', async () => {
    const { service, writes } = setup({ size: { price: '50.00' } });
    const { revision } = await service.get(staff, ID);
    await service.save(staff, ID, { revision, reason, price: '45' });
    expect(writes[0].values.slice(2, 4)).toEqual([SIZE, '50.00']);
  });

  it('switching it off keeps the units of each size', async () => {
    const { service, size } = setup();
    const { revision } = await service.get(staff, ID);
    await service.save(staff, ID, { revision, reason, available: false });
    size.available = false;
    const after = await service.get(staff, ID);
    expect(after.available).toBe(false);
    expect(after.variants.cells[0].stock).toBe(2);
  });

  it('writes nothing with an old revision', async () => {
    const { service, writes } = setup();
    await expect(
      service.save(staff, ID, {
        revision: 'b'.repeat(64),
        reason,
        name: 'Otro',
      }),
    ).rejects.toThrow(/cambió en otra sesión/);
    expect(writes).toEqual([]);
  });

  it('a sale while editing blocks the stock table but not the name', async () => {
    const { service, writes, size } = setup();
    const sheet = await service.get(staff, ID);
    size.stock = 1;
    size.updated = '2026-12-30';
    await expect(
      service.save(staff, ID, {
        revision: sheet.revision,
        reason,
        variants: sheet.variants,
      }),
    ).rejects.toThrow(/stock cambió/);
    expect(writes).toEqual([]);
    await service.save(staff, ID, {
      revision: sheet.revision,
      reason,
      name: 'Pantalón',
    });
    expect(writes.length).toBeGreaterThan(0);
  });

  it('does not move a product into or out of the sauces', async () => {
    for (const over of [{ slug: 'salsas' }, { nextSlug: 'salsas' }]) {
      const { service, writes } = setup(over);
      const { revision } = await service.get(promo, ID);
      await expect(
        service.save(promo, ID, { revision, reason, categoryId: OTHER }),
      ).rejects.toThrow(/salsas/);
      expect(writes).toEqual([]);
    }
  });

  it('treats a «Salsas» category of any other business like the rest', async () => {
    const { service, writes } = setup({ slug: 'salsas' });
    const sheet = await service.get(staff, ID);
    expect(sheet.priceLocked).toBe(false);
    await service.save(staff, ID, {
      revision: sheet.revision,
      reason,
      categoryId: OTHER,
    });
    expect(writes.length).toBeGreaterThan(0);
  });

  it('asks for a size only where the category sells with rice, whatever its name', async () => {
    const rice = setup({ nextSlug: 'platos', nextRice: true });
    const { revision } = await rice.service.get(staff, ID);
    await expect(
      rice.service.save(staff, ID, { revision, reason, categoryId: OTHER }),
    ).rejects.toThrow(/tamaño/);
    const named = setup({ nextSlug: 'pollos' });
    const again = await named.service.get(staff, ID);
    await named.service.save(staff, ID, {
      revision: again.revision,
      reason,
      categoryId: OTHER,
    });
    expect(named.writes.length).toBeGreaterThan(0);
  });
});
