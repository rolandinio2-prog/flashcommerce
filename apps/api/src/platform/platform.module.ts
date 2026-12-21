import { Module } from '@nestjs/common';

import { StaffModule } from '../core/staff/staff.module';
import { VideosModule } from '../videos/videos.module';
import { PlatformAuthService } from './platform-auth.service';
import { DriverPayoutAccountService } from '../delivery/driver-payout-account.service';
import { PlatformBillingController } from './platform-billing.controller';
import { PlatformBillingService } from './platform-billing.service';
import { StorefrontHostController } from './custom-domains.controller';
import { CustomDomainsService } from './custom-domains.service';
import { PlatformCommissionsService } from './platform-commissions.service';
import { PlatformController } from './platform.controller';
import { PlatformPlansService } from './platform-plans.service';
import { PlatformSessionGuard } from './platform-session.guard';
import { PlatformTenantsService } from './platform-tenants.service';

/** FlashCommerce Cloud platform console: onboarding and products (R4a), subscriptions (R4b). */
import {
  PlatformPayoutsController,
  PlatformVerificationsController,
} from './platform-payouts.controller';
import { PayoutVerificationService } from '../payments/settlements/payout-verification.service';
import { Mailer } from '../signup/mailer';
import { PlatformPayoutsService } from './platform-payouts.service';
import { PlatformReconciliationService } from './platform-reconciliation.service';
import { PlatformAssistantController } from './platform-assistant.controller';
import { PlatformAssistantService } from './platform-assistant.service';

@Module({
  imports: [StaffModule, VideosModule],
  controllers: [
    PlatformController,
    PlatformBillingController,
    PlatformPayoutsController,
    PlatformVerificationsController,
    StorefrontHostController,
    PlatformAssistantController,
  ],
  providers: [
    PlatformAuthService,
    PlatformTenantsService,
    PlatformBillingService,
    PlatformCommissionsService,
    PlatformPayoutsService,
    PayoutVerificationService,
    DriverPayoutAccountService,
    Mailer,
    PlatformReconciliationService,
    PlatformPlansService,
    CustomDomainsService,
    PlatformSessionGuard,
    PlatformAssistantService,
  ],
})
export class PlatformModule {}
