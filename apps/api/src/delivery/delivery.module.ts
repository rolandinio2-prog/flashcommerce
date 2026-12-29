import { OperationsModule } from '../core/operations/operations.module';
import { Module } from '@nestjs/common';

import { CustomerAccountModule } from '../customer-account/customer-account.module';
import { PaymentsModule } from '../payments/payments.module';
import { PushModule } from '../core/push/push.module';
import { DeliveryAddressService } from './delivery-address.service';
import { DeliveryController } from './delivery.controller';
import { DeliveryRoutingService } from './delivery-routing.service';
import { DeliveryCheckoutService } from './delivery-checkout.service';
import { CourierService } from './courier/courier.service';
import { CourierController } from './courier/courier.controller';
import { CourierSettlementService } from './courier/courier-settlement.service';
import { CourierSettlementController } from './courier/courier-settlement.controller';
import { CourierCashService } from './courier/courier-cash.service';
import { CourierCashController } from './courier/courier-cash.controller';
import { DeliveryProblemService } from './delivery-problem.service';
import { DeliveryRecoveryService } from './delivery-recovery.service';
import { DriverDeliveryService } from './driver-delivery.service';
import { DriverLocationRetentionService } from './driver-location-retention.service';
import { DriverShiftService } from './driver-shift.service';
import { DriverShiftWatchService } from './driver-shift-watch.service';
import { DeliveryOpsService } from './delivery-ops.service';
import { DeliveryFleetService } from './delivery-fleet.service';
import { DeliveryFleetContractService } from './delivery-fleet-contract.service';
import { DeliveryFleetContractController } from './delivery-fleet-contract.controller';
import { DeliveryFleetHandoffService } from './delivery-fleet-handoff.service';
import { StaffModule } from '../core/staff/staff.module';
import { DeliveryPublicTrackingService } from './delivery-public-tracking.service';
import { DeliveryDispatchQueueService } from './delivery-dispatch-queue.service';
import { DriverAccessGuard } from './driver-access.guard';
import { DriverAuthController } from './driver-auth.controller';
import { DriverAuthService } from './driver-auth.service';
import { DriverFleetController } from './driver-fleet.controller';
import { DriverFleetService } from './driver-fleet.service';
import { DriverPersonGuard } from './driver-person.guard';
import { GEOCODING_PROVIDER } from './geocoding-provider';
import { GEO_PROVIDER } from './geo-provider';
import { GoogleGeocodingProvider } from './google-geocoding.provider';
import { GoogleGeoProvider } from './google-geo.provider';
import { GoogleRoutingProvider } from './google-routing.provider';
import { GeoShadowEtaCalibrationService } from './geo-shadow-eta-calibration.service';
import { GeoShadowEtaOrchestratorService } from './geo-shadow-eta-orchestrator.service';
import { ValhallaRoutingProvider } from './valhalla-routing.provider';
import { ROUTING_PROVIDER } from './routing-provider';
import { DriverController } from './driver.controller';
import { DriverPayoutAccountController } from './driver-payout-account.controller';
import { DriverPayoutAccountService } from './driver-payout-account.service';
import { OpsAccessGuard } from './ops-access.guard';
import { OpsDeliveryController } from './ops-delivery.controller';
import { GeoProfileResolver } from './geo-profile-resolver.service';
import { GeoUsageMeterService } from './geo-usage-meter.service';

import { DeliveryMonitorController } from './delivery-monitor.controller';
import { DeliveryMonitorService } from './delivery-monitor.service';
import { DeliveryMonitorRealtimeSessionService } from './delivery-monitor-realtime-session.service';

@Module({
  imports: [
    CustomerAccountModule,
    OperationsModule,
    StaffModule,
    PaymentsModule,
    PushModule,
  ],

  controllers: [
    DeliveryFleetContractController,
    DeliveryMonitorController,
    DeliveryController,
    OpsDeliveryController,
    DriverController,
    DriverPayoutAccountController,
    DriverAuthController,
    DriverFleetController,
    CourierController,
    CourierSettlementController,
    CourierCashController,
  ],

  providers: [
    CourierService,
    CourierSettlementService,
    CourierCashService,
    DeliveryMonitorService,
    DeliveryMonitorRealtimeSessionService,
    GeoProfileResolver,
    DeliveryRoutingService,
    DeliveryCheckoutService,
    DriverDeliveryService,
    DeliveryProblemService,
    DeliveryRecoveryService,
    DriverLocationRetentionService,
    DriverShiftService,
    DriverShiftWatchService,
    DriverPayoutAccountService,
    DeliveryOpsService,
    DeliveryFleetService,
    DeliveryFleetContractService,
    DeliveryFleetHandoffService,
    DeliveryPublicTrackingService,
    DeliveryDispatchQueueService,
    DeliveryAddressService,
    GeoUsageMeterService,

    GoogleGeoProvider,
    {
      provide: GEO_PROVIDER,
      useExisting: GoogleGeoProvider,
    },

    GoogleRoutingProvider,
    ValhallaRoutingProvider,
    GeoShadowEtaCalibrationService,
    GeoShadowEtaOrchestratorService,
    {
      provide: ROUTING_PROVIDER,
      useExisting: GoogleRoutingProvider,
    },

    GoogleGeocodingProvider,
    {
      provide: GEOCODING_PROVIDER,
      useExisting: GoogleGeocodingProvider,
    },

    OpsAccessGuard,
    DriverAccessGuard,
    DriverAuthService,
    DriverFleetService,
    DriverPersonGuard,
  ],

  exports: [
    GeoProfileResolver,
    DeliveryRoutingService,
    DeliveryCheckoutService,
    DriverDeliveryService,
    DeliveryOpsService,
    DeliveryPublicTrackingService,
    GEO_PROVIDER,
    ROUTING_PROVIDER,
    GEOCODING_PROVIDER,
  ],
})
export class DeliveryModule {}
