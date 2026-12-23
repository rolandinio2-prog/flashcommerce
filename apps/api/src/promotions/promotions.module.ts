import { Module } from '@nestjs/common';
import { CustomerAccountModule } from '../customer-account/customer-account.module';
import { StaffModule } from '../core/staff/staff.module';
import { PromoDispatchService } from './promo-dispatch.service';
import { PromoSender } from './promo-sender';
import {
  PromotionsController,
  StaffPromotionsController,
} from './promotions.controller';
import { PromotionsService } from './promotions.service';

@Module({
  imports: [CustomerAccountModule, StaffModule],
  controllers: [StaffPromotionsController, PromotionsController],
  providers: [PromoSender, PromotionsService, PromoDispatchService],
  exports: [PromotionsService],
})
export class PromotionsModule {}
