import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

import { clientIpKey } from './client-ip';

/** Counts requests per visitor. `req.ip` is the real address thanks to TRUSTED_PROXIES (main.ts). */
@Injectable()
export class ClientIpThrottlerGuard extends ThrottlerGuard {
  protected getTracker(req: { ip?: string }): Promise<string> {
    return Promise.resolve(clientIpKey(req.ip));
  }
}
