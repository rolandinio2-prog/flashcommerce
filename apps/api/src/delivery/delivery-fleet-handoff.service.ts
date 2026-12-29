import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';

import { DatabaseService } from '../core/database/database.service';
import { DeliveryCheckoutService } from './delivery-checkout.service';
import type { TariffZone } from './delivery-fleet-contract.service';

/** E4 «propias primero»: the store's own drivers get this long before the delivery passes to the fleet. */
export const FLEET_HANDOFF_AFTER_MINUTES = 3;

// QR-paid store deliveries still waiting (a store without FastPay drivers has carrier STORE until it sends one itself) (no own driver took them in time, or nobody is on shift), in a branch
// with an active contract whose tariff is the fleet's current one. Cash orders stay with the store until E5.
export const FLEET_HANDOFF_CANDIDATES_SQL = `
  select d.id::text, d.tenant_id::text, d.branch_id::text, d.order_id::text, o.order_number::text,
         d.recipient_name, d.recipient_phone, d.address_text, d.address_reference,
         gis.ST_Y(d.destination::gis.geometry)::float8 as latitude,
         gis.ST_X(d.destination::gis.geometry)::float8 as longitude,
         c.id::text as contract_id, c.fleet_tenant_id::text, c.tariff, c.courier_client_id::text,
         p.base_branch_id::text, st.name as store_name, sb.name as branch_name,
         sb.delivery_origin_address as pickup_address,
         d.collect_amount::text as collect_amount,
         sb.delivery_origin_latitude::float8 as pickup_latitude,
         sb.delivery_origin_longitude::float8 as pickup_longitude
    from public.deliveries d
    join public.orders o on o.tenant_id = d.tenant_id and o.id = d.order_id
    join public.tenants st on st.id = d.tenant_id
    join public.branches sb on sb.tenant_id = d.tenant_id and sb.id = d.branch_id
    join public.delivery_fleet_contracts c on c.store_branch_id = d.branch_id and c.status = 'ACTIVE'
    join public.delivery_fleet_profiles p on p.tenant_id = c.fleet_tenant_id and p.tariff_version = c.tariff_version
    join public.tenants ft on ft.id = c.fleet_tenant_id and ft.status = 'ACTIVE'
   where d.status in ('CREATED', 'WAITING_ASSIGNMENT') and d.carrier in ('FASTPAY', 'STORE') and d.store_sent_at is null
     and d.fleet_delivery_id is null and d.source_delivery_id is null and d.fleet_handoff_error is null
     and o.order_type = 'DELIVERY' and o.status = 'READY'
     -- Every order of the delivery leaves together.
     and not exists (select 1 from public.delivery_order_memberships m
                       join public.orders mo on mo.tenant_id = m.tenant_id and mo.id = m.order_id
                      where m.tenant_id = d.tenant_id and m.delivery_id = d.id
                        and (m.membership_status = 'PENDING' or (m.membership_status = 'ACTIVE' and mo.status <> 'READY')))
     -- Paid with QR, or cash on delivery that the fleet's driver collects (E5).
     and ((d.collect_amount = 0 and o.payment_status = 'PAID')
          or (d.collect_amount > 0 and o.payment_status = 'AWAITING_CONFIRMATION'
              and exists (select 1 from public.order_payments op where op.order_id = o.id and op.method = 'CASH'
                            and op.provider = 'DRIVER_COD' and op.status = 'AWAITING_CONFIRMATION')))
     and exists (select 1 from public.tenant_products tp where tp.tenant_id = c.fleet_tenant_id
                   and tp.product = 'DELIVERY' and tp.status = 'ACTIVE')
     and not exists (select 1 from public.delivery_assignments a
                      where a.tenant_id = d.tenant_id and a.delivery_id = d.id and a.status in ('ASSIGNED', 'ACCEPTED'))
     and (o.updated_at < now() - make_interval(mins => ${FLEET_HANDOFF_AFTER_MINUTES})
          or not exists (select 1 from public.delivery_driver_branches db
                          join public.delivery_drivers drv on drv.tenant_id = db.tenant_id and drv.id = db.driver_id
                         where db.tenant_id = d.tenant_id and db.branch_id = d.branch_id
                           and db.status = 'ENABLED' and drv.status = 'ACTIVE'
                           and public.delivery_driver_available_v1(drv.id)))
   order by d.created_at, d.id
   limit 10
   for update of d skip locked
`;

type Candidate = {
  collect_amount: string;
  id: string;
  tenant_id: string;
  branch_id: string;
  order_id: string;
  order_number: string;
  recipient_name: string;
  recipient_phone: string;
  address_text: string;
  address_reference: string | null;
  latitude: number;
  longitude: number;
  contract_id: string;
  fleet_tenant_id: string;
  tariff: TariffZone[];
  courier_client_id: string | null;
  base_branch_id: string;
  store_name: string;
  branch_name: string;
  pickup_address: string | null;
  pickup_latitude: number | null;
  pickup_longitude: number | null;
};

/**
 * E4: passes store deliveries to the contracted fleet as a courier request in the fleet's tenant, so the
 * fleet's dispatch, driver app and POD handle it unchanged. Status comes back through a database trigger.
 */
@Injectable()
export class DeliveryFleetHandoffService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(DeliveryFleetHandoffService.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<void> | undefined;
  private stopped = false;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly deliveryCheckout: DeliveryCheckoutService,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.runOnce(), 15_000);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  runOnce(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (this.running) return this.running;
    this.running = this.drain()
      .catch((e: unknown) => {
        this.logger.error(
          `FLEET_HANDOFF_FAILED ${e instanceof Error ? e.message : 'unknown'}`,
        );
      })
      .finally(() => {
        this.running = undefined;
      });
    return this.running;
  }

  private async drain(): Promise<void> {
    await this.databaseService.withTransaction(async (client) => {
      await client.query("set local lock_timeout='2s'");
      await client.query("set local statement_timeout='10s'");
      const lock = await client.query<{ acquired: boolean }>(
        "select pg_try_advisory_xact_lock(hashtext('fastpay_fleet_handoff_v1')) as acquired",
      );
      if (!lock.rows[0]?.acquired || this.stopped) return;
      const candidates = await client.query<Candidate>(
        FLEET_HANDOFF_CANDIDATES_SQL,
      );
      for (const d of candidates.rows) {
        if (this.stopped) break;
        await client.query('savepoint fleet_handoff');
        try {
          await this.handOff(client, d);
          await client.query('release savepoint fleet_handoff');
        } catch (e) {
          await client.query('rollback to savepoint fleet_handoff');
          this.logger.error(
            `FLEET_HANDOFF_DELIVERY_FAILED ${d.id} ${e instanceof Error ? e.message : 'unknown'}`,
          );
          await client.query(
            `update public.deliveries set fleet_handoff_error = 'HANDOFF_FAILED' where id = $1::uuid`,
            [d.id],
          );
        }
      }
    });
  }

  private async handOff(
    client: Parameters<DeliveryCheckoutService['createDeliveryForOrder']>[0],
    d: Candidate,
  ) {
    const zone = await client.query<{
      id: string;
      code: string;
      name: string;
      distance_meters: number | null;
    }>(
      `select z.id::text, z.code, z.name,
              case when $5::float8 is null then null else round(gis.ST_Distance(
                gis.ST_SetSRID(gis.ST_MakePoint($6::float8, $5::float8), 4326)::gis.geography,
                gis.ST_SetSRID(gis.ST_MakePoint($4::float8, $3::float8), 4326)::gis.geography))::int end as distance_meters
         from public.delivery_zones z
        where z.tenant_id = $1::uuid and z.branch_id = $2::uuid and z.status = 'ACTIVE'
          and gis.ST_Covers(z.area, gis.ST_SetSRID(gis.ST_MakePoint($4::float8, $3::float8), 4326))
        order by z.priority, z.code, z.id limit 1`,
      [
        d.fleet_tenant_id,
        d.base_branch_id,
        d.latitude,
        d.longitude,
        d.pickup_latitude,
        d.pickup_longitude,
      ],
    );
    const z = zone.rows[0];
    const priced = z ? d.tariff.find((t) => t.code === z.code) : undefined;
    if (!z || !priced) {
      await client.query(
        `update public.deliveries set fleet_handoff_error = 'OUT_OF_FLEET_ZONE' where id = $1::uuid`,
        [d.id],
      );
      return;
    }

    const collect = Number(d.collect_amount ?? 0);
    const order = await client.query<{ id: string; order_number: string }>(
      `insert into public.orders (tenant_id, branch_id, order_type, status, payment_status, order_origin, currency,
                                  subtotal, discount_total, delivery_fee, total, customer_name, customer_phone, delivery_address, customer_notes)
       values ($1::uuid, $2::uuid, 'DELIVERY', 'CONFIRMED', $7, 'COURIER_REQUEST', 'BOB',
               $8::numeric, 0, 0, $8::numeric, $3, $4, $5, $6)
       returning id::text, order_number::text`,
      [
        d.fleet_tenant_id,
        d.base_branch_id,
        d.recipient_name,
        d.recipient_phone,
        d.address_text,
        `Pedido #${d.order_number} de ${d.store_name}`,
        collect > 0 ? 'AWAITING_CONFIRMATION' : 'NOT_REQUIRED',
        collect,
      ],
    );
    if (collect > 0) {
      // Cash on delivery: the fleet's driver collects it, as in a courier request (E5).
      await client.query(
        `insert into public.order_payments (tenant_id, branch_id, order_id, attempt_number, method, provider, status,
                amount, currency, external_reference, idempotency_key)
         values ($1::uuid, $2::uuid, $3::uuid, 1, 'CASH', 'DRIVER_COD', 'AWAITING_CONFIRMATION', $4::numeric, 'BOB', $5, $6)`,
        [
          d.fleet_tenant_id,
          d.base_branch_id,
          order.rows[0].id,
          collect,
          `COD-${order.rows[0].order_number}-1`,
          `fleet-cod:${d.id}`,
        ],
      );
    }
    const copy = await this.deliveryCheckout.createDeliveryForOrder(client, {
      tenantId: d.fleet_tenant_id,
      branchId: d.base_branch_id,
      orderId: order.rows[0].id,
      quote: {
        zoneId: z.id,
        zone: { code: z.code, name: z.name },
        deliveryFee: priced.fee,
        minimumOrder: 0,
        route: { distanceMeters: z.distance_meters ?? 0, durationSeconds: 0 },
        eta: { minMinutes: priced.etaMin, maxMinutes: priced.etaMax },
      },
      recipientName: d.recipient_name,
      recipientPhone: d.recipient_phone,
      addressText: d.address_text,
      addressReference: d.address_reference,
      latitude: d.latitude,
      longitude: d.longitude,
    });
    await client.query(
      `update public.deliveries
          set source_delivery_id = $2::uuid, courier_client_id = $3::uuid, pickup_name = $4, pickup_address = $5,
              pickup_latitude = $6, pickup_longitude = $7, package_description = $8, collect_amount = $9::numeric
        where id = $1::uuid`,
      [
        copy.id,
        d.id,
        d.courier_client_id,
        `${d.store_name}, ${d.branch_name}`.slice(0, 120),
        d.pickup_address,
        d.pickup_latitude,
        d.pickup_longitude,
        `Pedido #${d.order_number} de ${d.store_name}`.slice(0, 500),
        collect,
      ],
    );
    await client.query(
      `update public.deliveries
          set carrier = 'FLEET', fleet_contract_id = $2::uuid, fleet_delivery_id = $3::uuid,
              fleet_handoff_at = now(), updated_at = now()
        where id = $1::uuid`,
      [d.id, d.contract_id, copy.id],
    );
    // Ready for the fleet's dispatch (fires its auto-dispatch).
    await client.query(
      "update public.orders set status = 'READY' where tenant_id = $1::uuid and id = $2::uuid",
      [d.fleet_tenant_id, order.rows[0].id],
    );
  }
}
