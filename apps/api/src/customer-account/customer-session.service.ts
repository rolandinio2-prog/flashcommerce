import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';

import { recoveryCookieSecure } from '../commerce/order/recovery-request.guard';
import { DatabaseService } from '../core/database/database.service';
import { deviceLabel } from './device-label';

export const CUSTOMER_SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface CustomerSession {
  sessionId: string;
  customerId: string;
}

/** `__Host-` makes the browser refuse the cookie unless it is secure and belongs to this exact host. */
export function customerSessionCookieName(): string {
  return recoveryCookieSecure() ? '__Host-fastpay_session' : 'fastpay_session';
}

export function customerSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: recoveryCookieSecure(),
    path: '/',
  };
}

/** Sessions of the FastPay buyer account. The database keeps only the hash of each token. */
@Injectable()
export class CustomerSessionService {
  constructor(private readonly database: DatabaseService) {}

  /**
   * Opens a session inside the transaction that proved who the customer is (code, Google or Apple).
   * Returns the only copy of the token, for the cookie.
   */
  async open(
    client: PoolClient,
    customerId: string,
    userAgent: string | undefined,
  ): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const opened = await client.query(
      `insert into public.fastpay_customer_sessions (customer_id, token_hash, device_label, expires_at)
       select c.id, $2, $3, now() + $4 * interval '1 millisecond'
         from public.fastpay_customers c where c.id=$1::uuid and c.status='ACTIVE'
       returning id`,
      [
        customerId,
        this.hash(token),
        deviceLabel(userAgent),
        CUSTOMER_SESSION_MAX_AGE_MS,
      ],
    );
    if (!opened.rows.length) throw this.expired();
    return token;
  }

  async find(cookieHeader: string | undefined): Promise<CustomerSession> {
    const token = this.token(cookieHeader);
    if (!token) throw this.expired();
    const found = await this.database.query<{
      id: string;
      customer_id: string;
      stale: boolean;
    }>(
      `select s.id::text, s.customer_id::text, s.last_seen_at < now() - interval '10 minutes' as stale
         from public.fastpay_customer_sessions s
         join public.fastpay_customers c on c.id=s.customer_id
        where s.token_hash=$1 and s.revoked_at is null and s.expires_at>now() and c.status='ACTIVE'`,
      [this.hash(token)],
    );
    const session = found.rows[0];
    if (!session) throw this.expired();
    if (session.stale)
      await this.database.query(
        'update public.fastpay_customer_sessions set last_seen_at=now() where id=$1::uuid',
        [session.id],
      );
    return { sessionId: session.id, customerId: session.customer_id };
  }

  async profile({ customerId }: CustomerSession) {
    const result = await this.database.query<{
      first_name: string;
      last_name: string;
      phone_normalized: string;
      email: string | null;
      marketing: boolean;
      identities: { provider: string; email: string | null }[];
    }>(
      `select c.first_name, c.last_name, c.phone_normalized, c.email,
              c.marketing_accepted_at is not null as marketing,
              (select coalesce(json_agg(json_build_object('provider', i.provider, 'email', i.email) order by i.provider), '[]'::json)
                 from public.fastpay_customer_identities i where i.customer_id=c.id) as identities
         from public.fastpay_customers c where c.id=$1::uuid and c.status='ACTIVE'`,
      [customerId],
    );
    const row = result.rows[0];
    if (!row) throw this.expired();
    return {
      firstName: row.first_name,
      lastName: row.last_name,
      phone: row.phone_normalized,
      email: row.email,
      marketing: row.marketing,
      methods: ['PHONE', ...row.identities.map((item) => item.provider)],
      identities: row.identities,
    };
  }

  async list({ sessionId, customerId }: CustomerSession) {
    const result = await this.database.query<{
      id: string;
      device_label: string;
      last_seen_at: Date;
    }>(
      `select id::text, device_label, last_seen_at from public.fastpay_customer_sessions
        where customer_id=$1::uuid and revoked_at is null and expires_at>now()
        order by (id=$2::uuid) desc, last_seen_at desc`,
      [customerId, sessionId],
    );
    return {
      sessions: result.rows.map((row) => ({
        id: row.id,
        device: row.device_label,
        lastSeenAt: row.last_seen_at.toISOString(),
        current: row.id === sessionId,
      })),
    };
  }

  /** Closes one session of the same customer; someone else's id closes nothing. */
  async close(
    { customerId }: CustomerSession,
    id: string,
  ): Promise<{ closed: number }> {
    const result = await this.database.query(
      `update public.fastpay_customer_sessions set revoked_at=now()
        where id=$1::uuid and customer_id=$2::uuid and revoked_at is null returning id`,
      [id, customerId],
    );
    return { closed: result.rows.length };
  }

  async closeOthers({
    sessionId,
    customerId,
  }: CustomerSession): Promise<{ closed: number }> {
    const result = await this.database.query(
      `update public.fastpay_customer_sessions set revoked_at=now()
        where customer_id=$1::uuid and id<>$2::uuid and revoked_at is null and expires_at>now() returning id`,
      [customerId, sessionId],
    );
    return { closed: result.rows.length };
  }

  /** Signing out never fails: without a valid session there is nothing left to close. */
  async logout(cookieHeader: string | undefined): Promise<void> {
    const token = this.token(cookieHeader);
    if (token)
      await this.database.query(
        'update public.fastpay_customer_sessions set revoked_at=now() where token_hash=$1 and revoked_at is null',
        [this.hash(token)],
      );
  }

  /** The token in one of the account's cookies, if it has the right form. */
  token(
    cookieHeader: string | undefined,
    name = customerSessionCookieName(),
  ): string | null {
    const prefix = `${name}=`;
    const pair = (cookieHeader ?? '')
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(prefix));
    const value = pair?.slice(prefix.length) ?? '';
    return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
  }

  private hash(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
  }

  private expired() {
    return new UnauthorizedException('Ingresa a tu cuenta para continuar.');
  }
}
