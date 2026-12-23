import { HttpStatus, Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';

import { DatabaseService } from '../core/database/database.service';
import { CustomerSessionService } from './customer-session.service';
import {
  OauthProviders,
  type OauthIdentity,
  type OauthProvider,
} from './oauth-providers';
import { accountError, PhoneCodeService } from './phone-code.service';
import { signupProfile, type SignupInput } from './signup-profile';
import { StoreAccountService } from './store-account.service';
import { TERMS_VERSION } from './terms';

export const OAUTH_REQUEST_MAX_AGE_MS = 10 * 60 * 1000;
export const OAUTH_TICKET_MAX_AGE_MS = 30 * 60 * 1000;

const secret = () => randomBytes(32).toString('base64url');
const hash = (token: string) =>
  createHash('sha256').update(token, 'utf8').digest('hex');

export const PROVIDER_NAME: Record<OauthProvider, string> = {
  GOOGLE: 'Google',
  APPLE: 'Apple',
};

/** A path of this same site, or the marketplace. Never another address. */
export function safePath(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.length > 500)
    return '/tiendas';
  try {
    const url = new URL(value, 'https://fastpay.invalid');
    const path = `${url.pathname}${url.search}`;
    if (
      url.origin === 'https://fastpay.invalid' &&
      !url.pathname.startsWith('//') &&
      url.pathname !== '/ingresar' &&
      path.length <= 500
    )
      return path;
  } catch {
    // Not an address.
  }
  return '/tiendas';
}

interface TicketRow {
  provider: OauthProvider;
  subject: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  refresh_token_enc: string | null;
  form_first_name: string | null;
  form_last_name: string | null;
  form_email: string | null;
  marketing: boolean;
  terms_version: string | null;
  phone: string | null;
  verified: boolean;
}

const expired = () =>
  accountError(
    HttpStatus.UNAUTHORIZED,
    'SIGNUP_EXPIRED',
    'Pasó mucho tiempo. Vuelve a empezar el ingreso.',
  );

/**
 * Sign in with Google or Apple (design/auth/PLAN.md, stage 4). The provider says who the person is (its `sub`);
 * a FastPay account also needs a phone, proven with a code. When that phone already has an account, both are
 * joined only after the person confirms it. Accounts are never joined because an email matches.
 */
@Injectable()
export class OauthSignInService {
  constructor(
    private readonly database: DatabaseService,
    private readonly providers: OauthProviders,
    private readonly codes: PhoneCodeService,
    private readonly sessions: CustomerSessionService,
    private readonly stores: StoreAccountService,
  ) {}

  /** Starts the trip. `binding` goes to this browser's cookie: only it can finish what it started. */
  async start(provider: OauthProvider, origin: string, next: unknown) {
    await this.database.query(
      "delete from public.fastpay_oauth_requests where created_at<now()-interval '1 day'",
    );
    await this.database.query(
      "delete from public.fastpay_oauth_tickets where created_at<now()-interval '1 day'",
    );
    const trip = {
      state: secret(),
      nonce: secret(),
      codeVerifier: secret(),
      redirectUri: this.redirectUri(origin, provider),
    };
    const binding = secret();
    await this.database.query(
      `insert into public.fastpay_oauth_requests (state_hash, binding_hash, provider, nonce, code_verifier, origin, next_path, expires_at)
       values ($1,$2,$3,$4,$5,$6,$7,now()+$8*interval '1 millisecond')`,
      [
        hash(trip.state),
        hash(binding),
        provider,
        trip.nonce,
        trip.codeVerifier,
        origin,
        safePath(next),
        OAUTH_REQUEST_MAX_AGE_MS,
      ],
    );
    return { url: this.providers.authorizeUrl(provider, trip), binding };
  }

  /** The provider sent the person back. The trip is used up before anything else, whatever comes next. */
  async finish(
    provider: OauthProvider,
    answer: Record<string, unknown>,
    binding: string | null,
    userAgent: string | undefined,
  ): Promise<
    { next: string } & (
      { session: string } | { ticket: string } | { failed: true }
    )
  > {
    const state = typeof answer.state === 'string' ? answer.state : '';
    const used = binding
      ? await this.database.query<{
          nonce: string;
          code_verifier: string;
          origin: string;
          next_path: string;
        }>(
          `update public.fastpay_oauth_requests set used_at=now()
            where state_hash=$1 and binding_hash=$2 and provider=$3 and used_at is null and expires_at>now()
           returning nonce, code_verifier, origin, next_path`,
          [hash(state), hash(binding), provider],
        )
      : null;
    const trip = used?.rows[0];
    if (!trip) return { next: '/tiendas', failed: true };
    const next = trip.next_path;
    let identity: OauthIdentity;
    try {
      identity = await this.providers.identify(
        provider,
        {
          nonce: trip.nonce,
          codeVerifier: trip.code_verifier,
          redirectUri: this.redirectUri(trip.origin, provider),
        },
        answer,
      );
    } catch (error) {
      // Also when the person cancels: the answer brings no code.
      this.providers.failed(provider, error);
      return { next, failed: true };
    }
    return this.database.withTransaction(async (client) => {
      const customerId = await this.findByIdentity(client, identity);
      if (customerId) {
        await client.query(
          `update public.fastpay_customer_identities set email=coalesce($3, email), refresh_token_enc=coalesce($4, refresh_token_enc)
            where provider=$1 and subject=$2`,
          [
            identity.provider,
            identity.subject,
            identity.email,
            identity.refreshToken,
          ],
        );
        return {
          next,
          session: await this.sessions.open(client, customerId, userAgent),
        };
      }
      const ticket = secret();
      await client.query(
        `insert into public.fastpay_oauth_tickets (token_hash, provider, subject, email, first_name, last_name, refresh_token_enc, expires_at)
         values ($1,$2,$3,$4,$5,$6,$7,now()+$8*interval '1 millisecond')`,
        [
          hash(ticket),
          identity.provider,
          identity.subject,
          identity.email,
          identity.firstName,
          identity.lastName,
          identity.refreshToken,
          OAUTH_TICKET_MAX_AGE_MS,
        ],
      );
      return { next, ticket };
    });
  }

  /** What «Completa tus datos» starts with. */
  async draft(token: string | null) {
    const ticket = await this.ticket(this.database, token);
    return {
      provider: ticket.provider,
      firstName: ticket.first_name ?? '',
      lastName: ticket.last_name ?? '',
      email: ticket.email,
    };
  }

  /** Saves the form and sends the code to the phone. Another phone means proving it again. */
  async sendCode(
    token: string | null,
    input: (SignupInput & { phone?: unknown }) | undefined,
    ipKey: string,
  ) {
    const ticket = await this.ticket(this.database, token);
    const phone = this.codes.phone(input?.phone);
    const profile = signupProfile({
      ...input,
      // The provider already gave a verified one: it is not asked for again.
      email: ticket.email ?? input?.email,
    });
    const saved = await this.database.query(
      `update public.fastpay_oauth_tickets
          set form_first_name=$2, form_last_name=$3, form_email=$4, marketing=$5, terms_version=$6,
              phone_normalized=$7, phone_verified_at=null
        where token_hash=$1 and used_at is null and expires_at>now() returning 1`,
      [
        hash(token ?? ''),
        profile.firstName,
        profile.lastName,
        profile.email,
        profile.marketing,
        TERMS_VERSION,
        phone,
      ],
    );
    if (!saved.rows.length) throw expired();
    // By email, a phone without an account gets the code at this address (the provider's, when it gave one).
    return this.codes.send(
      phone,
      'VERIFY_PHONE',
      ipKey,
      undefined,
      profile.email,
    );
  }

  /** A right code creates the account or, when the phone already has one, asks to join them. */
  async verify(
    token: string | null,
    code: unknown,
    userAgent: string | undefined,
  ): Promise<{ session: string } | { link: { name: string; phone: string } }> {
    const { phone } = await this.ticket(this.database, token);
    if (!phone) throw expired();
    return this.codes.verify(
      phone,
      'VERIFY_PHONE',
      code,
      async (client, sent) => {
        const ticket = await this.ticket(client, token, true);
        // The phone in the form changed while this code was on its way.
        if (ticket.phone !== phone) throw expired();
        const created = await client.query<{ id: string }>(
          // An emailed code proved the address, not the phone. A provider's address is verified by the provider.
          `insert into public.fastpay_customers (first_name, last_name, phone_normalized, phone_verified_at, email,
                                               email_verified_at, terms_version, terms_accepted_at, marketing_accepted_at)
         values ($1,$2,$3,case when $7::text is null then now() end,coalesce($7,$4),
                 case when $7::text is not null or $8 then now() end,$5,now(),case when $6 then now() end)
         on conflict (phone_normalized) where phone_normalized is not null do nothing returning id::text`,
          [
            ticket.form_first_name,
            ticket.form_last_name,
            phone,
            ticket.form_email,
            ticket.terms_version,
            ticket.marketing,
            sent.email,
            Boolean(ticket.email),
          ],
        );
        if (created.rows[0])
          return {
            session: await this.join(
              client,
              token,
              ticket,
              created.rows[0].id,
              userAgent,
            ),
          };
        // An emailed code proves its address: it joins only the account with that address (the phone may have
        // got its account after the code went to another one).
        const owner = await client.query<{ name: string }>(
          `select first_name || ' ' || left(last_name, 1) || '.' as name
           from public.fastpay_customers
          where phone_normalized=$1 and status='ACTIVE' and ($2::text is null or lower(email)=lower($2))`,
          [phone, sent.email],
        );
        if (!owner.rows[0]) throw expired();
        await client.query(
          'update public.fastpay_oauth_tickets set phone_verified_at=now() where token_hash=$1',
          [hash(token ?? '')],
        );
        return { link: { name: owner.rows[0].name, phone: phone.slice(-4) } };
      },
    );
  }

  /** «Unir mis cuentas»: this ticket proved both the provider's account and the phone. */
  async link(token: string | null, userAgent: string | undefined) {
    return this.database.withTransaction(async (client) => {
      const ticket = await this.ticket(client, token, true);
      if (!ticket.phone || !ticket.verified) throw expired();
      const owner = await client.query<{ id: string }>(
        "select id::text from public.fastpay_customers where phone_normalized=$1 and status='ACTIVE' for share",
        [ticket.phone],
      );
      if (!owner.rows[0]) throw expired();
      return this.join(client, token, ticket, owner.rows[0].id, userAgent);
    });
  }

  private async join(
    client: PoolClient,
    token: string | null,
    ticket: TicketRow,
    customerId: string,
    userAgent: string | undefined,
  ): Promise<string> {
    const joined = await client.query(
      `insert into public.fastpay_customer_identities (customer_id, provider, subject, email, refresh_token_enc)
       values ($1::uuid,$2,$3,$4,$5) on conflict do nothing returning id`,
      [
        customerId,
        ticket.provider,
        ticket.subject,
        ticket.email,
        ticket.refresh_token_enc,
      ],
    );
    if (!joined.rows.length) {
      // Finished in another tab, or that FastPay account already uses another Google or Apple account.
      if ((await this.findByIdentity(client, ticket)) !== customerId)
        throw accountError(
          HttpStatus.CONFLICT,
          'PROVIDER_TAKEN',
          `Esa cuenta de FastPay ya usa otra cuenta de ${PROVIDER_NAME[ticket.provider]}. Ingresa con tu celular.`,
        );
    }
    await client.query(
      'update public.fastpay_oauth_tickets set used_at=now() where token_hash=$1',
      [hash(token ?? '')],
    );
    await this.stores.claim(client, customerId);
    return this.sessions.open(client, customerId, userAgent);
  }

  private async findByIdentity(
    client: PoolClient,
    { provider, subject }: { provider: OauthProvider; subject: string },
  ): Promise<string | null> {
    const found = await client.query<{ id: string }>(
      `select c.id::text from public.fastpay_customer_identities i
         join public.fastpay_customers c on c.id=i.customer_id and c.status='ACTIVE'
        where i.provider=$1 and i.subject=$2`,
      [provider, subject],
    );
    return found.rows[0]?.id ?? null;
  }

  private async ticket(
    client: Pick<PoolClient, 'query'> | DatabaseService,
    token: string | null,
    lock = false,
  ): Promise<TicketRow> {
    if (!token) throw expired();
    const found = await (client as DatabaseService).query<TicketRow>(
      `select provider, subject, email, first_name, last_name, refresh_token_enc, form_first_name, form_last_name,
              form_email, marketing, terms_version, phone_normalized as phone, phone_verified_at is not null as verified
         from public.fastpay_oauth_tickets where token_hash=$1 and used_at is null and expires_at>now() ${lock ? 'for update' : ''}`,
      [hash(token)],
    );
    if (!found.rows[0]) throw expired();
    return found.rows[0];
  }

  private redirectUri(origin: string, provider: OauthProvider) {
    return `${origin}/api/v1/account/oauth/${provider.toLowerCase()}/callback`;
  }
}
