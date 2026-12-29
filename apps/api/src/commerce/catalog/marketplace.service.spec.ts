import { BadRequestException } from '@nestjs/common';

import type { DatabaseService } from '../../core/database/database.service';
import { MarketplaceService } from './marketplace.service';

/** M2: the rubro page lists a business category with or without a search term. */
describe('MarketplaceService.search', () => {
  const calls: unknown[][] = [];
  const db = {
    query: jest.fn((sql: string, params: unknown[]) => {
      calls.push(params);
      return Promise.resolve({
        rows: sql.includes('from public.products')
          ? [
              {
                tenant_code: 'ROPA001',
                tenant_name: 'Boutique Lisbeth',
                branch_code: 'CENTRAL',
                branch_name: 'Central',
                product_id: 'p1',
                name: 'Pantalón jean',
                image_url: null,
                price: '180.00',
                price_from: true,
                currency: 'BOB',
                category_name: 'Jeans',
              },
            ]
          : [],
      });
    }),
  } as unknown as DatabaseService;
  const service = new MarketplaceService(db);

  beforeEach(() => (calls.length = 0));

  it('lists a rubro without a term', async () => {
    const r = await service.search('', 'ropa');
    expect(calls[0]).toEqual(['%', 'ROPA']);
    expect(r.category).toBe('ROPA');
    expect(r.products[0]).toMatchObject({
      price: 180,
      priceFrom: true,
      categoryName: 'Jeans',
    });
  });

  it('narrows a rubro with a term', async () => {
    await service.search('jean', 'ROPA');
    expect(calls[0]).toEqual(['%jean%', 'ROPA']);
  });

  it('still needs 2 letters without a rubro', async () => {
    await expect(service.search('a')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service.search('')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects an unknown rubro', async () => {
    await expect(service.search('', 'AUTOS')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
