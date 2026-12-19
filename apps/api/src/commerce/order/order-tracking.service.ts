import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { sign } from 'jsonwebtoken';
import { DatabaseService } from '../../core/database/database.service';
import { DeliveryPublicTrackingService } from '../../delivery/delivery-public-tracking.service';
import {
  type TrackingOrderRow,
  type TrackingItemRow,
  type TrackingHistoryRow,
} from './order.types';

/** The tracking page asks for a new realtime pass before this one ends. */
const TRACK_REALTIME_TTL_SECONDS = 2 * 60 * 60;

@Injectable()
export class OrderTrackingService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly deliveryTracking: DeliveryPublicTrackingService,
  ) {}

  // =======================================================
  // 2. TRACKING PÚBLICO DEL PEDIDO
  // =======================================================

  async getOrderTracking(trackingToken: string) {
    const orderResult = await this.databaseService.query<TrackingOrderRow>(
      `
          select
            o.id::text,
            o.order_number::text,
            o.tracking_token::text,
            o.order_group_id::text,
            o.order_type,
            o.status,
            o.payment_status,
            exists (select 1 from public.order_payments q where q.order_id = o.id and q.method = 'QR' and q.status = 'PAID') as paid_with_qr,
            o.order_origin,
            o.currency,

            o.subtotal::text,
            o.discount_total::text,
            o.delivery_fee::text,
            o.total::text,

            -- ===============================================
            -- FULFILLMENT
            -- ===============================================

            o.scheduled_for,

            o.customer_name,
            o.customer_phone,
            o.table_code,
            o.delivery_address,
            o.customer_notes,

            o.reservation_id::text,
            r.reservation_code,
            r.reserved_for as reservation_reserved_for,

            o.created_at,

            t.code as tenant_code,
            t.name as tenant_name,
            -- The store's WhatsApp for «¿Problemas con tu pedido?» (Pencil WlBh0).
            (select tb.whatsapp from public.tenant_branding tb where tb.tenant_id = t.id) as tenant_whatsapp,

            b.code as branch_code,
            b.name as branch_name

          from public.orders o

          inner join public.tenants t
            on t.id = o.tenant_id

          inner join public.branches b
            on b.tenant_id = o.tenant_id
           and b.id = o.branch_id

          left join public.table_reservations r
            on r.tenant_id = o.tenant_id
           and r.branch_id = o.branch_id
           and r.id = o.reservation_id

          where o.tracking_token = $1::uuid

          limit 1
        `,
      [trackingToken],
    );

    const order = orderResult.rows[0];

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    const itemsResult = await this.databaseService.query<TrackingItemRow>(
      `
          select
            oi.product_id::text,
            oi.sku_snapshot,
            oi.name_snapshot,
            oi.quantity,
            oi.unit_price::text,
            oi.line_total::text,
            oi.currency

          from public.order_items oi

          where oi.order_id = $1::uuid

          order by oi.created_at
        `,
      [order.id],
    );

    const historyResult = await this.databaseService.query<TrackingHistoryRow>(
      `
          select
            h.status,
            h.changed_at

          from public.order_status_history h

          where h.order_id = $1::uuid

          order by
            h.changed_at,
            h.id
        `,
      [order.id],
    );

    // LQ5: a return the business registered (Pencil TFLOU / fuUGe).
    const refundResult = await this.databaseService.query<{
      amount: string;
      reason: string;
      items: { name: string; quantity: number; amount: number }[];
      bank: string;
      account_number: string;
      paid_at: string | null;
    }>(
      `select f.amount::text, f.reason, f.items, f.bank, f.account_number, b.paid_at::text
         from public.order_refunds f
         left join public.payout_items i on i.id=f.payout_item_id
         left join public.payout_batches b on b.id=i.batch_id and b.status='PAID'
        where f.order_id=$1::uuid`,
      [order.id],
    );
    const refund = refundResult.rows[0];

    return {
      refund: refund
        ? {
            amount: Number(refund.amount),
            reason: refund.reason,
            items: refund.items,
            bank: refund.bank,
            lastDigits: refund.account_number.replace(/\D/g, '').slice(-4),
            paidAt: refund.paid_at,
          }
        : null,

      orderNumber: order.order_number,

      trackingToken: order.tracking_token,

      orderGroup: order.order_group_id,

      orderType: order.order_type,

      status: order.status,

      paymentStatus: order.payment_status,

      paidWithQr: order.paid_with_qr === true,

      orderOrigin: order.order_origin,

      currency: order.currency,

      // =======================================================
      // FULFILLMENT
      // =======================================================

      fulfillment: {
        scheduledFor: order.scheduled_for,

        customerName: order.customer_name,

        customerPhone: order.customer_phone,

        tableCode: order.table_code,

        deliveryAddress: order.delivery_address,

        customerNotes: order.customer_notes,
      },

      reservation: order.reservation_id
        ? {
            id: order.reservation_id,
            reservationCode: order.reservation_code,
            reservedFor: order.reservation_reserved_for,
          }
        : null,

      tenant: {
        code: order.tenant_code,

        name: order.tenant_name,

        whatsapp: order.tenant_whatsapp ?? null,
      },

      branch: {
        code: order.branch_code,

        name: order.branch_name,
      },

      items: itemsResult.rows.map((item) => ({
        product: {
          id: item.product_id,

          sku: item.sku_snapshot,

          name: item.name_snapshot,
        },

        quantity: item.quantity,

        unitPrice: Number(item.unit_price),

        lineTotal: Number(item.line_total),

        currency: item.currency,
      })),

      totals: {
        subtotal: Number(order.subtotal),

        discountTotal: Number(order.discount_total),

        deliveryFee: Number(order.delivery_fee),

        total: Number(order.total),
      },

      tracking: historyResult.rows.map((event) => ({
        status: event.status,

        changedAt: event.changed_at,
      })),

      createdAt: order.created_at,
    };
  }
  async getDeliveryLocation(trackingToken: string) {
    return this.deliveryTracking.getPublicDeliveryLocationByOrderTrackingToken(
      trackingToken,
    );
  }
  async getDeliveryPod(trackingToken: string) {
    return this.deliveryTracking.getPublicDeliveryPodByOrderTrackingToken(
      trackingToken,
    );
  }

  /**
   * A token that lets the tracking page listen to «track:<order id>» on Supabase Realtime. Listen
   * only: the policy of migration order_tracking_realtime_v1 allows reading that one topic, and only
   * the database sends on it, a signal without data; the page then reads the change from the API.
   */
  async realtimePass(trackingToken: string) {
    const result = await this.databaseService.query<{ id: string }>(
      'select id::text from public.orders where tracking_token = $1::uuid',
      [trackingToken],
    );
    const orderId = result.rows[0]?.id;
    if (!orderId) throw new NotFoundException('Pedido no encontrado.');
    const secret = process.env.SUPABASE_JWT_SECRET?.trim();
    if (!secret)
      throw new ServiceUnavailableException('Realtime no está configurado.');
    const topic = `track:${orderId}`;
    const accessToken = sign(
      { role: 'authenticated', track_topic: topic },
      secret,
      {
        algorithm: 'HS256',
        audience: 'authenticated',
        expiresIn: TRACK_REALTIME_TTL_SECONDS,
        issuer: 'flashcommerce-api',
        subject: `order-tracking:${orderId}`,
      },
    );
    return {
      topic,
      accessToken,
      expiresAt: new Date(
        Date.now() + TRACK_REALTIME_TTL_SECONDS * 1000,
      ).toISOString(),
    };
  }
}
