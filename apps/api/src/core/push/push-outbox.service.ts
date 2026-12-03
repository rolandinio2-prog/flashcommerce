import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';

import { DatabaseService } from '../database/database.service';
import { pushProvider } from './push-provider';
import { PushService } from './push.service';

type OutboxRow = {
  id: string;
  kind: string;
  tenant_id: string;
  driver_id: string | null;
  delivery_id: string | null;
  order_id: string | null;
  order_status: string | null;
  branch_name: string | null;
};

/**
 * M2: sends the pushes queued by the delivery_assignments trigger (Ops and auto-dispatch alike).
 * Rows are claimed and marked in one short transaction and sent after it, so a slow or failing
 * provider never holds locks; a crash between the two loses at most that batch's notices.
 */
@Injectable()
export class PushOutboxService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(PushOutboxService.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<void> | undefined;
  private stopped = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly push: PushService,
  ) {}

  onApplicationBootstrap(): void {
    if (!pushProvider()) return;
    this.timer = setInterval(() => void this.runOnce(), 3_000);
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
      .catch((e: unknown) =>
        this.logger.warn(
          `Push outbox failed: ${e instanceof Error ? e.message : String(e)}`,
        ),
      )
      .finally(() => {
        this.running = undefined;
      });
    return this.running;
  }

  private async drain(): Promise<void> {
    const rows = await this.db.withTransaction(async (client) => {
      await client.query("set local statement_timeout='5s'");
      const claimed = await client.query<OutboxRow>(
        `with next as (
           select id from public.push_outbox
            where processed_at is null
            order by id limit 50
            for update skip locked)
         update public.push_outbox o set processed_at = now()
           from next where o.id = next.id
         returning o.id::text, o.kind, o.tenant_id::text, o.driver_id::text, o.delivery_id::text,
           o.order_id::text, o.order_status,
           (select b.name from public.branches b where b.id = o.branch_id) as branch_name`,
      );
      // Keep a week of history.
      await client.query(
        `delete from public.push_outbox where processed_at < now() - interval '7 days'`,
      );
      return claimed.rows;
    });
    for (const row of rows) {
      if (this.stopped) break;
      if (row.kind === 'ORDER_STATUS' && row.order_id && row.order_status) {
        // Etapa 4: the customer's phones that follow this order.
        await this.push.sendOrderStatus(row.order_id, row.order_status);
      } else if (row.driver_id && row.delivery_id) {
        await this.push.sendDriverAssigned(
          row.tenant_id,
          row.driver_id,
          row.delivery_id,
          row.branch_name,
        );
      }
    }
  }
}
