import {
  computeCancelledRefund,
  computeRefund,
  refundDeadline,
} from './refund-rules';

const lines = [
  { id: 'a', name: 'Pollo a la Parrilla, medio', quantity: 1, lineTotal: 55 },
  { id: 'b', name: 'Papas fritas', quantity: 2, lineTotal: 18 },
];

describe('computeCancelledRefund', () => {
  it('returns everything paid, delivery included, and the whole commission', () => {
    const r = computeCancelledRefund(lines, { paid: 83, commission: 4.38 });
    expect(r).toMatchObject({ amount: 83, commissionReturned: 4.38 });
    expect(r.items).toHaveLength(2);
  });

  it('refuses an order with nothing paid', () => {
    expect(() =>
      computeCancelledRefund(lines, { paid: 0, commission: 0 }),
    ).toThrow();
  });
});

describe('computeRefund', () => {
  it('returns the line and the proportional commission (pencil EN8v4)', () => {
    const r = computeRefund(lines, [{ orderItemId: 'a', quantity: 1 }], {
      subtotal: 73,
      discountTotal: 0,
      commission: 4.38,
    });
    expect(r.amount).toBe(55);
    expect(r.commissionReturned).toBe(3.3);
  });

  it('refunds part of a line and applies the order discount', () => {
    const r = computeRefund(lines, [{ orderItemId: 'b', quantity: 1 }], {
      subtotal: 73,
      discountTotal: 7.3,
      commission: 3.94,
    });
    expect(r.amount).toBe(8.1);
    expect(r.items[0]).toMatchObject({ quantity: 1, amount: 8.1 });
  });

  it('rejects bad picks', () => {
    const o = { subtotal: 73, discountTotal: 0, commission: 0 };
    expect(() => computeRefund(lines, [], o)).toThrow();
    expect(() =>
      computeRefund(lines, [{ orderItemId: 'b', quantity: 3 }], o),
    ).toThrow();
    expect(() =>
      computeRefund(lines, [{ orderItemId: 'x', quantity: 1 }], o),
    ).toThrow();
    expect(() =>
      computeRefund(
        lines,
        [
          { orderItemId: 'a', quantity: 1 },
          { orderItemId: 'a', quantity: 1 },
        ],
        o,
      ),
    ).toThrow();
  });
});

describe('refundDeadline', () => {
  it('is 7 days after delivery', () => {
    expect(refundDeadline('2026-12-10')).toBe('2026-12-17');
    expect(refundDeadline('2026-12-28')).toBe('2027-01-04');
  });
});
