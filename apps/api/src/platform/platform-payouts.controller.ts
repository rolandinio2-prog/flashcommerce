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

import { DriverPayoutAccountService } from '../delivery/driver-payout-account.service';
import { PayoutVerificationService } from '../payments/settlements/payout-verification.service';
import { sendPrivateImage } from '../payments/settlements/settlements.controller';
import { PlatformPayoutsService } from './platform-payouts.service';
import { PlatformReconciliationService } from './platform-reconciliation.service';
import {
  PlatformSessionGuard,
  type PlatformRequest,
} from './platform-session.guard';

/** LQ2: «Depósitos» in the platform console, plus the settlement card of each business. */
@Controller('platform')
@UseGuards(PlatformSessionGuard)
export class PlatformPayoutsController {
  constructor(
    private readonly payouts: PlatformPayoutsService,
    private readonly reconciliation: PlatformReconciliationService,
    private readonly driverAccounts: DriverPayoutAccountService,
  ) {}

  /** LQ4a: a driver's CI photo, for the account review in «Depósitos». */
  @Get('drivers/:driverId/documents/:id')
  async driverDocument(
    @Param('driverId') driverId: string,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    sendPrivateImage(res, await this.driverAccounts.readDocument(id, driverId));
  }

  @Post('drivers/:driverId/bank-account/review')
  @HttpCode(200)
  reviewDriver(
    @Req() req: PlatformRequest,
    @Param('driverId') driverId: string,
    @Body()
    body: {
      decision?: unknown;
      field?: unknown;
      reason?: unknown;
      submittedAt?: unknown;
    },
  ) {
    return this.driverAccounts.review(req.platform!, driverId, body);
  }

  /** LQ3: «Conciliación» with the BCP statement. */
  @Get('reconciliation')
  @Header('Cache-Control', 'no-store')
  reconciliationDay(@Query('date') date?: string) {
    return this.reconciliation.day(date);
  }

  @Post('reconciliation/preview')
  @HttpCode(200)
  previewStatement(@Body() body: { text?: unknown; format?: unknown }) {
    return this.reconciliation.preview(body);
  }

  @Post('reconciliation/formats')
  @HttpCode(200)
  saveFormat(
    @Req() req: PlatformRequest,
    @Body() body: Record<string, unknown>,
  ) {
    return this.reconciliation.saveFormat(req.platform!, body);
  }

  @Post('reconciliation/statements')
  @HttpCode(200)
  loadStatement(
    @Req() req: PlatformRequest,
    @Body()
    body: {
      date?: unknown;
      fileName?: unknown;
      text?: unknown;
      formatId?: unknown;
    },
  ) {
    return this.reconciliation.loadStatement(req.platform!, body);
  }

  @Post('reconciliation/link')
  @HttpCode(200)
  link(
    @Req() req: PlatformRequest,
    @Body()
    body: {
      date?: unknown;
      kind?: unknown;
      id?: unknown;
      candidateId?: unknown;
    },
  ) {
    return this.reconciliation.link(req.platform!, body);
  }

  @Post('reconciliation/explain')
  @HttpCode(200)
  explain(
    @Req() req: PlatformRequest,
    @Body()
    body: {
      date?: unknown;
      kind?: unknown;
      id?: unknown;
      reason?: unknown;
      detail?: unknown;
    },
  ) {
    return this.reconciliation.explain(req.platform!, body);
  }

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
    @Body()
    body: { decision?: unknown; reason?: unknown; updatedAt?: unknown },
  ) {
    return this.payouts.reviewAccount(req.platform!, id, body);
  }

  @Get('tenants/:id/settlements')
  @Header('Cache-Control', 'no-store')
  tenantSummary(@Param('id') id: string) {
    return this.payouts.tenantSummary(id);
  }
}

/** A3 «Por verificar»: stores that sent their payout data, approve or ask for a correction. */
@Controller('platform/verifications')
@UseGuards(PlatformSessionGuard)
export class PlatformVerificationsController {
  constructor(private readonly verification: PayoutVerificationService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  queue() {
    return this.verification.queue();
  }

  @Get(':tenantId')
  @Header('Cache-Control', 'no-store')
  detail(@Param('tenantId') tenantId: string) {
    return this.verification.detail(tenantId);
  }

  @Get(':tenantId/documents/:id')
  async document(
    @Param('tenantId') tenantId: string,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    sendPrivateImage(res, await this.verification.readDocument(id, tenantId));
  }

  @Post(':tenantId/approve')
  @HttpCode(200)
  approve(
    @Req() req: PlatformRequest,
    @Param('tenantId') tenantId: string,
    @Body() body: { accountUpdatedAt?: unknown },
  ) {
    return this.verification.approve(req.platform!, tenantId, body);
  }

  @Post(':tenantId/correction')
  @HttpCode(200)
  correction(
    @Req() req: PlatformRequest,
    @Param('tenantId') tenantId: string,
    @Body() body: { field?: unknown; reason?: unknown },
  ) {
    return this.verification.requestCorrection(req.platform!, tenantId, body);
  }
}
