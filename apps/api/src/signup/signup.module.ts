import { Module } from '@nestjs/common';

import { StaffModule } from '../core/staff/staff.module';
import { Mailer } from './mailer';
import { SignupController } from './signup.controller';
import { SignupService } from './signup.service';

@Module({
  imports: [StaffModule],
  controllers: [SignupController],
  providers: [SignupService, Mailer],
  exports: [SignupService],
})
export class SignupModule {}
