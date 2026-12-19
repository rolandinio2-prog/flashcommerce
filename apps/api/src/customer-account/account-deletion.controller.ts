import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';

import { CustomerRecoveryService } from '../commerce/order/customer-recovery.service';
import { RecoveryRequestGuard } from '../commerce/order/recovery-request.guard';
import { clientIpKey } from '../core/http/client-ip';
import { AccountDeletionService } from './account-deletion.service';
import {
  CustomerSessionService,
  customerSessionCookieName,
  customerSessionCookieOptions,
} from './customer-session.service';

/** «Eliminar mi cuenta»: what prevents it, the code to the account's phone and the deletion itself. */
@Controller('account/deletion')
export class AccountDeletionController {
  constructor(
    private readonly deletion: AccountDeletionService,
    private readonly sessions: CustomerSessionService,
    private readonly recovery: CustomerRecoveryService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async check(@Headers('cookie') cookie: string | undefined) {
    return this.deletion.check(await this.sessions.find(cookie));
  }

  @Post('code')
  @HttpCode(200)
  @UseGuards(RecoveryRequestGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async code(
    @Headers('cookie') cookie: string | undefined,
    @Req() request: Request,
  ) {
    return this.deletion.sendCode(
      await this.sessions.find(cookie),
      clientIpKey(request.ip),
    );
  }

  @Post()
  @HttpCode(200)
  @UseGuards(RecoveryRequestGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async remove(
    @Body() body: { code?: unknown } | undefined,
    @Headers('cookie') cookie: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.deletion.remove(
      await this.sessions.find(cookie),
      body?.code,
    );
    for (const name of [
      customerSessionCookieName(),
      this.recovery.getCustomerRecoverySessionCookieName(),
    ])
      response.clearCookie(name, customerSessionCookieOptions());
    return result;
  }
}
