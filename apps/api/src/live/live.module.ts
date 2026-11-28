import { Module } from '@nestjs/common';

import { CustomerRecoveryService } from '../commerce/order/customer-recovery.service';
import { OperationsModule } from '../core/operations/operations.module';
import { OpsLiveController, PublicLiveController } from './live.controller';
import { LiveAuctionsService } from './live-auctions.service';
import { LiveService } from './live.service';

/** R5a: FlashCommerce Live — live selling with featured products and a moderated chat. */
@Module({
  imports: [OperationsModule],
  controllers: [OpsLiveController, PublicLiveController],
  providers: [LiveService, LiveAuctionsService, CustomerRecoveryService],
})
export class LiveModule {}
