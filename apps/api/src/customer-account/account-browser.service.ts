import { Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';

import { CustomerRecoveryService } from '../commerce/order/customer-recovery.service';
import {
  CUSTOMER_SESSION_MAX_AGE_MS,
  CustomerSessionService,
  customerSessionCookieName,
  customerSessionCookieOptions,
  type CustomerSession,
} from './customer-session.service';

/** The account's cookies in this browser, shared by every way to sign in. */
@Injectable()
export class AccountBrowserService {
  constructor(
    private readonly sessions: CustomerSessionService,
    private readonly recovery: CustomerRecoveryService,
  ) {}

  /** The sessions this browser had before belong to whoever used it: they end with a new sign-in. */
  async signedIn(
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

  async current(cookie: string | undefined): Promise<CustomerSession | null> {
    if (!this.sessions.token(cookie)) return null;
    try {
      return await this.sessions.find(cookie);
    } catch (error) {
      if (error instanceof Error && 'getStatus' in error) return null;
      throw error;
    }
  }
}

/**
 * The FastPay address this page was opened at, or null on a store's own domain. Google and Apple only accept the
 * return addresses registered with them, which are the ones in FLASH_ALLOWED_ORIGINS and FLASH_CUSTOMER_URL.
 */
export function signInOrigin(request: Pick<Request, 'headers'>): string | null {
  const header = (name: string) => {
    const value = request.headers[name];
    return (Array.isArray(value) ? value[0] : value)
      ?.split(',')[0]
      .trim()
      .toLowerCase();
  };
  // The web server passes on the host the visitor used. A made-up one only matches a listed address.
  const host = header('x-forwarded-host') || header('host');
  return (
    [
      process.env.FLASH_CUSTOMER_URL ?? '',
      ...(process.env.FLASH_ALLOWED_ORIGINS ?? '').split(','),
    ]
      .map((value) => value.trim().replace(/\/+$/, ''))
      .find((value) => {
        try {
          return value !== '' && new URL(value).host === host;
        } catch {
          return false;
        }
      }) ?? null
  );
}
