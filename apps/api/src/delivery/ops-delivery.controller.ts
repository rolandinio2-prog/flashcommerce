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
  Post,
  Query,
} from '@nestjs/common';

import { DeliveryOpsService } from './delivery-ops.service';
import { DeliveryFleetService } from './delivery-fleet.service';
import { DeliveryProblemService } from './delivery-problem.service';
import { DeliveryRecoveryService } from './delivery-recovery.service';

@Controller('ops')
@OperationsAccess()
export class OpsDeliveryController {
  constructor(
    private readonly deliveryOps: DeliveryOpsService,
    private readonly fleet: DeliveryFleetService,
    private readonly problems: DeliveryProblemService,
    private readonly recovery: DeliveryRecoveryService,
  ) {}

  // T7b: what a driver reported with «Problema», with the order it is about.
  @Get('delivery-problems')
  @OperationPermission('delivery.read')
  getProblems(@Req() request: StaffAuthenticatedRequest) {
    return this.problems.listOpen(request.staff);
  }

  @Post('delivery-problems/:problemId/resolve')
  @OperationPermission('delivery.assign')
  resolveProblem(
    @Req() request: StaffAuthenticatedRequest,
    @Param('problemId') problemId: string,
  ) {
    return this.problems.resolve(request.staff, problemId);
  }

  // A delivery that left the store and cannot end by itself.
  @Post('deliveries/:deliveryId/unlock-code')
  @OperationPermission('delivery.recover')
  unlockCode(
    @Req() request: StaffAuthenticatedRequest,
    @Param('deliveryId') deliveryId: string,
  ) {
    return this.recovery.unlockCode(request.staff, deliveryId);
  }

  @Post('deliveries/:deliveryId/returned')
  @OperationPermission('delivery.recover')
  markReturned(
    @Req() request: StaffAuthenticatedRequest,
    @Param('deliveryId') deliveryId: string,
  ) {
    return this.recovery.markReturned(request.staff, deliveryId);
  }

  // E3 «Consola de flota»: admin sees every base, a manager only their branch.
  @Get('fleet')
  @OperationPermission('delivery.read')
  getFleet(@Req() request: StaffAuthenticatedRequest) {
    return this.fleet.getFleet(request.staff);
  }

  @Patch('fleet/deliveries/:deliveryId/assignment')
  @OperationPermission('delivery.assign')
  assignFromFleet(
    @Req() request: StaffAuthenticatedRequest,
    @Param('deliveryId') deliveryId: string,
    @Body() body?: { driverId?: unknown },
  ) {
    return this.fleet.assign(request.staff, deliveryId, body?.driverId);
  }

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
  assignOperationalDelivery(
    @Req() request: StaffAuthenticatedRequest,
    @Param('deliveryId')
    deliveryId: string,

    @Body()
    body?: {
      driverId?: unknown;
      expectedAssignmentId?: unknown;
    },
  ) {
    // M2: the new driver's push is queued by the delivery_assignments trigger (push_outbox).
    return this.deliveryOps.assignOperationalDelivery(
      deliveryId,
      request.staff.tenantCode,
      request.staff.branchCode,
      body?.driverId,
      body?.expectedAssignmentId,
    );
  }
}
