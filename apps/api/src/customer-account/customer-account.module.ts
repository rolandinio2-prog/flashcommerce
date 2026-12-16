import { Module } from '@nestjs/common';

import { CustomerRecoveryService } from '../commerce/order/customer-recovery.service';
import { Mailer } from '../signup/mailer';
import { CustomerAccountController } from './customer-account.controller';
import { CustomerSessionService } from './customer-session.service';
import { CustomerSignInController } from './customer-sign-in.controller';
import { PhoneCodeSender } from './phone-code-sender';
import { PhoneCodeService } from './phone-code.service';
import { PhoneSignInService } from './phone-sign-in.service';
import { StoreAccountService } from './store-account.service';

@Module({
  controllers: [CustomerAccountController, CustomerSignInController],
  providers: [
    CustomerRecoveryService,
    CustomerSessionService,
    Mailer,
    PhoneCodeSender,
    PhoneCodeService,
    PhoneSignInService,
    StoreAccountService,
  ],
  exports: [CustomerSessionService],
})
export class CustomerAccountModule {}
