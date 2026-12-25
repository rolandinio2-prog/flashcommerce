import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { DatabaseService } from '../core/database/database.service';
import type { StaffSessionPrincipal } from '../core/staff/staff.types';
import { DeliveryOpsService } from './delivery-ops.service';
import { requireUuid } from './delivery-helpers';

export type FleetShiftState = 'AVAILABLE' | 'ON_DELIVERY' | 'PAUSED' | 'OFF';

/**
 * E3 «Consola de flota» (Pencil fastpay-web W2 Ops: IrZHZ, fJUTc, Hu7av, JDIYN).
 * The admin sees every base (branch) of the fleet; a manager only their own branch; nobody else.
 * A driver's position is the last one of an open shift: off shift the fleet never sees where they are.
 */
@Injectable()
export class DeliveryFleetService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly deliveryOps: DeliveryOpsService,
  ) {}

  private scopeOf(staff: StaffSessionPrincipal): 'ALL' | 'BRANCH' {
    if (staff.role === 'ADMIN') return 'ALL';
    if (staff.role === 'MANAGER') return 'BRANCH';
    throw new ForbiddenException(
      'Solo el administrador o el encargado ven la flota.',
    );
  }

  async getFleet(staff: StaffSessionPrincipal) {
    const scope = this.scopeOf(staff);
    const onlyBranch = scope === 'BRANCH' ? staff.branchId : null;

    const bases = await this.databaseService.query<{
      id: string;
      code: string;
      name: string;
      latitude: string | null;
      longitude: string | null;
    }>(
      `select b.id::text, b.code, b.name,
              b.delivery_origin_latitude::text as latitude,
              b.delivery_origin_longitude::text as longitude
         from public.branches b
        where b.tenant_id = $1::uuid and b.status = 'ACTIVE'
          and ($2::uuid is null or b.id = $2::uuid)
        order by b.name, b.code`,
      [staff.tenantId, onlyBranch],
    );
    const baseIds = bases.rows.map((b) => b.id);

    const drivers = await this.databaseService.query<{
      id: string;
      display_name: string;
      base_codes: string[];
      shift_status: 'ACTIVE' | 'PAUSED' | null;
      shift_started_at: string | null;
      shift_paused_at: string | null;
      latitude: string | null;
      longitude: string | null;
      location_at: string | null;
      order_number: string | null;
      busy_elsewhere: boolean;
      last_end_reason: string | null;
      last_ended_at: string | null;
    }>(
      `select drv.id::text, drv.display_name,
              array_agg(distinct b.code order by b.code) as base_codes,
              s.status as shift_status,
              s.started_at::text as shift_started_at,
              s.paused_at::text as shift_paused_at,
              s.last_latitude::text as latitude,
              s.last_longitude::text as longitude,
              s.last_location_at::text as location_at,
              (select o.order_number::text
                 from public.delivery_assignments a
                 join public.deliveries dl on dl.id = a.delivery_id
                 join public.orders o on o.id = dl.order_id
                where a.driver_id = drv.id and a.status in ('ASSIGNED', 'ACCEPTED')
                order by a.assigned_at desc limit 1) as order_number,
              exists (select 1 from public.delivery_assignments a
                        join public.delivery_drivers other on other.id = a.driver_id
                       where other.person_id = drv.person_id and other.id <> drv.id
                         and a.status in ('ASSIGNED', 'ACCEPTED')) as busy_elsewhere,
              ls.end_reason as last_end_reason,
              ls.ended_at::text as last_ended_at
         from public.delivery_driver_branches db
         join public.delivery_drivers drv on drv.tenant_id = db.tenant_id and drv.id = db.driver_id
         join public.branches b on b.id = db.branch_id
         left join lateral (
           select x.status, x.started_at, x.paused_at, x.last_latitude, x.last_longitude, x.last_location_at
             from public.delivery_driver_shifts x
            where x.driver_id = drv.id and x.status <> 'ENDED'
            limit 1) s on true
         left join lateral (
           select x.end_reason, x.ended_at
             from public.delivery_driver_shifts x
            where x.driver_id = drv.id and x.status = 'ENDED'
              and x.ended_at > now() - interval '24 hours'
            order by x.ended_at desc limit 1) ls on true
        where db.tenant_id = $1::uuid
          and db.branch_id = any($2::uuid[])
          and db.status = 'ENABLED'
          and drv.status = 'ACTIVE'
        group by drv.id, drv.display_name, drv.person_id, s.status, s.started_at, s.paused_at,
                 s.last_latitude, s.last_longitude, s.last_location_at, ls.end_reason, ls.ended_at
        order by drv.display_name, drv.id`,
      [staff.tenantId, baseIds],
    );

    const waiting = await this.databaseService.query<{
      id: string;
      order_number: string;
      branch_code: string;
      address_text: string | null;
      created_at: string;
    }>(
      `select d.id::text, o.order_number::text, b.code as branch_code,
              d.address_text, d.created_at::text
         from public.deliveries d
         join public.orders o on o.tenant_id = d.tenant_id and o.id = d.order_id
         join public.branches b on b.id = d.branch_id
        where d.tenant_id = $1::uuid
          and d.branch_id = any($2::uuid[])
          and d.status = 'WAITING_ASSIGNMENT'
          and d.carrier = 'FASTPAY'
        order by d.created_at asc, d.id asc
        limit 200`,
      [staff.tenantId, baseIds],
    );

    const iso = (v: string | null) => (v ? new Date(v).toISOString() : null);
    const num = (v: string | null) => (v === null ? null : Number(v));

    return {
      scope,
      bases: bases.rows.map((b) => ({
        code: b.code,
        name: b.name,
        latitude: num(b.latitude),
        longitude: num(b.longitude),
      })),
      drivers: drivers.rows.map((row) => {
        const state: FleetShiftState =
          row.order_number || row.busy_elsewhere
            ? 'ON_DELIVERY'
            : row.shift_status === 'ACTIVE'
              ? 'AVAILABLE'
              : row.shift_status === 'PAUSED'
                ? 'PAUSED'
                : 'OFF';
        const inShift = row.shift_status !== null;
        return {
          id: row.id,
          displayName: row.display_name,
          bases: row.base_codes,
          shift: {
            state,
            inShift,
            startedAt: iso(row.shift_started_at),
            pausedAt: iso(row.shift_paused_at),
            orderNumber: row.order_number,
            lastEndReason: inShift ? null : row.last_end_reason,
            lastEndedAt: inShift ? null : iso(row.last_ended_at),
          },
          position:
            inShift && row.latitude !== null && row.longitude !== null
              ? {
                  latitude: Number(row.latitude),
                  longitude: Number(row.longitude),
                  at: iso(row.location_at),
                }
              : null,
        };
      }),
      waiting: waiting.rows.map((row) => ({
        id: row.id,
        orderNumber: row.order_number,
        base: row.branch_code,
        address: row.address_text,
        createdAt: iso(row.created_at),
      })),
    };
  }

  /** Assigns a waiting delivery of any base in scope, through the same rules as Ops › Envíos. */
  async assign(
    staff: StaffSessionPrincipal,
    deliveryIdInput: unknown,
    driverId: unknown,
  ) {
    const scope = this.scopeOf(staff);
    const deliveryId = requireUuid(deliveryIdInput, 'deliveryId');
    const found = await this.databaseService.query<{ branch_code: string }>(
      `select b.code as branch_code
         from public.deliveries d
         join public.branches b on b.id = d.branch_id
        where d.tenant_id = $1::uuid and d.id = $2::uuid
          and ($3::uuid is null or d.branch_id = $3::uuid)
        limit 1`,
      [staff.tenantId, deliveryId, scope === 'BRANCH' ? staff.branchId : null],
    );
    const branchCode = found.rows[0]?.branch_code;
    if (!branchCode) throw new NotFoundException('Delivery not found');
    return this.deliveryOps.assignOperationalDelivery(
      deliveryId,
      staff.tenantCode,
      branchCode,
      driverId,
      undefined,
    );
  }
}
