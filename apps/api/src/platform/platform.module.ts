import { Module } from '@nestjs/common';

import { StaffModule } from '../core/staff/staff.module';
import { VideosModule } from '../videos/videos.module';
import { PlatformAuthService } from './platform-auth.service';
import { PlatformBillingController } from './platform-billing.controller';
import { PlatformBillingService } from './platform-billing.service';
import { StorefrontHostController } from './custom-domains.controller';
import { CustomDomainsService } from './custom-domains.service';
import { PlatformCommissionsService } from './platform-commissions.service';
import { PlatformController } from './platform.controller';
import { PlatformSessionGuard } from './platform-session.guard';
import { PlatformTenantsService } from './platform-tenants.service';

/** FlashCommerce Cloud platform console: onboarding and products (R4a), subscriptions (R4b). */
@Module({
  imports: [StaffModule, VideosModule],
  controllers: [
    PlatformController,
    PlatformBillingController,
    StorefrontHostController,
  ],
  providers: [
    PlatformAuthService,
    PlatformTenantsService,
    PlatformBillingService,
    PlatformCommissionsService,
    CustomDomainsService,
    PlatformSessionGuard,
  ],
})
export class PlatformModule {}
