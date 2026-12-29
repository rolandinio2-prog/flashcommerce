import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';

import { VideosService } from '../videos/videos.service';
import { CustomDomainsService } from './custom-domains.service';
import { PlatformBillingService } from './platform-billing.service';
import { PlatformPlansService } from './platform-plans.service';
import {
  PlatformSessionGuard,
  type PlatformRequest,
} from './platform-session.guard';

/** R4b: product prices and each business's manual subscription (platform console). */
@Controller('platform')
@UseGuards(PlatformSessionGuard)
export class PlatformBillingController {
  constructor(
    private readonly billing: PlatformBillingService,
    private readonly videos: VideosService,
    private readonly domains: CustomDomainsService,
    private readonly plans: PlatformPlansService,
  ) {}

  /** V5: the plans of «Crear mi tienda» and the free trial days. */
  @Get('plans')
  getPlans() {
    return this.plans.get();
  }

  @Put('plans')
  setPlans(
    @Req() req: PlatformRequest,
    @Body() body: { prices?: Record<string, unknown>; trialDays?: unknown },
  ) {
    return this.plans.set(req.platform!, body);
  }

  /** Custom domains of a business. */
  @Get('tenants/:id/domains')
  listDomains(@Param('id') id: string) {
    return this.domains.list(id);
  }

  @Post('tenants/:id/domains')
  addDomain(
    @Req() req: PlatformRequest,
    @Param('id') id: string,
    @Body() body: { hostname?: unknown },
  ) {
    return this.domains.add(req.platform!, id, body);
  }

  @Post('tenants/:id/domains/:domainId/check')
  @HttpCode(200)
  checkDomain(@Param('id') id: string, @Param('domainId') domainId: string) {
    return this.domains.check(id, domainId);
  }

  @Delete('tenants/:id/domains/:domainId')
  removeDomain(
    @Req() req: PlatformRequest,
    @Param('id') id: string,
    @Param('domainId') domainId: string,
  ) {
    return this.domains.remove(req.platform!, id, domainId);
  }

  /** R5c: whether a business can use product videos, its limit and usage. */
  @Get('tenants/:id/videos')
  videoSettings(@Param('id') id: string) {
    return this.videos.platformSettings(id);
  }

  @Put('tenants/:id/videos')
  setVideoSettings(
    @Req() req: PlatformRequest,
    @Param('id') id: string,
    @Body() body: { enabled?: unknown; limit?: unknown },
  ) {
    return this.videos.setPlatformSettings(req.platform!.userId, id, body);
  }

  @Get('billing/prices')
  prices() {
    return this.billing.getPrices();
  }

  @Put('billing/prices')
  setPrices(
    @Req() req: PlatformRequest,
    @Body()
    body: {
      prices?: Record<string, unknown>;
      commissionRates?: Record<string, unknown>;
    },
  ) {
    return this.billing.setPrices(req.platform!, body);
  }

  /** Runs the overdue check now (it also runs hourly). Returns how many businesses were suspended. */
  @Post('billing/run-suspensions')
  @HttpCode(200)
  async run() {
    return { suspended: await this.billing.suspendOverdue() };
  }

  @Get('tenants/:id/subscription')
  subscription(@Param('id') id: string) {
    return this.billing.subscription(id);
  }

  @Put('tenants/:id/subscription')
  assign(
    @Req() req: PlatformRequest,
    @Param('id') id: string,
    @Body()
    body: {
      paidUntil?: unknown;
      monthlyPriceOverride?: unknown;
      notes?: unknown;
    },
  ) {
    return this.billing.assign(req.platform!, id, body);
  }

  @Delete('tenants/:id/subscription')
  exempt(@Req() req: PlatformRequest, @Param('id') id: string) {
    return this.billing.exempt(req.platform!, id);
  }

  @Post('tenants/:id/subscription/payments')
  pay(
    @Req() req: PlatformRequest,
    @Param('id') id: string,
    @Body()
    body: {
      months?: unknown;
      amount?: unknown;
      method?: unknown;
      reference?: unknown;
      requestId?: unknown;
    },
  ) {
    return this.billing.recordPayment(req.platform!, id, body);
  }

  /** R4e: current month estimate, closed statements and the business's commission overrides. */
  @Get('tenants/:id/commissions')
  commissions(@Param('id') id: string) {
    return this.billing.commissionOverview(id);
  }

  @Put('tenants/:id/commissions/overrides')
  commissionOverrides(
    @Req() req: PlatformRequest,
    @Param('id') id: string,
    @Body() body: { commerce?: unknown; live?: unknown },
  ) {
    return this.billing.setCommissionOverrides(req.platform!, id, body);
  }

  @Post('tenants/:id/commissions/:statementId/resolve')
  @HttpCode(200)
  resolveCommission(
    @Req() req: PlatformRequest,
    @Param('id') id: string,
    @Param('statementId') statementId: string,
    @Body()
    body: {
      action?: unknown;
      method?: unknown;
      reference?: unknown;
      reason?: unknown;
    },
  ) {
    return this.billing.resolveCommission(req.platform!, id, statementId, body);
  }

  @Post('tenants/:id/subscription/payments/:paymentId/void')
  @HttpCode(200)
  voidPayment(
    @Req() req: PlatformRequest,
    @Param('id') id: string,
    @Param('paymentId') paymentId: string,
    @Body() body: { reason?: unknown },
  ) {
    return this.billing.voidPayment(req.platform!, id, paymentId, body);
  }
}
