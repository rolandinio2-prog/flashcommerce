import { Body, Controller, Get, Param, Post, Put, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import {
  OperationsAccess,
  OperationPermission,
} from '../../core/operations/operations-access';
import type { StaffAuthenticatedRequest } from '../../core/staff/staff.types';
import { SellerPlanService } from './seller-plan.service';

/** A4 «Mi plan»: plan, plan change and one month paid with a FastPay QR. */
@Controller('ops/plan')
@OperationsAccess()
export class SellerPlanController {
  constructor(private readonly plan: SellerPlanService) {}

  @Get()
  @OperationPermission('configuration.read')
  get(@Req() r: StaffAuthenticatedRequest) {
    return this.plan.get(r.staff);
  }

  @Put()
  @OperationPermission('configuration.write')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  change(@Req() r: StaffAuthenticatedRequest, @Body() body: unknown) {
    return this.plan.changePlan(r.staff, body);
  }

  @Post('payments')
  @OperationPermission('configuration.write')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  pay(@Req() r: StaffAuthenticatedRequest, @Body() body: unknown) {
    return this.plan.createPayment(r.staff, body);
  }

  @Get('payments/:id')
  @OperationPermission('configuration.read')
  payment(@Req() r: StaffAuthenticatedRequest, @Param('id') id: string) {
    return this.plan.payment(r.staff, id);
  }

  /** Staging/local sandbox only (404 elsewhere). */
  @Post('payments/:id/simulate-paid')
  @OperationPermission('configuration.write')
  simulate(@Req() r: StaffAuthenticatedRequest, @Param('id') id: string) {
    return this.plan.simulatePaid(r.staff, id);
  }
}
