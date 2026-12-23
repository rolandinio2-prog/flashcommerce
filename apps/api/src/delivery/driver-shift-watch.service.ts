import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { DatabaseService } from '../core/database/database.service';
import { SHIFT_SIGNAL_TIMEOUT_MINUTES } from './driver-shift.service';

/**
 * E2: closes the shifts that sent no location for 15 minutes and have no delivery in progress, and the
 * shifts of a driver the fleet withdrew. The last position is cleared: out of shift the fleet does not see it.
 */
@Injectable()
export class DriverShiftWatchService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(DriverShiftWatchService.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<void> | undefined;
  private stopped = false;

  constructor(private readonly databaseService: DatabaseService) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.runOnce(), 60_000);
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
    const work = this.closeStale()
      .catch((error: unknown) => {
        // Idempotent: the next minute tries again.
        this.logger.error(
          `DRIVER_SHIFT_WATCH_FAILED: ${error instanceof Error ? error.message : 'unknown'}`,
        );
      })
      .finally(() => {
        this.running = undefined;
      });
    this.running = work;
    return work;
  }

  private closeStale(): Promise<void> {
    return this.databaseService.withTransaction(async (client) => {
      await client.query("set local lock_timeout='2s'");
      await client.query("set local statement_timeout='10s'");
      const lock = await client.query<{ acquired: boolean }>(
        "select pg_try_advisory_xact_lock(hashtext('driver_shift_watch_v1')) as acquired",
      );
      if (!lock.rows[0]?.acquired) return;
      const result = await client.query<{ end_reason: string }>(
        `update public.delivery_driver_shifts s
            set status = 'ENDED', ended_at = now(), paused_at = null,
                end_reason = case when d.status <> 'ACTIVE' then 'DRIVER_INACTIVE' else 'NO_SIGNAL' end,
                last_latitude = null, last_longitude = null, last_accuracy_meters = null
           from public.delivery_drivers d
          where d.id = s.driver_id and s.status <> 'ENDED'
            and (d.status <> 'ACTIVE'
                 or (s.last_seen_at < now() - make_interval(mins => $1::int)
                     and not exists (
                       select 1 from public.delivery_assignments a
                         join public.delivery_drivers mine on mine.id = a.driver_id
                        where mine.person_id = s.person_id and a.status in ('ASSIGNED', 'ACCEPTED'))))
          returning s.end_reason`,
        [SHIFT_SIGNAL_TIMEOUT_MINUTES],
      );
      if (result.rowCount)
        this.logger.log(`DRIVER_SHIFTS_CLOSED rows=${result.rowCount}`);
    });
  }
}
