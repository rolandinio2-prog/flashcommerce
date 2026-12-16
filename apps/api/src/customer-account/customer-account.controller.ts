import {
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';

import { CustomerRecoveryService } from '../commerce/order/customer-recovery.service';
import { RecoveryRequestGuard } from '../commerce/order/recovery-request.guard';
import {
  CustomerSessionService,
  customerSessionCookieName,
  customerSessionCookieOptions,
} from './customer-session.service';

/** The signed-in buyer: who they are and where their account is open (Pencil kuT75, mDSMc). */
@Controller('account')
export class CustomerAccountController {
  constructor(
    private readonly sessions: CustomerSessionService,
    private readonly recovery: CustomerRecoveryService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async me(@Headers('cookie') cookie: string | undefined) {
    return this.sessions.profile(await this.sessions.find(cookie));
  }

  @Get('sessions')
  @Header('Cache-Control', 'no-store')
  async list(@Headers('cookie') cookie: string | undefined) {
    return this.sessions.list(await this.sessions.find(cookie));
  }

  @Post('sessions/close-others')
  @HttpCode(200)
  @UseGuards(RecoveryRequestGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async closeOthers(@Headers('cookie') cookie: string | undefined) {
    return this.sessions.closeOthers(await this.sessions.find(cookie));
  }

  @Post('sessions/:id/close')
  @HttpCode(200)
  @UseGuards(RecoveryRequestGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async close(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Headers('cookie') cookie: string | undefined,
  ) {
    return this.sessions.close(await this.sessions.find(cookie), id);
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(RecoveryRequestGuard)
  async logout(
    @Headers('cookie') cookie: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.sessions.logout(cookie);
    response.clearCookie(
      customerSessionCookieName(),
      customerSessionCookieOptions(),
    );
    // The store's session ends too, also one opened with the old PIN.
    await this.recovery.logoutCustomerRecovery(cookie);
    response.clearCookie(
      this.recovery.getCustomerRecoverySessionCookieName(),
      customerSessionCookieOptions(),
    );
    return { authenticated: false };
  }
}
