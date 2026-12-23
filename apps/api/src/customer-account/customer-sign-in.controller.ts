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
import { AccountBrowserService, signInOrigin } from './account-browser.service';
import {
  CUSTOMER_SESSION_MAX_AGE_MS,
  CustomerSessionService,
  customerSessionCookieName,
  customerSessionCookieOptions,
} from './customer-session.service';
import { OauthProviders } from './oauth-providers';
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
    private readonly browser: AccountBrowserService,
    private readonly providers: OauthProviders,
  ) {}

  /** What the pages need before showing «Ingresar»; it answers the same to anyone without a session. */
  @Get('status')
  @Header('Cache-Control', 'no-store')
  async status(
    @Headers('cookie') cookie: string | undefined,
    @Req() request: Request,
  ) {
    const channels = this.sender.channels();
    const session = await this.browser.current(cookie);
    return {
      phoneSignIn: channels.length > 0,
      sms: channels.includes('SMS'),
      /** The phone's channel: the first code proves the phone. */
      channel: channels[0] ?? null,
      /** Later codes, and the sign-up's address, go by email. */
      emailCodes: this.sender.emailCodes,
      // They need the phone code, and a return address registered with the provider.
      providers:
        channels.length && signInOrigin(request)
          ? this.providers.available()
          : [],
      signedIn: Boolean(session),
    };
  }

  @Post('code')
  @HttpCode(200)
  @UseGuards(RecoveryRequestGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  send(
    @Body()
    body: { phone?: unknown; channel?: unknown } | undefined,
    @Req() request: Request,
  ) {
    return this.codes.send(
      this.codes.phone(body?.phone),
      'LOGIN',
      clientIpKey(request.ip),
      // Asking for the phone's channel: «¿No te llega al correo? Enviar por SMS».
      body?.channel === 'SMS' || body?.channel === 'WHATSAPP'
        ? body.channel
        : undefined,
    );
  }

  /** «Confirma tu correo»: the code goes to the address typed in «Completa tus datos». */
  @Post('signup/email-code')
  @HttpCode(200)
  @UseGuards(RecoveryRequestGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  sendEmailCode(
    @Body() body: { email?: unknown } | undefined,
    @Headers('cookie') cookie: string | undefined,
    @Req() request: Request,
  ) {
    return this.signIn.sendEmailCode(
      this.sessions.token(cookie, ticketCookieName()),
      body?.email,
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
      await this.browser.signedIn(result.session, cookie, response);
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
    @Body() body: (SignupInput & { emailCode?: unknown }) | undefined,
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
    await this.browser.signedIn(token, cookie, response);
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
    const session = tenantCode ? await this.browser.current(cookie) : null;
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
}
