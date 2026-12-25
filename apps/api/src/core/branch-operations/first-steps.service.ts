import { Injectable } from '@nestjs/common';

import { DatabaseService } from '../database/database.service';
import type { StaffSessionPrincipal } from '../staff/staff.types';

export type PaymentsStatus = 'NONE' | 'PENDING' | 'CORRECTION' | 'VERIFIED';

/**
 * A2 «Primeros pasos»: what a new store still has to do before selling, read from what it
 * already did (published design, available products, payout verification). Read only.
 */
@Injectable()
export class FirstStepsService {
  constructor(private readonly db: DatabaseService) {}

  async get(staff: StaffSessionPrincipal) {
    const r = await this.db.query<{
      payments_status: PaymentsStatus;
      personalized: boolean;
      products: number;
      plan_name: string | null;
      plan_price: string | null;
      paid_until: string | null;
      days_left: number | null;
      paid: boolean;
      kind: string | null;
    }>(
      `select t.payments_status,
              exists (select 1 from public.tenant_branding tb
                       where tb.tenant_id = t.id and tb.published_at is not null) as personalized,
              (select count(*)::int from public.branch_products bp
                 join public.products p on p.tenant_id = bp.tenant_id and p.id = bp.product_id and p.active
                where bp.tenant_id = t.id and bp.is_available) as products,
              pp.name as plan_name, pp.monthly_price::text as plan_price,
              ts.paid_until::text as paid_until,
              (ts.paid_until - (now() at time zone 'America/La_Paz')::date) as days_left,
              exists (select 1 from public.tenant_subscription_payments sp
                       where sp.tenant_id = t.id and sp.voided_at is null) as paid,
              ss.kind
         from public.tenants t
         left join public.seller_signups ss on ss.tenant_id = t.id and ss.status = 'CONFIRMED'
         left join public.platform_plans pp on pp.code = ss.plan_code
         left join public.tenant_subscriptions ts on ts.tenant_id = t.id
        where t.id = $1::uuid
        limit 1`,
      [staff.tenantId],
    );
    const row = r.rows[0];
    if (!row) return null;
    const personalized = row.personalized;
    const hasProducts = row.products > 0;
    const verified = row.payments_status === 'VERIFIED';
    const trial =
      // Once the store pays, it is no longer on the free trial.
      row.plan_name === null || row.paid
        ? null
        : {
            planName: row.plan_name,
            planPrice: row.plan_price,
            paidUntil: row.paid_until,
            daysLeft: Math.max(0, row.days_left ?? 0),
          };
    if (row.kind === 'FLEET')
      return this.fleet(staff, row.payments_status, trial);
    return {
      selfSignup: row.plan_name !== null,
      steps: {
        personalized,
        products: hasProducts,
        productCount: row.products,
        payments: row.payments_status,
        marketplace: verified && hasProducts,
      },
      done: [
        personalized,
        hasProducts,
        verified,
        verified && hasProducts,
      ].filter(Boolean).length,
      total: 4,
      trial,
    };
  }

  /** E6 «Primeros pasos» of a delivery company (Pencil N6aqz): base, zones, drivers, payouts. */
  private async fleet(
    staff: StaffSessionPrincipal,
    paymentsStatus: PaymentsStatus,
    trial: unknown,
  ) {
    const r = await this.db.query<{
      address: string | null;
      located: boolean;
      zones: number;
      min_fee: string | null;
      used: number;
      max_drivers: number | null;
    }>(
      `select b.delivery_origin_address as address,
              (b.delivery_origin_latitude is not null and b.delivery_origin_longitude is not null) as located,
              (select count(*)::int from public.delivery_zones z
                where z.tenant_id = b.tenant_id and z.branch_id = b.id and z.status = 'ACTIVE') as zones,
              (select min(z.delivery_fee)::text from public.delivery_zones z
                where z.tenant_id = b.tenant_id and z.branch_id = b.id and z.status = 'ACTIVE') as min_fee,
              room.used, room.max_drivers
         from public.delivery_fleet_profiles p
         join public.branches b on b.id = p.base_branch_id
         cross join lateral public.tenant_driver_room_v1(p.tenant_id) room
        where p.tenant_id = $1::uuid`,
      [staff.tenantId],
    );
    const x = r.rows[0];
    const base = !!x?.located;
    const zones = x?.zones ?? 0;
    const drivers = x?.used ?? 0;
    const verified = paymentsStatus === 'VERIFIED';
    return {
      selfSignup: true,
      kind: 'FLEET' as const,
      fleet: {
        base,
        baseAddress: x?.address ?? null,
        zones,
        minFee:
          x?.min_fee === null || x?.min_fee === undefined
            ? null
            : Number(x.min_fee),
        drivers,
        maxDrivers: x?.max_drivers ?? null,
        payments: paymentsStatus,
      },
      done: [base, zones > 0, drivers > 0, verified].filter(Boolean).length,
      total: 4,
      trial,
    };
  }
}
