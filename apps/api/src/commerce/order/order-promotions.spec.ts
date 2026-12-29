import { OrderController } from './order.controller';
import type { CheckoutService } from './checkout.service';
import type { CustomerRecoveryService } from './customer-recovery.service';
import type { OrderTrackingService } from './order-tracking.service';
import type { SaleReceiptService } from '../../payments/sale-receipt.service';
import type { PushService } from '../../core/push/push.service';
import type { PromotionsService } from '../../promotions/promotions.service';
import type { CreateOrderInput } from './order.types';

/** CRM stage 2: the checkout box saves the store permission for the order just created. */
describe('OrderController promotions consent', () => {
  const setup = () => {
    const consentFromOrder = jest.fn().mockResolvedValue(undefined);
    const controller = new OrderController(
      {
        createOrder: jest
          .fn()
          .mockResolvedValue({ id: 'order-1', orderNumber: 7 }),
      } as unknown as CheckoutService,
      {
        extractCustomerRecoverySessionToken: () => null,
      } as unknown as CustomerRecoveryService,
      {} as OrderTrackingService,
      {} as PushService,
      { consentFromOrder } as unknown as PromotionsService,
      {} as SaleReceiptService,
    );
    return { controller, consentFromOrder };
  };
  const input = (extra: Partial<CreateOrderInput>) =>
    ({ cartToken: 'c', orderType: 'TAKEAWAY', ...extra }) as CreateOrderInput;

  it('saves the permission when the box is ticked', async () => {
    const { controller, consentFromOrder } = setup();
    await controller.createOrder(input({ storePromotions: true }));
    expect(consentFromOrder).toHaveBeenCalledWith('order-1');
  });

  it('still returns the order when the permission cannot be saved', async () => {
    const { controller, consentFromOrder } = setup();
    consentFromOrder.mockRejectedValue(new Error('timeout'));
    await expect(
      controller.createOrder(input({ storePromotions: true })),
    ).resolves.toMatchObject({ id: 'order-1' });
  });

  it('saves nothing when the box is not ticked', async () => {
    const { controller, consentFromOrder } = setup();
    await controller.createOrder(input({}));
    expect(consentFromOrder).not.toHaveBeenCalled();
  });
});
