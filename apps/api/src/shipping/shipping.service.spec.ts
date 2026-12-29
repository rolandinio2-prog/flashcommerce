import { ConflictException } from '@nestjs/common';

import type { DatabaseService } from '../core/database/database.service';
import {
  CITIES,
  shippingCity,
  shippingDocument,
  shippingPrice,
  ShippingService,
} from './shipping.service';

describe('V5 national shipping helpers', () => {
  it('accepts Bolivian ID cards with or without department', () => {
    expect(shippingDocument('6543210 lp')).toBe('6543210 LP');
    expect(shippingDocument('6543210LP')).toBe('6543210LP');
    expect(shippingDocument(' 1234567 ')).toBe('1234567');
    expect(shippingDocument('1234567-1B SC')).toBe('1234567-1B SC');
    expect(() => shippingDocument('12')).toThrow();
    expect(() => shippingDocument('ABC123')).toThrow();
    expect(() => shippingDocument(undefined)).toThrow();
  });

  it('only knows the listed cities', () => {
    expect(CITIES.map((c) => c.code)).toContain('LPZ');
    expect(shippingCity('CBB')).toBe('CBB');
    expect(() => shippingCity('XXX')).toThrow();
    expect(() => shippingCity(5)).toThrow();
  });

  it('rounds prices to cents and keeps them in range', () => {
    expect(shippingPrice(25)).toBe(25);
    expect(shippingPrice('19.999')).toBe(20);
    expect(() => shippingPrice(-1)).toThrow();
    expect(() => shippingPrice(1001)).toThrow();
    expect(() => shippingPrice('abc')).toThrow();
  });
});

describe('chooseForPendingOrder once the QR exists', () => {
  const token = '11111111-1111-4111-8111-111111111111';
  function setup(shippedTo: string | null) {
    const writes: string[] = [];
    const query = (sql: string) => {
      const text = sql.trim();
      if (/^(update|insert|delete)/.test(text)) writes.push(text);
      const rows = text.includes('as shipped_to')
        ? [
            {
              id: 'order',
              subtotal: '50.00',
              discount_total: '0.00',
              delivery_fee: shippedTo ? '20.00' : '0.00',
              total: shippedTo ? '70.00' : '50.00',
              shipped_to: shippedTo,
              shipped_document: shippedTo ? '6543210 LP' : null,
            },
          ]
        : [{ ok: 1 }];
      return Promise.resolve({ rows, rowCount: rows.length });
    };
    const db = {
      withTransaction: (work: (c: unknown) => unknown) => work({ query }),
    } as unknown as DatabaseService;
    return { service: new ShippingService(db), writes };
  }

  it('accepts the same delivery again after a reload and changes nothing', async () => {
    const pickup = setup(null);
    await expect(
      pickup.service.chooseForPendingOrder(token, { mode: 'PICKUP' }),
    ).resolves.toMatchObject({ deliveryFee: 0, total: 50 });
    const ship = setup('CBB');
    await expect(
      ship.service.chooseForPendingOrder(token, {
        mode: 'SHIP',
        city: 'CBB',
        document: '6543210 lp',
      }),
    ).resolves.toMatchObject({ deliveryFee: 20, total: 70 });
    expect([...pickup.writes, ...ship.writes]).toHaveLength(0);
  });

  it('refuses another delivery: the QR is for the old total', async () => {
    const { service, writes } = setup('CBB');
    await expect(
      service.chooseForPendingOrder(token, { mode: 'PICKUP' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(writes).toHaveLength(0);
  });
});
