import { Module } from '@nestjs/common';

import { CustomerRecoveryService } from '../commerce/order/customer-recovery.service';
import { OperationsModule } from '../core/operations/operations.module';
import { PushModule } from '../core/push/push.module';
import {
  OpsLiveController,
  PublicLiveController,
  YoutubeCallbackController,
} from './live.controller';
import { LiveAuctionsService } from './live-auctions.service';
import { LiveFollowsService } from './live-follows.service';
import { LiveHoldsService } from './live-holds.service';
import { LiveYoutubeService } from './live-youtube.service';
import { LiveService } from './live.service';

/** R5a: FlashCommerce Live — live selling with featured products and a moderated chat. */
@Module({
  imports: [OperationsModule, PushModule],
  // The callback is registered first so «ops/live/youtube/callback» is not taken by an Ops route.
  controllers: [
    YoutubeCallbackController,
    OpsLiveController,
    PublicLiveController,
  ],
  providers: [
    LiveService,
    LiveAuctionsService,
    LiveFollowsService,
    LiveHoldsService,
    LiveYoutubeService,
    CustomerRecoveryService,
  ],
})
export class LiveModule {}
