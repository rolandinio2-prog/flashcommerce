import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Req,
  ForbiddenException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import { PushService } from '../core/push/push.service';
import { DriverDeliveryService } from './driver-delivery.service';
import { DriverAccessGuard } from './driver-access.guard';
import { DeliveryProblemService } from './delivery-problem.service';
import { DriverShiftService } from './driver-shift.service';
import type { DriverAuthenticatedRequest } from './driver-access.guard';

@Controller('driver')
@UseGuards(DriverAccessGuard)
export class DriverController {
  constructor(
    private readonly driverDeliveries: DriverDeliveryService,
    private readonly push: PushService,
    private readonly shifts: DriverShiftService,
    private readonly problems: DeliveryProblemService,
  ) {}

  /** «Problema»: tells the store what happened with an order the driver already carries. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('deliveries/:deliveryId/problem')
  reportProblem(
    @Param('deliveryId') deliveryId: string,
    @Body() body: { reason?: unknown } | undefined,
    @Req() request: DriverAuthenticatedRequest,
  ) {
    const identity = this.requireOperationalIdentity(request);
    return this.problems.report(
      identity.tenantId,
      identity.driverId,
      deliveryId,
      body?.reason,
    );
  }

  // E2 (design/envios/PLAN.md «E2, turnos»): the shift with the fleet of this credential.
  @Get('shift')
  getShift(@Req() request: DriverAuthenticatedRequest) {
    const identity = this.requireOperationalIdentity(request);
    return this.shifts.state(identity.tenantId, identity.driverId);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('shift/start')
  startShift(
    @Body() body: { location?: unknown } | undefined,
    @Req() request: DriverAuthenticatedRequest,
  ) {
    const identity = this.requireOperationalIdentity(request);
    return this.shifts.start(
      identity.tenantId,
      identity.driverId,
      body?.location,
    );
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('shift/pause')
  pauseShift(@Req() request: DriverAuthenticatedRequest) {
    const identity = this.requireOperationalIdentity(request);
    return this.shifts.pause(identity.tenantId, identity.driverId);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('shift/resume')
  resumeShift(@Req() request: DriverAuthenticatedRequest) {
    const identity = this.requireOperationalIdentity(request);
    return this.shifts.resume(identity.tenantId, identity.driverId);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('shift/end')
  endShift(@Req() request: DriverAuthenticatedRequest) {
    const identity = this.requireOperationalIdentity(request);
    return this.shifts.end(identity.tenantId, identity.driverId);
  }

  /** In shift without a delivery the app sends its position about once a minute; only the last is kept. */
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  @Post('shift/location')
  shiftLocation(
    @Body() body: unknown,
    @Req() request: DriverAuthenticatedRequest,
  ) {
    const identity = this.requireOperationalIdentity(request);
    return this.shifts.ping(identity.tenantId, identity.driverId, body);
  }

  // M2: the driver app registers its push token after sign-in and removes it on sign-out.
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('push-devices')
  registerPushDevice(
    @Body() body: { token?: unknown; platform?: unknown } | undefined,
    @Req() request: DriverAuthenticatedRequest,
  ) {
    const identity = this.requireIdentity(request);
    return this.push.registerDriverDevice(
      identity.tenantId,
      identity.driverId,
      body?.token,
      body?.platform,
    );
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Delete('push-devices')
  unregisterPushDevice(
    @Body() body: { token?: unknown } | undefined,
    @Req() request: DriverAuthenticatedRequest,
  ) {
    const identity = this.requireIdentity(request);
    return this.push.unregisterDriverDevice(
      identity.tenantId,
      identity.driverId,
      body?.token,
    );
  }

  // M2+: the app's "Avisos" screen (notices sent to this driver's phones).
  @Get('notices')
  getNotices(@Req() request: DriverAuthenticatedRequest) {
    const identity = this.requireIdentity(request);
    return this.push.driverNotices(identity.tenantId, identity.driverId);
  }

  @Get('me')
  async getAuthenticatedDriver(
    @Req()
    request: DriverAuthenticatedRequest,
  ) {
    const identity = this.requireIdentity(request);
    const profile = await this.driverDeliveries.getDriverProfile(
      identity.tenantId,
      identity.driverId,
    );

    return {
      authenticated: true,

      tenant: {
        id: identity.tenantId,
        code: identity.tenantCode,
        name: profile.tenantName,
      },

      driver: {
        id: identity.driverId,
        code: identity.driverCode,

        displayName: identity.displayName,

        phone: identity.phone,

        status: 'ACTIVE',
        passwordChangeRequired: identity.passwordChangeRequired,
        vehiclePlate: profile.vehiclePlate,
        branches: profile.branches,
      },

      credential: {
        expiresAt: identity.expiresAt,
      },
    };
  }

  @Get('deliveries/active')
  getActiveDeliveries(
    @Req()
    request: DriverAuthenticatedRequest,
  ) {
    const identity = this.requireOperationalIdentity(request);

    return this.driverDeliveries.getDriverActiveDeliveries(
      identity.tenantId,
      identity.driverId,
    );
  }
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('deliveries/:deliveryId/map-route')
  getDeliveryMapRoute(
    @Param('deliveryId')
    deliveryId: string,

    @Req()
    request: DriverAuthenticatedRequest,
  ) {
    const identity = this.requireOperationalIdentity(request);

    return this.driverDeliveries.getDriverDeliveryMapRoute(
      deliveryId,
      identity.tenantId,
      identity.driverId,
    );
  }
  @Patch('deliveries/:deliveryId/accept')
  acceptDelivery(
    @Param('deliveryId')
    deliveryId: string,

    @Req()
    request: DriverAuthenticatedRequest,
  ) {
    const identity = this.requireOperationalIdentity(request);

    return this.driverDeliveries.acceptDriverDelivery(
      deliveryId,
      identity.tenantId,
      identity.driverId,
      identity.driverCode,
    );
  }

  @Patch('deliveries/:deliveryId/pickup')
  pickupDelivery(
    @Param('deliveryId')
    deliveryId: string,

    @Req()
    request: DriverAuthenticatedRequest,
  ) {
    const identity = this.requireOperationalIdentity(request);

    return this.driverDeliveries.pickupDriverDelivery(
      deliveryId,
      identity.tenantId,
      identity.driverId,
      identity.driverCode,
    );
  }
  @Patch('deliveries/:deliveryId/en-route')
  startDeliveryRoute(
    @Param('deliveryId')
    deliveryId: string,

    @Req()
    request: DriverAuthenticatedRequest,
  ) {
    const identity = this.requireOperationalIdentity(request);

    return this.driverDeliveries.startDriverDelivery(
      deliveryId,
      identity.tenantId,
      identity.driverId,
      identity.driverCode,
    );
  }
  @Patch('deliveries/:deliveryId/arrive')
  arriveDelivery(
    @Param('deliveryId')
    deliveryId: string,

    @Req()
    request: DriverAuthenticatedRequest,
  ) {
    const identity = this.requireOperationalIdentity(request);

    return this.driverDeliveries.arriveDriverDelivery(
      deliveryId,
      identity.tenantId,
      identity.driverId,
      identity.driverCode,
    );
  }
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('deliveries/:deliveryId/location')
  recordLocation(
    @Param('deliveryId')
    deliveryId: string,

    @Body()
    body: {
      latitude?: unknown;
      longitude?: unknown;

      accuracyMeters?: unknown;
      headingDegrees?: unknown;
      speedMps?: unknown;

      capturedAt?: unknown;
    },

    @Req()
    request: DriverAuthenticatedRequest,
  ) {
    const identity = this.requireOperationalIdentity(request);

    return this.driverDeliveries.recordDriverLocation(
      deliveryId,
      identity.tenantId,
      identity.driverId,
      body,
    );
  }
  @Throttle({
    default: {
      limit: 10,
      ttl: 60_000,
    },
  })
  @Post('deliveries/:deliveryId/cash-collection')
  collectCash(
    @Param('deliveryId')
    deliveryId: string,

    @Headers('idempotency-key')
    idempotencyKey: string | undefined,

    @Body()
    body: {
      cashReceivedAmount?: unknown;
    },

    @Req()
    request: DriverAuthenticatedRequest,
  ) {
    const identity = this.requireOperationalIdentity(request);

    return this.driverDeliveries.collectDriverCodCash(
      deliveryId,
      identity.tenantId,
      identity.driverId,
      identity.driverCode,
      body?.cashReceivedAmount,
      idempotencyKey,
    );
  }
  @Patch('deliveries/:deliveryId/deliver')
  deliverDelivery(
    @Param('deliveryId')
    deliveryId: string,

    @Body()
    body: {
      pod?: unknown;
    },

    @Req()
    request: DriverAuthenticatedRequest,
  ) {
    const identity = this.requireOperationalIdentity(request);

    return this.driverDeliveries.deliverDriverDelivery(
      deliveryId,
      identity.tenantId,
      identity.driverId,
      identity.driverCode,
      body?.pod,
    );
  }
  private requireOperationalIdentity(request: DriverAuthenticatedRequest) {
    const identity = this.requireIdentity(request);

    if (identity.passwordChangeRequired) {
      throw new ForbiddenException('Driver password change is required');
    }

    return identity;
  }

  private requireIdentity(request: DriverAuthenticatedRequest) {
    const identity = request.driverAuth;

    if (!identity) {
      throw new UnauthorizedException('Invalid driver credentials');
    }

    return identity;
  }
}
