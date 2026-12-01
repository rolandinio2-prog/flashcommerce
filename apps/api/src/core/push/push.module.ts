import { Module } from '@nestjs/common';

import { PushService } from './push.service';

/** M2: push for the driver app now, the customer app later. */
@Module({
  providers: [PushService],
  exports: [PushService],
})
export class PushModule {}
