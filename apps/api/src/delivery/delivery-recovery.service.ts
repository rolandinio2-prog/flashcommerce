import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';

import { DatabaseService } from '../core/database/database.service';
import type { StaffSessionPrincipal } from '../core/staff/staff.types';
import { requireUuid } from './delivery-helpers';

type Staff = Pick<StaffSessionPrincipal, 'tenantId' | 'branchId' | 'userCode'>;

const CARRYING = ['PICKED_UP', 'EN_ROUTE', 'ARRIVED'];
const MAX_UNLOCKS = 3;

interface DeliveryRow {
  id: string;
  status: string;
  carrier: string;
}

/** What management does with a delivery that left the store and cannot end by itself. */
@Injectable()
export class DeliveryRecoveryService {
  constructor(private readonly db: DatabaseService) {}

  private async lock(
    client: PoolClient,
    staff: Staff,
    deliveryId: string,
  ): Promise<DeliveryRow> {
    const found = await client.query<DeliveryRow>(
      `select id::text, status, carrier from public.deliveries
        where tenant_id = $1::uuid and branch_id = $2::uuid and id = $3::uuid
        for update`,
      [staff.tenantId, staff.branchId, deliveryId],
    );
    const delivery = found.rows[0];
    if (!delivery) throw new NotFoundException('No encontramos este envío.');
    if (delivery.carrier === 'FLEET')
      throw new ConflictException(
        'Este envío lo lleva una empresa de envíos: ella tiene que resolverlo.',
      );
    return delivery;
  }

  private async event(
    client: PoolClient,
    staff: Staff,
    deliveryId: string,
    type: string,
    from: string | null,
    to: string | null,
  ): Promise<void> {
    await client.query(
      `insert into public.delivery_events
         (tenant_id, branch_id, delivery_id, event_type, from_status, to_status, actor_type, actor_reference)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, 'OPS', $7)`,
      [
        staff.tenantId,
        staff.branchId,
        deliveryId,
        type,
        from,
        to,
        staff.userCode,
      ],
    );
  }

  /** The driver typed the code wrong five times: five more tries with the same code, at most three times. */
  async unlockCode(staff: Staff, deliveryIdInput: unknown) {
    const deliveryId = requireUuid(deliveryIdInput, 'deliveryId');
    return this.db.withTransaction(async (client) => {
      const delivery = await this.lock(client, staff, deliveryId);
      const found = await client.query<{
        status: string;
        unlock_count: number;
      }>(
        `select status, unlock_count from public.delivery_pod_challenges
          where tenant_id = $1::uuid and branch_id = $2::uuid and delivery_id = $3::uuid
          for update`,
        [staff.tenantId, staff.branchId, deliveryId],
      );
      const challenge = found.rows[0];
      if (delivery.status !== 'ARRIVED' || !challenge)
        throw new ConflictException(
          'El código solo se desbloquea cuando el repartidor ya llegó.',
        );
      // Repeating it changes nothing.
      if (challenge.status === 'ACTIVE') return { changed: false };
      if (challenge.status !== 'LOCKED')
        throw new ConflictException('Este envío ya se entregó.');
      if (challenge.unlock_count >= MAX_UNLOCKS)
        throw new ConflictException(
          'El código ya se desbloqueó 3 veces. Cierra el envío como devuelto.',
        );
      await client.query(
        `update public.delivery_pod_challenges
            set status = 'ACTIVE', failed_attempts = 0, locked_at = null,
                unlock_count = unlock_count + 1, updated_at = now()
          where tenant_id = $1::uuid and branch_id = $2::uuid and delivery_id = $3::uuid`,
        [staff.tenantId, staff.branchId, deliveryId],
      );
      // Without a status: the delivery did not move, so the order history shows no second arrival.
      await this.event(client, staff, deliveryId, 'POD_UNLOCKED', null, null);
      return { changed: true };
    });
  }

  /**
   * The order came back to the store: the delivery ends as FAILED, the driver is free and its orders are
   * cancelled, so the units return to stock and what was paid with QR waits in «Devoluciones».
   */
  async markReturned(staff: Staff, deliveryIdInput: unknown) {
    const deliveryId = requireUuid(deliveryIdInput, 'deliveryId');
    return this.db.withTransaction(async (client) => {
      const delivery = await this.lock(client, staff, deliveryId);
      // Repeating it changes nothing.
      if (delivery.status === 'FAILED') return { changed: false };
      if (!CARRYING.includes(delivery.status))
        throw new ConflictException(
          'Solo se cierra como devuelto un envío que ya salió y no se entregó.',
        );
      const members = await client.query<{ order_id: string }>(
        `select o.id::text as order_id
           from public.delivery_order_memberships m
           join public.orders o on o.tenant_id = m.tenant_id and o.branch_id = m.branch_id and o.id = m.order_id
          where m.tenant_id = $1::uuid and m.branch_id = $2::uuid and m.delivery_id = $3::uuid
            and m.membership_status = 'ACTIVE'
          order by o.id
          for update of o`,
        [staff.tenantId, staff.branchId, deliveryId],
      );
      const orderIds = members.rows.map((m) => m.order_id);
      const cash = await client.query(
        `select 1 from public.order_payments
          where tenant_id = $1::uuid and order_id = any($2::uuid[])
            and method = 'CASH' and provider = 'DRIVER_COD' and status = 'PAID'
          limit 1`,
        [staff.tenantId, orderIds],
      );
      if (cash.rowCount)
        throw new ConflictException(
          'El repartidor ya registró el cobro en efectivo: este envío se termina con el código de entrega.',
        );
      // First the delivery: cancelling the orders must not reopen or cancel it.
      await client.query(
        `update public.deliveries set status = 'FAILED', updated_at = now()
          where tenant_id = $1::uuid and branch_id = $2::uuid and id = $3::uuid`,
        [staff.tenantId, staff.branchId, deliveryId],
      );
      await client.query(
        `update public.delivery_assignments
            set status = 'RELEASED', released_at = now(), release_reason = 'RETURNED_TO_STORE', updated_at = now()
          where tenant_id = $1::uuid and branch_id = $2::uuid and delivery_id = $3::uuid
            and status in ('ASSIGNED', 'ACCEPTED')`,
        [staff.tenantId, staff.branchId, deliveryId],
      );
      await client.query(
        `update public.orders set status = 'CANCELLED', updated_at = now()
          where tenant_id = $1::uuid and branch_id = $2::uuid and id = any($3::uuid[]) and status = 'READY'`,
        [staff.tenantId, staff.branchId, orderIds],
      );
      await this.event(
        client,
        staff,
        deliveryId,
        'RETURNED_TO_STORE',
        delivery.status,
        'FAILED',
      );
      return { changed: true };
    });
  }
}
