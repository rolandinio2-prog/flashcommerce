import { ConflictException } from '@nestjs/common';
import type { PoolClient } from 'pg';

/** The bank rounds the QR up to the next minute and its notice may take a little to arrive. */
const GRACE_MINUTES = 2;

/**
 * Refuses to go on while the order's QR can still be paid, or while a payment is in review: cancelling then
 * would leave the customer's money without an order. The caller holds the order row, which `createQrPayment`
 * also locks, so no QR appears after this check.
 */
export async function hasOpenQr(
  client: Pick<PoolClient, 'query'>,
  orderId: string,
): Promise<boolean> {
  const open = await client.query(
    `select 1 from public.order_payments
      where order_id = $1::uuid and method = 'QR'
        and ((status = 'REVIEW_REQUIRED' and provider_payment_id is not null)
             or (status in ('CREATED', 'AWAITING_CONFIRMATION', 'REVIEW_REQUIRED')
                 and expires_at > now() - make_interval(mins => $2)))
      limit 1`,
    [orderId, GRACE_MINUTES],
  );
  return (open.rowCount ?? 0) > 0;
}

export async function assertNoOpenQr(
  client: Pick<PoolClient, 'query'>,
  orderId: string,
): Promise<void> {
  if (await hasOpenQr(client, orderId))
    throw new ConflictException(
      'El cliente tiene un QR abierto y puede estar pagando. Espera unos minutos a que venza y cancela otra vez. Si el pago está en revisión, consúltalo primero con el banco.',
    );
}
