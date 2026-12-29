import { Injectable, NotFoundException } from '@nestjs/common';

import { DatabaseService } from '../../core/database/database.service';
import type { StaffSessionPrincipal } from '../../core/staff/staff.types';
import { foldOrderHistory, type OrderHistoryEvent } from './order-history';

type Row = Omit<OrderHistoryEvent, 'at'> & { at: Date };

/** «Historial» of the Ops order panel (Pencil S0bhFh): the stored times of the order, its payments and its delivery. */
@Injectable()
export class OrderHistoryService {
  constructor(private readonly db: DatabaseService) {}

  async list(staff: StaffSessionPrincipal, orderId: string) {
    const r = await this.db.query<Row>(
      `with o as (
         select id, tenant_id, created_at from public.orders
          where id=$1::uuid and tenant_id=$2::uuid and branch_id=$3::uuid
       ),
       d as (
         select distinct dl.id, dl.carrier, dl.store_carrier_name, dl.store_driver, dl.fleet_delivery_id
           from o
           join public.deliveries dl on dl.tenant_id=o.tenant_id
            and (dl.order_id=o.id or exists (
              select 1 from public.delivery_order_memberships m
               where m.tenant_id=o.tenant_id and m.order_id=o.id and m.delivery_id=dl.id
                 and m.membership_status in ('PENDING', 'ACTIVE')))
       )
       select at, type, company, driver from (
         select o.created_at as at, 'RECEIVED' as type, null::text as company, null::text as driver, 0 as step from o
         union all
         select p.created_at, 'QR_CREATED', null, null, 1
           from o join public.order_payments p on p.tenant_id=o.tenant_id and p.order_id=o.id and p.method='QR'
         union all
         select p.expires_at, 'QR_EXPIRED', null, null, 2
           from o join public.order_payments p on p.tenant_id=o.tenant_id and p.order_id=o.id and p.method='QR'
          where p.status='EXPIRED' and p.expires_at <= now()
         union all
         select p.paid_at, case when p.method='QR' then 'PAID_QR' else 'PAID_CASH' end, null, null, 3
           from o join public.order_payments p on p.tenant_id=o.tenant_id and p.order_id=o.id
          where p.status='PAID' and p.paid_at is not null
         union all
         select h.changed_at, h.status, null, null, 4
           from o join public.order_status_history h on h.tenant_id=o.tenant_id and h.order_id=o.id
          where h.status <> 'PENDING'
         union all
         select e.created_at, e.to_status, case when d.carrier='STORE' then d.store_carrier_name end,
                case when d.carrier='STORE' then d.store_driver else a.display_name end, 5
           from o cross join d
           join public.delivery_events e on e.tenant_id=o.tenant_id and e.delivery_id=d.id and e.created_at >= o.created_at
           left join lateral (
             select dr.display_name from public.delivery_assignments x
               join public.delivery_drivers dr on dr.tenant_id=x.tenant_id and dr.id=x.driver_id
              where x.tenant_id=o.tenant_id and x.delivery_id=d.id and x.assigned_at <= e.created_at
              order by x.assigned_at desc limit 1) a on true
          where e.to_status in ('ASSIGNED', 'ACCEPTED', 'PICKED_UP', 'EN_ROUTE', 'ARRIVED', 'DELIVERED')
         union all
         select s.shipped_at, 'SHIPPED', s.carrier, null, 6
           from o join public.order_shipments s on s.tenant_id=o.tenant_id and s.order_id=o.id
          where s.shipped_at is not null
         union all
         -- With an outside fleet the notice is on the fleet's copy of the delivery.
         select p.reported_at, 'PROBLEM_' || p.reason, null, dr.display_name, 7
           from d join public.delivery_problems p on p.delivery_id in (d.id, d.fleet_delivery_id)
           join public.delivery_drivers dr on dr.tenant_id=p.tenant_id and dr.id=p.driver_id
       ) steps order by at, step`,
      [orderId, staff.tenantId, staff.branchId],
    );
    if (!r.rows.length) throw new NotFoundException('Pedido no encontrado.');
    return {
      events: foldOrderHistory(
        r.rows.map((row) => ({ ...row, at: new Date(row.at).toISOString() })),
      ),
    };
  }
}
