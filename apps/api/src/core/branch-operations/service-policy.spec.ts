import { serviceFitsBusiness } from './service-policy';

describe('serviceFitsBusiness', () => {
  it('keeps eating at the store and reservations for restaurants only', () => {
    for (const key of ['DINE_IN', 'RESERVATIONS'] as const) {
      expect(serviceFitsBusiness(key, 'COMIDA')).toBe(true);
      expect(serviceFitsBusiness(key, 'OTROS')).toBe(false);
    }
    for (const key of ['DELIVERY', 'TAKEAWAY', 'PICKUP', 'ORDERING'] as const)
      expect(serviceFitsBusiness(key, 'OTROS')).toBe(true);
  });
});
