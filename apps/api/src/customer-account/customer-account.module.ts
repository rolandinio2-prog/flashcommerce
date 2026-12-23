import { Module } from '@nestjs/common';

import { CustomerRecoveryService } from '../commerce/order/customer-recovery.service';
import { Mailer } from '../signup/mailer';
import { AccountBrowserService } from './account-browser.service';
import { AccountDeletionController } from './account-deletion.controller';
import { AccountDeletionService } from './account-deletion.service';
import { CustomerAccountController } from './customer-account.controller';
import { CustomerOauthController } from './customer-oauth.controller';
import { CustomerSessionService } from './customer-session.service';
import { CustomerSignInController } from './customer-sign-in.controller';
import { OauthProviders } from './oauth-providers';
import { OauthSignInService } from './oauth-sign-in.service';
import { PhoneCodeSender } from './phone-code-sender';
import { PhoneCodeService } from './phone-code.service';
import { PhoneSignInService } from './phone-sign-in.service';
import { StoreAccountService } from './store-account.service';

@Module({
  controllers: [
    AccountDeletionController,
    CustomerAccountController,
    CustomerSignInController,
    CustomerOauthController,
  ],
  providers: [
    AccountBrowserService,
    AccountDeletionService,
    CustomerRecoveryService,
    CustomerSessionService,
    Mailer,
    OauthProviders,
    OauthSignInService,
    PhoneCodeSender,
    PhoneCodeService,
    PhoneSignInService,
    StoreAccountService,
  ],
  // PhoneCodeService and its sender also sign drivers in (FastPay Envíos E1).
  exports: [CustomerSessionService, PhoneCodeSender, PhoneCodeService],
})
export class CustomerAccountModule {}
