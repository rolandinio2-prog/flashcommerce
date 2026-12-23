import { HttpStatus, Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';

import { DatabaseService } from '../core/database/database.service';
import { CustomerSessionService } from './customer-session.service';
import { accountError, PhoneCodeService } from './phone-code.service';
import { signupProfile, type SignupInput } from './signup-profile';
import { StoreAccountService } from './store-account.service';
import { TERMS_VERSION } from './terms';

export const SIGNUP_TICKET_MAX_AGE_MS = 30 * 60 * 1000;

const hash = (token: string) =>
  createHash('sha256').update(token, 'utf8').digest('hex');

@Injectable()
export class PhoneSignInService {
  constructor(
    private readonly database: DatabaseService,
    private readonly codes: PhoneCodeService,
    private readonly sessions: CustomerSessionService,
    private readonly stores: StoreAccountService,
  ) {}

  /** A right code opens the account or, when there is none, gives the ticket for «Completa tus datos». */
  async verify(
    phoneInput: unknown,
    code: unknown,
    userAgent: string | undefined,
  ): Promise<{ session: string } | { ticket: string }> {
    const phone = this.codes.phone(phoneInput);
    return this.codes.verify(phone, 'LOGIN', code, async (client, sent) => {
      // An emailed code opens only the account with that address: the phone may have got an account with
      // another address after the code went out.
      const email = sent.email ?? undefined;
      const customerId = await this.findByPhone(client, phone, email);
      if (!customerId && email && (await this.findByPhone(client, phone)))
        throw accountError(
          HttpStatus.BAD_REQUEST,
          'CODE_EXPIRED',
          'Este código ya venció. Pide uno nuevo.',
        );
      if (customerId)
        return { session: await this.enter(client, customerId, userAgent) };
      const ticket = randomBytes(32).toString('base64url');
      await client.query(
        `insert into public.fastpay_signup_tickets (token_hash, phone_normalized, expires_at, email)
         values ($1,$2,now()+$3*interval '1 millisecond',$4)`,
        [hash(ticket), phone, SIGNUP_TICKET_MAX_AGE_MS, sent.email],
      );
      return { ticket };
    });
  }

  async signUp(
    ticket: string | null,
    input: SignupInput | undefined,
    userAgent: string | undefined,
  ): Promise<string> {
    const profile = signupProfile(input);
    const expired = () =>
      accountError(
        HttpStatus.UNAUTHORIZED,
        'SIGNUP_EXPIRED',
        'Pasó mucho tiempo desde que confirmaste tu celular. Pide otro código.',
      );
    if (!ticket) throw expired();
    return this.database.withTransaction(async (client) => {
      const used = await client.query<{ phone: string; email: string | null }>(
        `update public.fastpay_signup_tickets set used_at=now()
          where token_hash=$1 and used_at is null and expires_at>now() returning phone_normalized as phone, email`,
        [hash(ticket)],
      );
      const phone = used.rows[0]?.phone;
      if (!phone) throw expired();
      // An emailed code proved that address and not the phone: the address is the one the code went to.
      const proven = used.rows[0].email;
      const created = await client.query<{ id: string }>(
        `insert into public.fastpay_customers (first_name, last_name, phone_normalized, phone_verified_at, email,
                                               email_verified_at, terms_version, terms_accepted_at, marketing_accepted_at)
         values ($1,$2,$3,case when $7::text is null then now() end,coalesce($7,$4),
                 case when $7::text is not null then now() end,$5,now(),case when $6 then now() end)
         on conflict (phone_normalized) where phone_normalized is not null do nothing returning id::text`,
        [
          profile.firstName,
          profile.lastName,
          phone,
          profile.email,
          TERMS_VERSION,
          profile.marketing,
          proven,
        ],
      );
      // The same person finished signing up in another tab: they enter. A ticket from an emailed code proves
      // the address, not the phone, so it only opens an account with that same address.
      const customerId =
        created.rows[0]?.id ??
        (await this.findByPhone(client, phone, proven ?? undefined));
      if (!customerId) throw expired();
      return this.enter(client, customerId, userAgent);
    });
  }

  private async enter(
    client: PoolClient,
    customerId: string,
    userAgent: string | undefined,
  ) {
    await this.stores.claim(client, customerId);
    return this.sessions.open(client, customerId, userAgent);
  }

  /** With `email`, only the account whose address is that one. */
  private async findByPhone(client: PoolClient, phone: string, email?: string) {
    const found = await client.query<{ id: string }>(
      `select id::text from public.fastpay_customers
        where phone_normalized=$1 and status='ACTIVE' and ($2::text is null or lower(email)=lower($2))
        for share`,
      [phone, email ?? null],
    );
    return found.rows[0]?.id ?? null;
  }
}
