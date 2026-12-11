import { ConflictException } from '@nestjs/common';
import type { PoolClient } from 'pg';

import {
  assertDeliveryQrPaid,
  deliveryQrProvider,
} from './delivery-payment-policy';

const scope = { tenant_id: 't', branch_id: 'b', order_id: 'o' };

// Answers, in order: the order row, then each payment check (cash on delivery first for a
// delivery that is PAID or AWAITING_CONFIRMATION, then the QR check for a QR-paid order).
function client(order: Record<string, string> | null, ...eligible: boolean[]) {
  const query = jest.fn().mockResolvedValueOnce({ rows: order ? [order] : [] });
  for (const e of eligible)
    query.mockResolvedValueOnce({ rows: [{ eligible: e }] });
  return { client: { query } as unknown as PoolClient, query };
}
const paidDelivery = {
  payment_status: 'PAID',
  order_type: 'DELIVERY',
  total: '73.00',
  currency: 'BOB',
};

describe('delivery QR payment policy', () => {
  const original = process.env.PAYMENT_PROVIDER;
  afterEach(() => {
    if (original === undefined) delete process.env.PAYMENT_PROVIDER;
    else process.env.PAYMENT_PROVIDER = original;
  });

  it('uses the environment provider (production BCP_QR, lab/staging MOCK)', () => {
    expect(deliveryQrProvider('BCP_QR')).toBe('BCP_QR');
    expect(deliveryQrProvider(' mock ')).toBe('MOCK');
    expect(deliveryQrProvider(undefined)).toBe('BCP_QR');
    expect(deliveryQrProvider('anything-else')).toBe('BCP_QR');
  });

  it.each([
    ['BCP_QR', 'BCP_QR'],
    ['MOCK', 'MOCK'],
  ])(
    'with PAYMENT_PROVIDER=%s only accepts confirmed %s payments for the full amount',
    async (env, provider) => {
      process.env.PAYMENT_PROVIDER = env;
      // Not a cash-on-delivery order, so the QR check decides.
      const { client: c, query } = client(paidDelivery, false, true);
      await expect(assertDeliveryQrPaid(c, scope)).resolves.toBeUndefined();
      expect((query.mock.calls as unknown[][][])[2][1]).toEqual([
        't',
        'b',
        'o',
        '73.00',
        'BOB',
        provider,
      ]);
    },
  );

  it('lets a courier request with nothing to collect be dispatched', async () => {
    const { client: c, query } = client(
      {
        ...paidDelivery,
        payment_status: 'NOT_REQUIRED',
        total: '0.00',
        order_origin: 'COURIER_REQUEST',
      },
      false,
    );
    await expect(assertDeliveryQrPaid(c, scope)).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledTimes(1);
  });

  it.each(['AWAITING_CONFIRMATION', 'PAID'])(
    'lets a courier request with cash to collect (%s) be dispatched with its DRIVER_COD payment',
    async (status) => {
      const { client: c, query } = client(
        {
          ...paidDelivery,
          payment_status: status,
          total: '150.00',
          order_origin: 'COURIER_REQUEST',
        },
        true,
      );
      await expect(assertDeliveryQrPaid(c, scope)).resolves.toBeUndefined();
      const [sql, params] = (query.mock.calls as [string, unknown[]][])[1];
      expect(sql).toContain("provider='DRIVER_COD'");
      expect(params).toEqual(['t', 'b', 'o', '150.00', 'BOB', status]);
    },
  );

  it('rejects a courier cash request without its DRIVER_COD payment', async () => {
    const { client: c } = client(
      {
        ...paidDelivery,
        payment_status: 'AWAITING_CONFIRMATION',
        total: '150.00',
        order_origin: 'COURIER_REQUEST',
      },
      false,
    );
    await expect(assertDeliveryQrPaid(c, scope)).rejects.toThrow(
      'El envío no tiene un cobro contra entrega válido por el monto completo.',
    );
  });

  it.each(['AWAITING_CONFIRMATION', 'PAID'])(
    'lets a store order paid in cash on delivery (%s) be dispatched with its DRIVER_COD payment',
    async (status) => {
      const { client: c, query } = client(
        {
          ...paidDelivery,
          payment_status: status,
          order_origin: 'PUBLIC_MENU',
        },
        true,
      );
      await expect(assertDeliveryQrPaid(c, scope)).resolves.toBeUndefined();
      expect(query).toHaveBeenCalledTimes(2);
    },
  );

  it('rejects a store order awaiting payment without a cash-on-delivery attempt', async () => {
    const { client: c } = client(
      {
        ...paidDelivery,
        payment_status: 'AWAITING_CONFIRMATION',
        order_origin: 'PUBLIC_MENU',
      },
      false,
    );
    await expect(assertDeliveryQrPaid(c, scope)).rejects.toThrow(
      'El envío no tiene un cobro contra entrega válido por el monto completo.',
    );
  });

  it('rejects when no eligible confirmed QR payment exists', async () => {
    const { client: c } = client(paidDelivery, false, false);
    await expect(assertDeliveryQrPaid(c, scope)).rejects.toThrow(
      'No existe un pago QR confirmado por el importe completo del pedido.',
    );
  });

  it.each([
    ['non-delivery order', { ...paidDelivery, order_type: 'TAKEAWAY' }],
    ['missing order', null],
    [
      'courier request with an amount to collect',
      {
        ...paidDelivery,
        payment_status: 'NOT_REQUIRED',
        order_origin: 'COURIER_REQUEST',
      },
    ],
    [
      'storefront order marked NOT_REQUIRED',
      { ...paidDelivery, payment_status: 'NOT_REQUIRED', total: '0.00' },
    ],
  ])('rejects a %s before checking payments', async (_label, order) => {
    const { client: c, query } = client(order, true);
    await expect(assertDeliveryQrPaid(c, scope)).rejects.toThrow(
      ConflictException,
    );
    expect(query).toHaveBeenCalledTimes(1);
  });
});
