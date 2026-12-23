import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';

import { AppController } from './app.controller';
import { AppService } from './app.service';

import { DatabaseModule } from './core/database/database.module';
import { CatalogModule } from './commerce/catalog/catalog.module';
import { CartModule } from './commerce/cart/cart.module';
import { OrderModule } from './commerce/order/order.module';

import { TablesModule } from './dine-in/tables/tables.module';
import { ReservationsModule } from './dine-in/reservations/reservations.module';
import { PaymentsModule } from './payments/payments.module';
import { DeliveryModule } from './delivery/delivery.module';
import { StaffModule } from './core/staff/staff.module';
import { BranchOperationsModule } from './core/branch-operations/branch-operations.module';
import { PlatformModule } from './platform/platform.module';
import { LiveModule } from './live/live.module';
import { VideosModule } from './videos/videos.module';
import { SignupModule } from './signup/signup.module';

import { ClientIpThrottlerGuard } from './core/http/client-ip-throttler.guard';
import { CustomerAccountModule } from './customer-account/customer-account.module';
import { PromotionsModule } from './promotions/promotions.module';
import { AssistantModule } from './assistant/assistant.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),

    ThrottlerModule.forRoot({
      throttlers: [
        {
          name: 'default',
          ttl: 60_000,
          limit: 120,
          blockDuration: 60_000,
        },
      ],
      // The e2e suite signs in many times from one IP. Honoured locally and in staging (which runs
      // with NODE_ENV=production but declares FLASH_DEPLOYMENT=staging); never in production.
      skipIf: () =>
        process.env.FLASH_E2E_NO_THROTTLE === '1' &&
        (process.env.NODE_ENV !== 'production' ||
          process.env.FLASH_DEPLOYMENT === 'staging'),
    }),

    DatabaseModule,
    CatalogModule,
    CartModule,
    OrderModule,
    TablesModule,
    ReservationsModule,
    PaymentsModule,
    DeliveryModule,
    StaffModule,
    BranchOperationsModule,
    PlatformModule,
    LiveModule,
    VideosModule,
    SignupModule,
    CustomerAccountModule,
    PromotionsModule,
    AssistantModule,
  ],

  controllers: [AppController],

  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ClientIpThrottlerGuard,
    },
  ],
})
export class AppModule {}
