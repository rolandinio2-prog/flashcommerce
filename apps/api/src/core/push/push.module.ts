import { Module } from '@nestjs/common';

import { PushOutboxService } from './push-outbox.service';
import { PushService } from './push.service';

/** M2: push for the driver app now, the customer app later. */
@Module({
  providers: [PushService, PushOutboxService],
  exports: [PushService],
})
export class PushModule {}
