import { BadRequestException, Injectable } from '@nestjs/common';

import { DatabaseService } from '../core/database/database.service';
import type { PlatformPrincipal } from './platform-auth.service';

/** V5 «Planes»: the plans a seller chooses in «Crear mi tienda» and the free trial days. */
@Injectable()
export class PlatformPlansService {
  constructor(private readonly db: DatabaseService) {}

  async get() {
    const [plans, settings] = await Promise.all([
      this.db.query<{
        code: string;
        name: string;
        description: string;
        products: string[];
        monthly_price: string;
        stores: string;
      }>(
        `select p.code, p.name, p.description, p.products, p.monthly_price::text,
                (select count(*) from public.seller_signups s join public.tenants t on t.id=s.tenant_id
                  where s.plan_code=p.code and s.status='CONFIRMED')::text as stores
           from public.platform_plans p order by p.sort`,
      ),
      this.db.query<{ trial_days: number }>(
        'select trial_days from public.platform_signup_settings',
      ),
    ]);
    return {
      currency: 'BOB',
      trialDays: settings.rows[0]?.trial_days ?? 30,
      plans: plans.rows.map((p) => ({
        code: p.code,
        name: p.name,
        description: p.description,
        products: p.products,
        monthlyPrice: Number(p.monthly_price),
        stores: Number(p.stores),
      })),
    };
  }

  /** New prices apply from each store's next payment; existing subscriptions keep their price. */
  async set(
    actor: PlatformPrincipal,
    input: { prices?: Record<string, unknown>; trialDays?: unknown },
  ) {
    const prices = input?.prices ?? {};
    const entries = Object.entries(prices);
    for (const [, v] of entries)
      if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 100000)
        throw new BadRequestException(
          'Cada plan necesita un precio mayor a 0.',
        );
    const trial = input?.trialDays;
    if (
      trial !== undefined &&
      (typeof trial !== 'number' ||
        !Number.isInteger(trial) ||
        trial < 0 ||
        trial > 90)
    )
      throw new BadRequestException('La prueba gratis va de 0 a 90 días.');
    await this.db.withTransaction(async (client) => {
      for (const [code, v] of entries) {
        const r = await client.query(
          'update public.platform_plans set monthly_price=$2, updated_at=now() where code=$1',
          [code, Math.round((v as number) * 100) / 100],
        );
        if (!r.rowCount)
          throw new BadRequestException(`Plan desconocido: ${code}.`);
      }
      if (trial !== undefined)
        await client.query(
          'update public.platform_signup_settings set trial_days=$1, updated_at=now()',
          [trial],
        );
      await client.query(
        `insert into public.platform_audit_events (actor_user_id, action, tenant_id, details)
         values ($1::uuid,'PLANS_UPDATED',null,$2::jsonb)`,
        [actor.userId, JSON.stringify({ prices, trialDays: trial })],
      );
    });
    return this.get();
  }
}
