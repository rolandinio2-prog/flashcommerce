import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';

import { RecoveryRequestGuard } from '../commerce/order/recovery-request.guard';
import { clientIpKey } from '../core/http/client-ip';
import { AccountBrowserService, signInOrigin } from './account-browser.service';
import {
  CustomerSessionService,
  customerSessionCookieName,
  customerSessionCookieOptions,
} from './customer-session.service';
import { OauthProviders, type OauthProvider } from './oauth-providers';
import {
  OAUTH_REQUEST_MAX_AGE_MS,
  OAUTH_TICKET_MAX_AGE_MS,
  OauthSignInService,
  PROVIDER_NAME,
} from './oauth-sign-in.service';
import { PhoneCodeSender } from './phone-code-sender';
import type { SignupInput } from './signup-profile';

const bindingCookie = () =>
  customerSessionCookieName().replace('session', 'oauth');
const ticketCookie = () =>
  customerSessionCookieName().replace('session', 'oauth_signup');

/** Apple returns with a POST from its own site, and browsers send a Lax cookie only with a GET. */
function bindingOptions(provider: OauthProvider) {
  const options = customerSessionCookieOptions();
  return provider === 'APPLE' && options.secure
    ? { ...options, sameSite: 'none' as const }
    : options;
}

/** Sign in with Google or Apple on the web (design/auth/PLAN.md, stage 4; Pencil gtCgF, u2ssl, Xtxfn, fuuXR). */
@Controller('account/oauth')
export class CustomerOauthController {
  constructor(
    private readonly providers: OauthProviders,
    private readonly oauth: OauthSignInService,
    private readonly sender: PhoneCodeSender,
    private readonly sessions: CustomerSessionService,
    private readonly browser: AccountBrowserService,
  ) {}

  @Get(':provider/start')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async start(
    @Param('provider') name: string,
    @Query('next') next: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const provider = this.provider(name);
    const origin = signInOrigin(request);
    if (!origin) throw new NotFoundException();
    const { url, binding } = await this.oauth.start(provider, origin, next);
    response.cookie(bindingCookie(), binding, {
      ...bindingOptions(provider),
      maxAge: OAUTH_REQUEST_MAX_AGE_MS,
    });
    response.redirect(303, url);
  }

  @Get('google/callback')
  @Header('Cache-Control', 'no-store')
  google(
    @Query() answer: Record<string, unknown>,
    @Headers('cookie') cookie: string | undefined,
    @Headers('user-agent') userAgent: string | undefined,
    @Res() response: Response,
  ) {
    return this.finish('GOOGLE', answer, cookie, userAgent, response);
  }

  @Post('apple/callback')
  @Header('Cache-Control', 'no-store')
  apple(
    @Body() answer: Record<string, unknown> | undefined,
    @Headers('cookie') cookie: string | undefined,
    @Headers('user-agent') userAgent: string | undefined,
    @Res() response: Response,
  ) {
    return this.finish('APPLE', answer ?? {}, cookie, userAgent, response);
  }

  @Get('draft')
  @Header('Cache-Control', 'no-store')
  draft(@Headers('cookie') cookie: string | undefined) {
    return this.oauth.draft(this.ticket(cookie));
  }

  @Post('code')
  @HttpCode(200)
  @UseGuards(RecoveryRequestGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  code(
    @Body() body: (SignupInput & { phone?: unknown }) | undefined,
    @Headers('cookie') cookie: string | undefined,
    @Req() request: Request,
  ) {
    return this.oauth.sendCode(
      this.ticket(cookie),
      body,
      clientIpKey(request.ip),
    );
  }

  @Post('verify')
  @HttpCode(200)
  @UseGuards(RecoveryRequestGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async verify(
    @Body() body: { code?: unknown } | undefined,
    @Headers('cookie') cookie: string | undefined,
    @Headers('user-agent') userAgent: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.oauth.verify(
      this.ticket(cookie),
      body?.code,
      userAgent,
    );
    if ('link' in result)
      return { status: 'LINK_REQUIRED', account: result.link };
    return this.enter(result.session, cookie, response);
  }

  @Post('link')
  @HttpCode(200)
  @UseGuards(RecoveryRequestGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async link(
    @Headers('cookie') cookie: string | undefined,
    @Headers('user-agent') userAgent: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.enter(
      await this.oauth.link(this.ticket(cookie), userAgent),
      cookie,
      response,
    );
  }

  /** Stands in for the provider's page where there are no Google or Apple credentials. Never in production. */
  @Get('simulated')
  @Header('Cache-Control', 'no-store')
  @Header('Content-Type', 'text/html; charset=utf-8')
  simulated(
    @Query('provider') name: unknown,
    @Query('state') state: unknown,
    @Query('nonce') nonce: unknown,
  ): string {
    if (!this.providers.simulated) throw new NotFoundException();
    const provider = this.provider(typeof name === 'string' ? name : '');
    const token = /^[A-Za-z0-9_-]{43}$/;
    if (
      typeof state !== 'string' ||
      typeof nonce !== 'string' ||
      !token.test(state) ||
      !token.test(nonce)
    )
      throw new NotFoundException();
    const title = PROVIDER_NAME[provider];
    const apple = provider === 'APPLE';
    return `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Prueba de ${title}</title>
<style>body{font:16px/1.5 Arial,sans-serif;max-width:400px;margin:0 auto;padding:24px 20px;color:#141820}form,label{display:grid;gap:6px}form{gap:16px}input:not([type=checkbox]){height:48px;padding:0 12px;border:1px solid #8A909C;border-radius:12px;font:inherit}button{min-height:48px;border:1px solid #141820;border-radius:12px;background:#141820;color:#fff;font:inherit}button+button{background:#fff;color:#141820}.c{display:flex}</style>
<h1>Prueba de ${title}</h1><p>Esta página reemplaza a ${title} en las pruebas. Escribe cualquier correo: el mismo correo es siempre la misma cuenta.</p>
<form method="${apple ? 'post' : 'get'}" action="/api/v1/account/oauth/${provider.toLowerCase()}/callback">
<input type="hidden" name="state" value="${state}"><input type="hidden" name="nonce" value="${nonce}">
<label>Nombre<input name="firstName" value="Ana" maxlength="60"></label><label>Apellido<input name="lastName" value="Gutiérrez" maxlength="60"></label>
<label>Correo<input name="email" type="email" value="ana@example.com" maxlength="120"></label>
${apple ? '<label class="c"><input type="checkbox" name="hide" value="1"> Ocultar mi correo</label>' : ''}
<button name="code" value="simulated">Continuar</button><button name="error" value="cancelled">Cancelar</button></form></html>`;
  }

  private async finish(
    provider: OauthProvider,
    answer: Record<string, unknown>,
    cookie: string | undefined,
    userAgent: string | undefined,
    response: Response,
  ) {
    const result = await this.oauth.finish(
      provider,
      answer,
      this.sessions.token(cookie, bindingCookie()),
      userAgent,
    );
    response.clearCookie(bindingCookie(), bindingOptions(provider));
    const query = new URLSearchParams({ next: result.next });
    if ('session' in result) {
      await this.browser.signedIn(result.session, cookie, response);
      response.redirect(303, result.next);
      return;
    }
    if ('ticket' in result) {
      response.cookie(ticketCookie(), result.ticket, {
        ...customerSessionCookieOptions(),
        maxAge: OAUTH_TICKET_MAX_AGE_MS,
      });
      query.set('paso', 'datos');
    } else query.set('error', provider.toLowerCase());
    response.redirect(303, `/ingresar?${query.toString()}`);
  }

  private async enter(
    session: string,
    cookie: string | undefined,
    response: Response,
  ) {
    response.clearCookie(ticketCookie(), customerSessionCookieOptions());
    await this.browser.signedIn(session, cookie, response);
    return { status: 'SIGNED_IN' };
  }

  private ticket(cookie: string | undefined) {
    return this.sessions.token(cookie, ticketCookie());
  }

  /** Only what is configured, and only while the phone code works: without it nobody can finish. */
  private provider(name: string): OauthProvider {
    const provider = this.providers
      .available()
      .find((item) => item === name.toUpperCase());
    if (!provider || !this.sender.channels().length)
      throw new NotFoundException();
    return provider;
  }
}
