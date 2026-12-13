import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Param,
  Put,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';

import { sendPrivateImage } from '../payments/settlements/settlements.controller';
import { DriverAccessGuard } from './driver-access.guard';
import type { DriverAuthenticatedRequest } from './driver-access.guard';
import { DriverPayoutAccountService } from './driver-payout-account.service';

/** LQ4a: «Cuenta para depósitos» in the driver app. */
@Controller('driver/payout-account')
@UseGuards(DriverAccessGuard)
export class DriverPayoutAccountController {
  constructor(private readonly accounts: DriverPayoutAccountService) {}

  private who(r: DriverAuthenticatedRequest) {
    const id = r.driverAuth;
    if (!id) throw new UnauthorizedException('Invalid driver credentials');
    if (id.passwordChangeRequired)
      throw new ForbiddenException('Driver password change is required');
    return { tenantId: id.tenantId, driverId: id.driverId };
  }

  /** LQ4b «Mis ganancias». */
  @Get('earnings')
  @Header('Cache-Control', 'no-store')
  earnings(@Req() r: DriverAuthenticatedRequest) {
    return this.accounts.earnings(this.who(r));
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  get(@Req() r: DriverAuthenticatedRequest) {
    return this.accounts.get(this.who(r));
  }

  /** Raw image body (image/jpeg, image/png or image/webp), parsed in main.ts. Private. */
  @Post('documents')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  upload(
    @Req() r: DriverAuthenticatedRequest & { body?: unknown },
    @Headers('content-type') type: string | undefined,
  ) {
    return this.accounts.uploadDocument(this.who(r), r.body, type);
  }

  @Get('documents/:id')
  async document(
    @Req() r: DriverAuthenticatedRequest,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    sendPrivateImage(res, await this.accounts.readOwnDocument(this.who(r), id));
  }

  @Put()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  submit(@Req() r: DriverAuthenticatedRequest, @Body() body: unknown) {
    return this.accounts.submit(this.who(r), body);
  }
}
