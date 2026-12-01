import {
  OperationsAccess,
  OperationPermission,
} from '../core/operations/operations-access';
import type { StaffAuthenticatedRequest } from '../core/staff/staff.types';
import {
  Body,
  Controller,
  Req,
  Get,
  Param,
  Patch,
  Query,
} from '@nestjs/common';

import { PushService } from '../core/push/push.service';
import { DeliveryOpsService } from './delivery-ops.service';

@Controller('ops')
@OperationsAccess()
export class OpsDeliveryController {
  constructor(
    private readonly deliveryOps: DeliveryOpsService,
    private readonly push: PushService,
  ) {}

  @Get('deliveries')
  @OperationPermission('delivery.read')
  getOperationalDeliveries(
    @Req() request: StaffAuthenticatedRequest,

    @Query('status')
    status?: string,
  ) {
    return this.deliveryOps.getOperationalDeliveries(
      request.staff.tenantCode,
      request.staff.branchCode,
      status,
    );
  }

  @Get('delivery-drivers')
  @OperationPermission('delivery.read')
  getOperationalDrivers(@Req() request: StaffAuthenticatedRequest) {
    return this.deliveryOps.getOperationalDrivers(
      request.staff.tenantCode,
      request.staff.branchCode,
    );
  }

  @Patch('deliveries/:deliveryId/assignment')
  @OperationPermission('delivery.assign')
  async assignOperationalDelivery(
    @Req() request: StaffAuthenticatedRequest,
    @Param('deliveryId')
    deliveryId: string,

    @Body()
    body?: {
      driverId?: unknown;
      expectedAssignmentId?: unknown;
    },
  ) {
    const result = await this.deliveryOps.assignOperationalDelivery(
      deliveryId,
      request.staff.tenantCode,
      request.staff.branchCode,
      body?.driverId,
      body?.expectedAssignmentId,
    );
    // M2: after the commit, tell the new driver (a retry of the same assignment sends nothing).
    if (result.changed) {
      this.push.notifyDriverAssigned(
        request.staff.tenantId,
        result.assignment.driver.id,
        result.delivery.id,
        result.branch.name ?? null,
      );
    }
    return result;
  }
}
