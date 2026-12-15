import { joinsExistingDelivery } from '../commerce/order/checkout.service';
import { paymentPlanCode } from '../payments/plan/seller-plan.service';

describe('V6 additional order', () => {
  const source = {
    delivery_status: 'CREATED',
    has_active_assignment: false,
    carrier: 'FASTPAY' as const,
  };

  it('rides with the previous order only while FastPay still has to assign a driver', () => {
    expect(joinsExistingDelivery(source, true)).toBe(true);
    expect(joinsExistingDelivery(source, false)).toBe(false);
    expect(
      joinsExistingDelivery({ ...source, has_active_assignment: true }, true),
    ).toBe(false);
    expect(
      joinsExistingDelivery({ ...source, delivery_status: 'EN_ROUTE' }, true),
    ).toBe(false);
  });

  it('never joins a delivery sent by the store', () => {
    expect(joinsExistingDelivery({ ...source, carrier: 'STORE' }, true)).toBe(
      false,
    );
  });
});

describe('V6 plan of a payment', () => {
  it('an upgrade names its plan; one month pays the chosen or current plan', () => {
    expect(
      paymentPlanCode({ upgrade: true, plan: 'COMPLETO' }, 'TIENDA', null),
    ).toBe('COMPLETO');
    expect(paymentPlanCode({ plan: 'COMPLETO' }, 'TIENDA', null)).toBe(
      'TIENDA',
    );
    expect(paymentPlanCode({ upgrade: true }, 'TIENDA', 'TIENDA_ENVIOS')).toBe(
      'TIENDA_ENVIOS',
    );
    expect(paymentPlanCode(undefined, 'TIENDA', null)).toBe('TIENDA');
  });
});
