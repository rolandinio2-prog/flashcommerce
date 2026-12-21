import { Module } from '@nestjs/common';

import { CatalogService } from '../commerce/catalog/catalog.service';
import { OrderTrackingService } from '../commerce/order/order-tracking.service';
import { OperationsModule } from '../core/operations/operations.module';
import { DeliveryModule } from '../delivery/delivery.module';
import {
  AssistantController,
  AssistantStatusController,
  OpsMessagesController,
} from './assistant.controller';
import { AssistantInboxService } from './assistant-inbox.service';
import { AssistantModel } from './assistant-model';
import { AssistantService } from './assistant.service';

/** Buyer chat assistant and the Ops «Mensajes» inbox (design/chat/PLAN.md). */
@Module({
  imports: [OperationsModule, DeliveryModule],
  controllers: [
    AssistantStatusController,
    AssistantController,
    OpsMessagesController,
  ],
  providers: [
    AssistantModel,
    AssistantService,
    AssistantInboxService,
    CatalogService,
    OrderTrackingService,
  ],
})
export class AssistantModule {}
