import { Module } from '@nestjs/common';

import { CustomerRecoveryService } from '../commerce/order/customer-recovery.service';
import { OperationsModule } from '../core/operations/operations.module';
import { PushModule } from '../core/push/push.module';
import { OpsLiveController, PublicLiveController } from './live.controller';
import { LiveAuctionsService } from './live-auctions.service';
import { LiveFollowsService } from './live-follows.service';
import { LiveService } from './live.service';

/** R5a: FlashCommerce Live — live selling with featured products and a moderated chat. */
@Module({
  imports: [OperationsModule, PushModule],
  controllers: [OpsLiveController, PublicLiveController],
  providers: [
    LiveService,
    LiveAuctionsService,
    LiveFollowsService,
    CustomerRecoveryService,
  ],
})
export class LiveModule {}
