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
import {
  CUSTOMER_SESSION_MAX_AGE_MS,
  CustomerSessionService,
  customerSessionCookieName,
  customerSessionCookieOptions,
  type CustomerSession,
} from './customer-session.service';
import { PhoneCodeSender } from './phone-code-sender';
import { PhoneCodeService } from './phone-code.service';
import {
  PhoneSignInService,
  SIGNUP_TICKET_MAX_AGE_MS,
} from './phone-sign-in.service';
import type { SignupInput } from './signup-profile';
import { StoreAccountService } from './store-account.service';

const ticketCookieName = () =>
  customerSessionCookieName().replace('session', 'signup');

/** Signing in or up with a phone (design/auth/PLAN.md, stage 3; Pencil gtCgF, dmYt7, Q5OTK). */
@Controller('account')
export class CustomerSignInController {
  constructor(
    private readonly sender: PhoneCodeSender,
    private readonly codes: PhoneCodeService,
    private readonly signIn: PhoneSignInService,
    private readonly sessions: CustomerSessionService,
    private readonly stores: StoreAccountService,
    private readonly recovery: CustomerRecoveryService,
  ) {}

  /** What the pages need before showing «Ingresar»; it answers the same to anyone without a session. */
  @Get('status')
  @Header('Cache-Control', 'no-store')
  async status(@Headers('cookie') cookie: string | undefined) {
    const channels = this.sender.channels();
    const session = await this.current(cookie);
    return {
      phoneSignIn: channels.length > 0,
      sms: channels.includes('SMS'),
      signedIn: Boolean(session),
    };
  }

  @Post('code')
  @HttpCode(200)
  @UseGuards(RecoveryRequestGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  send(
    @Body() body: { phone?: unknown; channel?: unknown } | undefined,
    @Req() request: Request,
  ) {
    return this.codes.send(
      this.codes.phone(body?.phone),
      'LOGIN',
      body?.channel === 'SMS' ? 'SMS' : 'WHATSAPP',
      clientIpKey(request.ip),
    );
  }

  @Post('code/verify')
  @HttpCode(200)
  @UseGuards(RecoveryRequestGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async verify(
    @Body() body: { phone?: unknown; code?: unknown } | undefined,
    @Headers('cookie') cookie: string | undefined,
    @Headers('user-agent') userAgent: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.signIn.verify(body?.phone, body?.code, userAgent);
    if ('session' in result) {
      await this.signedIn(result.session, cookie, response);
      return { status: 'SIGNED_IN' };
    }
    response.cookie(ticketCookieName(), result.ticket, {
      ...customerSessionCookieOptions(),
      maxAge: SIGNUP_TICKET_MAX_AGE_MS,
    });
    return { status: 'PROFILE_REQUIRED' };
  }

  @Post('signup')
  @HttpCode(200)
  @UseGuards(RecoveryRequestGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async signup(
    @Body() body: SignupInput | undefined,
    @Headers('cookie') cookie: string | undefined,
    @Headers('user-agent') userAgent: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const token = await this.signIn.signUp(
      this.sessions.token(cookie, ticketCookieName()),
      body,
      userAgent,
    );
    response.clearCookie(ticketCookieName(), customerSessionCookieOptions());
    await this.signedIn(token, cookie, response);
    return { status: 'SIGNED_IN' };
  }

  /** A signed-in buyer enters a store: its orders, lives and auctions read the store's own session. */
  @Post('store-session')
  @HttpCode(200)
  @UseGuards(RecoveryRequestGuard)
  async storeSession(
    @Body() body: { tenantCode?: unknown } | undefined,
    @Headers('cookie') cookie: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const tenantCode =
      typeof body?.tenantCode === 'string' ? body.tenantCode.trim() : '';
    const session = tenantCode ? await this.current(cookie) : null;
    const token = session ? await this.stores.open(session, tenantCode) : null;
    if (!token) return { opened: false };
    response.cookie(
      this.recovery.getCustomerRecoverySessionCookieName(),
      token,
      {
        ...customerSessionCookieOptions(),
        maxAge: CUSTOMER_SESSION_MAX_AGE_MS,
      },
    );
    return { opened: true };
  }

  /** The sessions this browser had before belong to whoever used it: they end with a new sign-in. */
  private async signedIn(
    token: string,
    cookie: string | undefined,
    response: Response,
  ) {
    await this.sessions.logout(cookie);
    await this.recovery.logoutCustomerRecovery(cookie);
    response.clearCookie(
      this.recovery.getCustomerRecoverySessionCookieName(),
      customerSessionCookieOptions(),
    );
    response.cookie(customerSessionCookieName(), token, {
      ...customerSessionCookieOptions(),
      maxAge: CUSTOMER_SESSION_MAX_AGE_MS,
    });
  }

  private async current(
    cookie: string | undefined,
  ): Promise<CustomerSession | null> {
    if (!this.sessions.token(cookie)) return null;
    try {
      return await this.sessions.find(cookie);
    } catch (error) {
      if (error instanceof Error && 'getStatus' in error) return null;
      throw error;
    }
  }
}
