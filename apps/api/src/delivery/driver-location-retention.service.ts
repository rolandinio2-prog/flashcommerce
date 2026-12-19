import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { DatabaseService } from '../core/database/database.service';

/** Promised in the privacy policy («Ubicación»): change that text too if this changes. */
export const DRIVER_LOCATION_RETENTION_DAYS = 90;
export const DRIVER_LOCATION_DELETE_BATCH = 5_000;

/** Deletes the drivers' GPS samples once they are older than the retention period. */
@Injectable()
export class DriverLocationRetentionService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(DriverLocationRetentionService.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private firstRun: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | undefined;
  private stopped = false;

  constructor(private readonly databaseService: DatabaseService) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.runOnce(), 60 * 60_000);
    this.timer.unref();
    this.firstRun = setTimeout(() => void this.runOnce(), 60_000);
    this.firstRun.unref();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    if (this.firstRun) clearTimeout(this.firstRun);
    await this.running;
  }

  runOnce(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (this.running) return this.running;
    const work = this.deleteExpired()
      .catch((error: unknown) => {
        // Idempotent: the next run continues where this one stopped.
        this.logger.error(
          `DRIVER_LOCATION_RETENTION_FAILED: ${error instanceof Error ? error.message : 'unknown'}`,
        );
      })
      .finally(() => {
        this.running = undefined;
      });
    this.running = work;
    return work;
  }

  private async deleteExpired(): Promise<void> {
    let total = 0;
    let deleted: number;
    do {
      deleted = await this.deleteBatch();
      total += deleted;
    } while (deleted === DRIVER_LOCATION_DELETE_BATCH && !this.stopped);
    if (total > 0) this.logger.log(`DRIVER_LOCATIONS_DELETED rows=${total}`);
  }

  /** One short transaction per batch, so drivers keep sending their position meanwhile. */
  private deleteBatch(): Promise<number> {
    return this.databaseService.withTransaction(async (client) => {
      await client.query("set local lock_timeout='2s'");
      await client.query("set local statement_timeout='30s'");
      const lock = await client.query<{ acquired: boolean }>(
        "select pg_try_advisory_xact_lock(hashtext('driver_location_retention_v1')) as acquired",
      );
      if (!lock.rows[0]?.acquired) return 0;
      const result = await client.query(
        `delete from public.delivery_driver_locations
         where id in (
           select id from public.delivery_driver_locations
           where received_at < now() - make_interval(days => $1::int)
           order by received_at
           limit $2::int
         )`,
        [DRIVER_LOCATION_RETENTION_DAYS, DRIVER_LOCATION_DELETE_BATCH],
      );
      return result.rowCount ?? 0;
    });
  }
}
