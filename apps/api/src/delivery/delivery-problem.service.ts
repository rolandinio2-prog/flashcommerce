import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { DatabaseService } from '../core/database/database.service';
import type { StaffSessionPrincipal } from '../core/staff/staff.types';
import { requireUuid, roundMoney } from './delivery-helpers';

export const DELIVERY_PROBLEM_REASONS = [
  'NO_ANSWER',
  'ADDRESS',
  'REFUSED',
  'INCIDENT',
] as const;
export type DeliveryProblemReason = (typeof DELIVERY_PROBLEM_REASONS)[number];

/** The driver carries the order only in these states: before the pickup there is nothing to report. */
const CARRYING = ['PICKED_UP', 'EN_ROUTE', 'ARRIVED'];

type ProblemItem = {
  productId: string | null;
  name: string;
  quantity: number;
  lineTotal: number;
  imageUrl: string | null;
  variant: string | null;
};

type OpenProblemRow = {
  id: string;
  reason: DeliveryProblemReason | 'CODE_LOCKED';
  reported_at: Date;
  delivery_id: string | null;
  code_locked: boolean;
  shared_with: string[];
  order_id: string;
  order_number: string;
  order_origin: string;
  order_status: string;
  payment_status: string;
  currency: string;
  delivery_fee: string;
  discount_total: string;
  total: string;
  created_at: Date;
  delivery_status: string;
  recipient_name: string;
  recipient_phone: string;
  address_text: string;
  address_reference: string | null;
  package_description: string | null;
  driver_name: string;
  driver_phone: string | null;
  fleet_name: string | null;
  cash_to_collect: string | null;
  items: ProblemItem[];
};

/** «Problema» of the driver app (Pencil GSrHU) and its notice in Ops (FOR2n, XSxVV). It never changes the order. */
@Injectable()
export class DeliveryProblemService {
  constructor(private readonly db: DatabaseService) {}

  /** Reporting again updates the open notice, so a retry never leaves two. */
  async report(
    tenantIdInput: unknown,
    driverIdInput: unknown,
    deliveryIdInput: unknown,
    reasonInput: unknown,
  ) {
    const tenantId = requireUuid(tenantIdInput, 'tenantId');
    const driverId = requireUuid(driverIdInput, 'driverId');
    const deliveryId = requireUuid(deliveryIdInput, 'deliveryId');
    const reason = DELIVERY_PROBLEM_REASONS.find((r) => r === reasonInput);
    if (!reason) throw new BadRequestException('Elige qué pasó con el pedido.');

    return this.db.withTransaction(async (client) => {
      // Locked: the delivery cannot end between this check and the insert.
      const found = await client.query<{ branch_id: string; status: string }>(
        `select d.branch_id::text, d.status
           from public.deliveries d
          where d.tenant_id = $1::uuid and d.id = $2::uuid
            and exists (
              select 1 from public.delivery_assignments a
                join public.delivery_driver_branches db
                  on db.tenant_id = a.tenant_id and db.branch_id = a.branch_id
                 and db.driver_id = a.driver_id and db.status = 'ENABLED'
               where a.tenant_id = d.tenant_id and a.branch_id = d.branch_id and a.delivery_id = d.id
                 and a.driver_id = $3::uuid and a.status = 'ACCEPTED')
            for update of d`,
        [tenantId, deliveryId, driverId],
      );
      const delivery = found.rows[0];
      if (!delivery)
        throw new NotFoundException('Este envío ya no está asignado a ti.');
      if (!CARRYING.includes(delivery.status))
        throw new ConflictException(
          'Solo puedes avisar de un problema con un pedido que ya recogiste.',
        );
      const saved = await client.query<{
        id: string;
        reason: DeliveryProblemReason;
        reported_at: Date;
      }>(
        `insert into public.delivery_problems (tenant_id, branch_id, delivery_id, driver_id, reason)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5)
         on conflict (delivery_id) where resolved_at is null
         do update set driver_id = excluded.driver_id,
                       reported_at = case when delivery_problems.reason = excluded.reason
                                          then delivery_problems.reported_at else now() end,
                       reason = excluded.reason
         returning id::text, reason, reported_at`,
        [tenantId, delivery.branch_id, deliveryId, driverId, reason],
      );
      const problem = saved.rows[0];
      return {
        problem: {
          id: problem.id,
          reason: problem.reason,
          reportedAt: problem.reported_at,
        },
      };
    });
  }

  /**
   * Open notices of this branch, oldest first, each with its order: a picked up order is no longer on the board.
   * A locked delivery code is a notice too (CODE_LOCKED): nobody reports it, and the delivery cannot end without the store.
   * `deliveryId` comes only when this branch can unlock the code or close the delivery as returned.
   * With an outside fleet both the fleet and the store see it, each with its own order; the store gets no driver phone.
   */
  async listOpen(staff: StaffSessionPrincipal) {
    const result = await this.db.query<OpenProblemRow>(
      `select p.id::text, p.reason, p.reported_at,
              o.id::text as order_id, o.order_number::text, o.order_origin, o.status as order_status,
              o.payment_status, o.currency, o.delivery_fee::text, o.discount_total::text, o.total::text, o.created_at,
              pd.status as delivery_status,
              case when d.id = pd.id and pd.carrier <> 'FLEET' then pd.id::text end as delivery_id,
              exists (select 1 from public.delivery_pod_challenges c
                       where c.tenant_id = pd.tenant_id and c.delivery_id = pd.id and c.status = 'LOCKED') as code_locked,
              coalesce((select array_agg(mo.order_number::text order by mo.order_number)
                 from public.delivery_order_memberships m
                 join public.orders mo on mo.tenant_id = m.tenant_id and mo.id = m.order_id
                where m.tenant_id = d.tenant_id and m.delivery_id = d.id
                  and m.membership_status = 'ACTIVE' and m.order_id <> o.id), '{}') as shared_with,
              d.recipient_name, d.recipient_phone, d.address_text, d.address_reference, d.package_description,
              drv.display_name as driver_name,
              case when d.id = pd.id then drv.phone end as driver_phone,
              case when d.id <> pd.id then ft.name end as fleet_name,
              (select pay.amount::text from public.order_payments pay
                where pay.tenant_id = o.tenant_id and pay.order_id = o.id
                  and pay.provider = 'DRIVER_COD' and pay.status = 'AWAITING_CONFIRMATION'
                limit 1) as cash_to_collect,
              coalesce((
                select jsonb_agg(jsonb_build_object(
                         'productId', oi.product_id::text, 'name', oi.name_snapshot, 'quantity', oi.quantity,
                         'lineTotal', oi.line_total, 'imageUrl', coalesce(op.image_url, parent.image_url),
                         'variant', op.presentation_label) order by oi.created_at)
                  from public.order_items oi
                  left join public.products op on op.tenant_id = oi.tenant_id and op.id = oi.product_id
                  left join public.products parent
                    on parent.tenant_id = op.tenant_id and parent.id = op.presentation_parent_id
                 where oi.tenant_id = o.tenant_id and oi.order_id = o.id), '[]'::jsonb) as items
         from (
           select id, tenant_id, delivery_id, driver_id, reason, reported_at
             from public.delivery_problems where resolved_at is null
           union all
           select c.delivery_id, c.tenant_id, c.delivery_id, a.driver_id, 'CODE_LOCKED', coalesce(c.locked_at, c.updated_at)
             from public.delivery_pod_challenges c
             join public.delivery_assignments a
               on a.tenant_id = c.tenant_id and a.delivery_id = c.delivery_id and a.status = 'ACCEPTED'
            where c.status = 'LOCKED'
              and not exists (select 1 from public.delivery_problems open
                               where open.delivery_id = c.delivery_id and open.resolved_at is null)
         ) p
         join public.deliveries pd on pd.tenant_id = p.tenant_id and pd.id = p.delivery_id
         join public.deliveries d on d.id in (pd.id, pd.source_delivery_id)
          and (d.id = pd.id or d.fleet_delivery_id = pd.id)
         join public.orders o on o.tenant_id = d.tenant_id and o.branch_id = d.branch_id and o.id = d.order_id
         join public.delivery_drivers drv on drv.tenant_id = p.tenant_id and drv.id = p.driver_id
         join public.tenants ft on ft.id = p.tenant_id
        where pd.status = any($3::text[])
          and d.tenant_id = $1::uuid and d.branch_id = $2::uuid
        order by p.reported_at, p.id`,
      [staff.tenantId, staff.branchId, CARRYING],
    );
    return {
      problems: result.rows.map((row) => ({
        id: row.id,
        reason: row.reason,
        reportedAt: row.reported_at,
        order: {
          id: row.order_id,
          orderNumber: row.order_number,
          orderOrigin: row.order_origin,
          status: row.order_status,
          paymentStatus: row.payment_status,
          currency: row.currency,
          deliveryFee: roundMoney(Number(row.delivery_fee)),
          discountTotal: roundMoney(Number(row.discount_total)),
          total: roundMoney(Number(row.total)),
          createdAt: row.created_at,
          items: row.items,
        },
        deliveryId: row.delivery_id,
        codeLocked: row.code_locked,
        sharedWith: row.shared_with,
        deliveryStatus: row.delivery_status,
        packageDescription: row.package_description,
        customer: {
          name: row.recipient_name,
          phone: row.recipient_phone,
          address: row.address_text,
          reference: row.address_reference,
        },
        driver: {
          name: row.driver_name,
          phone: row.driver_phone,
          company: row.fleet_name,
        },
        cashToCollect:
          row.cash_to_collect === null
            ? null
            : roundMoney(Number(row.cash_to_collect)),
      })),
    };
  }

  /** «Ya lo resolví»: repeating it, or two people doing it at once, changes nothing more. */
  async resolve(staff: StaffSessionPrincipal, problemIdInput: unknown) {
    const problemId = requireUuid(problemIdInput, 'problemId');
    const result = await this.db.query<{ changed: boolean }>(
      `with target as (
         select p.id from public.delivery_problems p
           join public.deliveries pd on pd.tenant_id = p.tenant_id and pd.id = p.delivery_id
           join public.deliveries d on d.id in (pd.id, pd.source_delivery_id)
            and (d.id = pd.id or d.fleet_delivery_id = pd.id)
          where p.id = $1::uuid and d.tenant_id = $2::uuid and d.branch_id = $3::uuid
       ), closed as (
         update public.delivery_problems p set resolved_at = now(), resolved_by = $4::uuid
           from target where p.id = target.id and p.resolved_at is null
         returning p.id
       )
       select exists (select 1 from closed) as changed from target`,
      [problemId, staff.tenantId, staff.branchId, staff.userId],
    );
    if (!result.rows[0])
      throw new NotFoundException('No encontramos este aviso.');
    return { resolved: true as const, changed: result.rows[0].changed };
  }
}
