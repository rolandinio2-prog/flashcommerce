import {
  Body,
  Controller,
  Get,
  Header,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import {
  OperationPermission,
  OperationsAccess,
} from '../core/operations/operations-access';
import { OperationsModule } from '../core/operations/operations.module';
import type { StaffAuthenticatedRequest } from '../core/staff/staff.types';
import { StoreDeliveryService } from './store-delivery.service';

/** V6: Ops sends a delivery order with the store's own delivery and marks it delivered. */
@Controller('ops/store-delivery')
@OperationsAccess()
export class OpsStoreDeliveryController {
  constructor(private readonly service: StoreDeliveryService) {}

  @Post('orders/:orderId/send')
  @OperationPermission('orders.create')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  send(
    @Req() r: StaffAuthenticatedRequest,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() body: unknown,
  ) {
    return this.service.send(r.staff, orderId, body);
  }

  @Patch('orders/:orderId')
  @OperationPermission('orders.create')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  update(
    @Req() r: StaffAuthenticatedRequest,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() body: unknown,
  ) {
    return this.service.update(r.staff, orderId, body);
  }

  @Post('orders/:orderId/delivered')
  @OperationPermission('orders.create')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  delivered(
    @Req() r: StaffAuthenticatedRequest,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.service.delivered(r.staff, orderId);
  }
}

/** V6: what the customer's tracking shows when the store sends the order with its own delivery. */
@Controller('store-delivery')
export class PublicStoreDeliveryController {
  constructor(private readonly service: StoreDeliveryService) {}

  @Get('track/:trackingToken')
  @Header('Cache-Control', 'no-store')
  track(@Param('trackingToken', ParseUUIDPipe) token: string) {
    return this.service.forTracking(token);
  }
}

@Module({
  imports: [OperationsModule],
  controllers: [OpsStoreDeliveryController, PublicStoreDeliveryController],
  providers: [StoreDeliveryService],
})
export class StoreDeliveryModule {}
