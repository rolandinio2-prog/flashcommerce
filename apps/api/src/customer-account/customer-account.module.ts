import { Module } from '@nestjs/common';

import { CustomerAccountController } from './customer-account.controller';
import { CustomerSessionService } from './customer-session.service';

@Module({
  controllers: [CustomerAccountController],
  providers: [CustomerSessionService],
  exports: [CustomerSessionService],
})
export class CustomerAccountModule {}
