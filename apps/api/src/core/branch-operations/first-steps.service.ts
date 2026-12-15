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
                       where sp.tenant_id = t.id and sp.voided_at is null) as paid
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
      trial:
        // Once the store pays, it is no longer on the free trial.
        row.plan_name === null || row.paid
          ? null
          : {
              planName: row.plan_name,
              planPrice: row.plan_price,
              paidUntil: row.paid_until,
              daysLeft: Math.max(0, row.days_left ?? 0),
            },
    };
  }
}
