import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { PromotionsService } from './promotions.service';

/** Sends due promotions every 30 seconds, and right away after «Enviar ahora». One run at a time. */
@Injectable()
export class PromoDispatchService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(PromoDispatchService.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<void> | undefined;
  private again = false;
  private stopped = false;

  constructor(private readonly promotions: PromotionsService) {}

  onApplicationBootstrap(): void {
    if (!this.promotions.enabled) return;
    this.timer = setInterval(() => this.kick(), 30_000);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  kick(): void {
    if (this.stopped || !this.promotions.enabled) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = this.promotions
      .dispatch()
      .then(() => undefined)
      .catch((error: unknown) => {
        // The next tick retries; queued messages stay queued.
        this.logger.error(
          `Promotions dispatch failed: ${error instanceof Error ? error.name : 'unknown error'}`,
        );
      })
      .finally(() => {
        this.running = undefined;
        if (this.again) {
          this.again = false;
          this.kick();
        }
      });
  }
}
