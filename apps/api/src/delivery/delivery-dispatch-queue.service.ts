import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { DatabaseService } from '../core/database/database.service';

// Read candidates in age order. The existing dispatcher revalidates the bundle
// and takes its usual driver-branch lock before creating any assignment.
export const WAITING_DELIVERY_CANDIDATES_SQL = `
  select d.id, d.tenant_id, d.branch_id, d.order_id, o.order_number
  from public.deliveries d
  join public.orders o on o.tenant_id=d.tenant_id and o.branch_id=d.branch_id and o.id=d.order_id
  join public.tenants t on t.id=d.tenant_id and t.status='ACTIVE'
  join public.branches b on b.tenant_id=d.tenant_id and b.id=d.branch_id and b.status='ACTIVE'
  where d.status='WAITING_ASSIGNMENT' and o.order_type='DELIVERY' and o.status='READY'
    and d.carrier='FASTPAY' -- E4: not one a contracted fleet is carrying
    and public.flashdelivery_bundle_dispatchable_v1(d.tenant_id,d.branch_id,d.id)
    and not exists (
      select 1 from public.delivery_assignments a
      where a.tenant_id=d.tenant_id and a.branch_id=d.branch_id and a.delivery_id=d.id
        and a.status in ('ASSIGNED','ACCEPTED')
    )
    and exists (
      select 1 from public.delivery_driver_branches db
      join public.delivery_drivers drv on drv.tenant_id=db.tenant_id and drv.id=db.driver_id
      where db.tenant_id=d.tenant_id and db.branch_id=d.branch_id
        and db.status='ENABLED' and drv.status='ACTIVE'
        -- E2: only a driver in shift, not paused and free in every fleet.
        and public.delivery_driver_available_v1(drv.id)
    )
  order by d.created_at, d.id
  limit 20
  for update of d skip locked
`;

/** How long a paid order that is ready waits for another one to the same door that nobody has paid. */
export const UNPAID_ADDITIONAL_MINUTES = 10;

// The first order leaves without it. If it is paid later, it gets its own delivery (trigger on orders).
// Skip locked: a payment in progress holds its row, and it is not an unpaid order any more.
export const RELEASE_UNPAID_ADDITIONAL_SQL = `
  with late as (
    select m.id
      from public.delivery_order_memberships m
      join public.deliveries d on d.tenant_id=m.tenant_id and d.branch_id=m.branch_id and d.id=m.delivery_id
     where m.role='ADDITIONAL' and m.membership_status='PENDING'
       and m.joined_at < now() - make_interval(mins => ${UNPAID_ADDITIONAL_MINUTES})
       and d.status in ('CREATED','WAITING_ASSIGNMENT')
       and not exists (
         select 1 from public.delivery_order_memberships paid
         join public.orders o on o.id=paid.order_id
         where paid.delivery_id=d.id and paid.membership_status='ACTIVE' and o.status<>'READY'
       )
     order by m.joined_at
     limit 20
     for update of d, m skip locked
  )
  update public.delivery_order_memberships m
     set membership_status='RELEASED', released_at=now(), release_reason='PAYMENT_NOT_MADE', updated_at=now()
    from late where m.id=late.id
`;

type WaitingDelivery = {
  id: string;
  tenant_id: string;
  branch_id: string;
  order_id: string;
  order_number: string;
};

@Injectable()
export class DeliveryDispatchQueueService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(DeliveryDispatchQueueService.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<void> | undefined;
  private stopped = false;
  private paused = false;

  constructor(private readonly databaseService: DatabaseService) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      void this.runOnce();
    }, 5_000);
    this.timer.unref();
    void this.runOnce();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  runOnce(): Promise<void> {
    if (this.stopped || this.paused) return Promise.resolve();
    if (this.running) return this.running;
    const work = this.drain()
      .catch(() => {
        // Do not retry a failed/uncertain transaction automatically. The process
        // must be inspected and restarted before this worker can resume.
        this.paused = true;
        if (this.timer) clearInterval(this.timer);
        this.logger.error(
          'DELIVERY_DISPATCH_QUEUE_PAUSED: transaction failed; review required before restart',
        );
      })
      .finally(() => {
        this.running = undefined;
      });
    this.running = work;
    return work;
  }

  private async drain(): Promise<void> {
    await this.databaseService.withTransaction(async (client) => {
      await client.query("set local lock_timeout='2s'");
      await client.query("set local statement_timeout='5s'");
      const lock = await client.query<{ acquired: boolean }>(
        "select pg_try_advisory_xact_lock(hashtext('flashdelivery_waiting_queue_v1')) as acquired",
      );
      if (!lock.rows[0]?.acquired || this.stopped) return;
      await client.query(RELEASE_UNPAID_ADDITIONAL_SQL);
      const candidates = await client.query<WaitingDelivery>(
        WAITING_DELIVERY_CANDIDATES_SQL,
      );
      for (const delivery of candidates.rows) {
        if (this.stopped) break;
        await client.query(
          `select public.flashdelivery_attempt_auto_dispatch_v1($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::bigint,$6::text)`,
          [
            delivery.tenant_id,
            delivery.branch_id,
            delivery.id,
            delivery.order_id,
            delivery.order_number,
            'WAITING_QUEUE',
          ],
        );
      }
    });
  }
}
