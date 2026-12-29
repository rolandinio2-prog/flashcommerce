import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';

import { SellerPlanService } from './seller-plan.service';

/**
 * Plan payments are confirmed by asking the bank, and the payment screen only asks while it is open. This
 * asks every minute about the QR codes nobody is waiting for, so a payment made at the last moment (or
 * with the screen closed) still activates the plan.
 */
@Injectable()
export class PlanPaymentRecoveryService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(PlanPaymentRecoveryService.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<void> | undefined;
  private stopped = false;

  constructor(private readonly plans: SellerPlanService) {}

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
    const work = this.plans
      .recoverUnsettled()
      .then((paid) => {
        if (paid > 0) this.logger.log(`PLAN_PAYMENTS_RECOVERED count=${paid}`);
      })
      .catch((error: unknown) => {
        // The next tick retries: every row stays unsettled until the bank answers.
        this.logger.error(
          `PLAN_PAYMENT_RECOVERY_FAILED: ${error instanceof Error ? error.message : 'unknown'}`,
        );
      })
      .finally(() => {
        this.running = undefined;
      });
    this.running = work;
    return work;
  }
}
