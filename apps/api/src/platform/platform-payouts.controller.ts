import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';

import { PlatformPayoutsService } from './platform-payouts.service';
import {
  PlatformSessionGuard,
  type PlatformRequest,
} from './platform-session.guard';

/** LQ2: «Depósitos» in the platform console, plus the settlement card of each business. */
@Controller('platform')
@UseGuards(PlatformSessionGuard)
export class PlatformPayoutsController {
  constructor(private readonly payouts: PlatformPayoutsService) {}

  @Get('payouts')
  @Header('Cache-Control', 'no-store')
  overview(@Query('cutDate') cutDate?: string) {
    return this.payouts.overview(cutDate);
  }

  @Post('payouts/approve')
  @HttpCode(200)
  approve(@Req() req: PlatformRequest, @Body() body: { cutDate?: unknown }) {
    return this.payouts.approve(req.platform!, body);
  }

  @Get('payouts/:cutDate/file')
  async file(
    @Req() req: PlatformRequest,
    @Param('cutDate') cutDate: string,
    @Res() res: Response,
  ) {
    const csv = await this.payouts.file(req.platform!, cutDate);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="depositos-fastpay-${cutDate}.csv"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.send(csv);
  }

  @Post('payouts/paid')
  @HttpCode(200)
  paid(@Req() req: PlatformRequest, @Body() body: { cutDate?: unknown }) {
    return this.payouts.markPaid(req.platform!, body);
  }

  @Post('tenants/:id/bank-account/review')
  @HttpCode(200)
  review(
    @Req() req: PlatformRequest,
    @Param('id') id: string,
    @Body() body: { decision?: unknown; reason?: unknown },
  ) {
    return this.payouts.reviewAccount(req.platform!, id, body);
  }

  @Get('tenants/:id/settlements')
  @Header('Cache-Control', 'no-store')
  tenantSummary(@Param('id') id: string) {
    return this.payouts.tenantSummary(id);
  }
}
