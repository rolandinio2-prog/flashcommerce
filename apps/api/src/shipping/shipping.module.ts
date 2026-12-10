import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';

import {
  OperationPermission,
  OperationsAccess,
} from '../core/operations/operations-access';
import { OperationsModule } from '../core/operations/operations.module';
import type { StaffAuthenticatedRequest } from '../core/staff/staff.types';
import { ShippingService } from './shipping.service';

const sendReceipt = (
  res: Response,
  r: { receipt_type: string; receipt: Buffer },
) => {
  res.setHeader('Content-Type', r.receipt_type);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.send(r.receipt);
};

/** V5: shipping to other cities, configured and dispatched from Ops. */
@Controller('ops/shipping')
@OperationsAccess()
export class OpsShippingController {
  constructor(private readonly shipping: ShippingService) {}

  @Get('settings')
  @OperationPermission('configuration.read')
  settings(@Req() r: StaffAuthenticatedRequest) {
    return this.shipping.settings(r.staff);
  }

  @Patch('settings')
  @OperationPermission('configuration.write')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  save(@Req() r: StaffAuthenticatedRequest, @Body() body: unknown) {
    return this.shipping.saveSettings(r.staff, body);
  }

  @Get('orders/:orderId')
  @OperationPermission('orders.read')
  order(
    @Req() r: StaffAuthenticatedRequest,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.shipping.forStaff(r.staff, orderId);
  }

  @Get('orders/:orderId/receipt')
  @OperationPermission('orders.read')
  async receipt(
    @Req() r: StaffAuthenticatedRequest,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Res() res: Response,
  ) {
    sendReceipt(res, await this.shipping.receiptForStaff(r.staff, orderId));
  }

  /** Raw image body (the receipt photo, resized in the browser); company and waybill as query. */
  @Post('orders/:orderId/shipped')
  @OperationPermission('orders.create')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  shipped(
    @Req() r: StaffAuthenticatedRequest & Request,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Headers('content-type') type: string | undefined,
    @Query('carrier') carrier: string | undefined,
    @Query('waybill') waybill: string | undefined,
  ) {
    return this.shipping.markShipped(
      r.staff,
      orderId,
      r.body,
      type,
      carrier,
      waybill,
    );
  }
}

/** V5: what the store and the order tracking show. */
@Controller('shipping')
export class PublicShippingController {
  constructor(private readonly shipping: ShippingService) {}

  @Get('options')
  @Header('Cache-Control', 'no-store')
  options(@Query('tenant') tenant?: string, @Query('branch') branch?: string) {
    return this.shipping.publicOptions(tenant, branch);
  }

  @Get('track/:trackingToken')
  @Header('Cache-Control', 'no-store')
  track(@Param('trackingToken', ParseUUIDPipe) token: string) {
    return this.shipping.forTracking(token);
  }

  @Get('track/:trackingToken/receipt')
  async receipt(
    @Param('trackingToken', ParseUUIDPipe) token: string,
    @Res() res: Response,
  ) {
    sendReceipt(res, await this.shipping.receiptForTracking(token));
  }

  /** A live hold chooses pickup or shipping before paying. */
  @Post('track/:trackingToken/choice')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  choose(
    @Param('trackingToken', ParseUUIDPipe) token: string,
    @Body() body: unknown,
  ) {
    return this.shipping.chooseForPendingOrder(token, body);
  }
}

@Module({
  imports: [OperationsModule],
  controllers: [OpsShippingController, PublicShippingController],
  providers: [ShippingService],
  exports: [ShippingService],
})
export class ShippingModule {}
