import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
  createHash,
  createPublicKey,
  generateKeyPairSync,
  type JsonWebKey,
  type KeyObject,
} from 'node:crypto';
import { decode, sign, verify, type JwtPayload } from 'jsonwebtoken';

import { decryptToken, encryptToken } from '../core/crypto/sealed-token';

export type OauthProvider = 'GOOGLE' | 'APPLE';

/** What we keep of the person. `subject` is the key; the email never identifies anyone. */
export interface OauthIdentity {
  provider: OauthProvider;
  subject: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  /** Encrypted; only Apple. */
  refreshToken: string | null;
}

export interface OauthTrip {
  state: string;
  nonce: string;
  codeVerifier: string;
  redirectUri: string;
}

type Key = JsonWebKey & { kid?: string };
type KeySource = (kid: string | undefined) => Promise<KeyObject | null>;

const ISSUERS: Record<OauthProvider, [string, ...string[]]> = {
  GOOGLE: ['https://accounts.google.com', 'accounts.google.com'],
  APPLE: ['https://appleid.apple.com'],
};
const KEYS_URL: Record<OauthProvider, string> = {
  GOOGLE: 'https://www.googleapis.com/oauth2/v3/certs',
  APPLE: 'https://appleid.apple.com/auth/keys',
};

const env = (name: string) => (process.env[name] ?? '').trim();
const text = (value: unknown, max: number) =>
  typeof value === 'string' && value.trim()
    ? value.normalize('NFC').trim().replace(/\s+/g, ' ').slice(0, max)
    : null;

/**
 * Checks an id_token: signature with the provider's key, issuer, audience, expiry and our nonce. Nothing in it
 * is used before that. Throws when anything fails.
 */
export async function verifyIdToken(
  idToken: string,
  expected: {
    provider: OauthProvider;
    audience: string;
    nonce: string;
    key: KeySource;
  },
): Promise<JwtPayload & { sub: string }> {
  const header = decode(idToken, { complete: true })?.header;
  if (header?.alg !== 'RS256') throw new Error('id_token: algorithm');
  const key = await expected.key(header.kid);
  if (!key) throw new Error('id_token: unknown key');
  const claims = verify(idToken, key, {
    algorithms: ['RS256'],
    audience: expected.audience,
    issuer: ISSUERS[expected.provider],
    clockTolerance: 60,
  });
  if (typeof claims === 'string' || typeof claims.exp !== 'number')
    throw new Error('id_token: claims');
  if (!expected.nonce || claims.nonce !== expected.nonce)
    throw new Error('id_token: nonce');
  if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255)
    throw new Error('id_token: subject');
  return claims as JwtPayload & { sub: string };
}

/** The provider's public keys, read again when a new one shows up (at most once a minute). */
export function remoteKeys(url: string): KeySource {
  let keys: Key[] = [];
  let readAt = 0;
  return async (kid) => {
    const find = () => keys.find((key) => key.kid === kid);
    const age = Date.now() - readAt;
    if (!kid) return null;
    if (age > 3_600_000 || (!find() && age > 60_000)) {
      const response = await fetch(url, { signal: AbortSignal.timeout(8_000) });
      if (!response.ok) throw new Error(`keys: HTTP ${response.status}`);
      keys = ((await response.json()) as { keys?: Key[] }).keys ?? [];
      readAt = Date.now();
    }
    const key = find();
    return key ? createPublicKey({ key, format: 'jwk' }) : null;
  };
}

/** A verified email only; Apple sends the flag as text. */
function emailOf(claims: JwtPayload): string | null {
  const verified =
    claims.email_verified === true || claims.email_verified === 'true';
  const email = text(claims.email, 254)?.toLowerCase();
  return verified && email && /^[^\s@<>]+@[^\s@<>]+$/.test(email)
    ? email
    : null;
}

/**
 * Google and Apple for the buyer account (design/auth/PLAN.md, stage 4). Each one is offered when its variables
 * are set. CUSTOMER_OAUTH_PROVIDER=simulated replaces both with a test page: local and staging only.
 */
@Injectable()
export class OauthProviders implements OnModuleInit {
  private readonly logger = new Logger(OauthProviders.name);
  private readonly keys: Record<OauthProvider, KeySource> = {
    GOOGLE: remoteKeys(KEYS_URL.GOOGLE),
    APPLE: remoteKeys(KEYS_URL.APPLE),
  };
  private simulatedPair?: { privateKey: KeyObject; publicKey: KeyObject };

  onModuleInit() {
    const mode = env('CUSTOMER_OAUTH_PROVIDER').toLowerCase();
    if (!['', 'simulated'].includes(mode))
      throw new Error('CUSTOMER_OAUTH_PROVIDER must be empty or simulated');
    if (
      mode === 'simulated' &&
      process.env.NODE_ENV === 'production' &&
      process.env.FLASH_DEPLOYMENT !== 'staging'
    )
      throw new Error(
        'CUSTOMER_OAUTH_PROVIDER=simulated is not allowed in production',
      );
    if (
      env('APPLE_CLIENT_ID') &&
      Buffer.from(env('CUSTOMER_OAUTH_TOKEN_KEY'), 'base64').length !== 32
    )
      throw new Error('CUSTOMER_OAUTH_TOKEN_KEY needs 32 bytes in base64');
  }

  get simulated(): boolean {
    return env('CUSTOMER_OAUTH_PROVIDER').toLowerCase() === 'simulated';
  }

  /** Apple first, as in the design. */
  available(): OauthProvider[] {
    if (this.simulated) return ['APPLE', 'GOOGLE'];
    const list: OauthProvider[] = [];
    if (
      env('APPLE_CLIENT_ID') &&
      env('APPLE_TEAM_ID') &&
      env('APPLE_KEY_ID') &&
      env('APPLE_PRIVATE_KEY')
    )
      list.push('APPLE');
    if (env('GOOGLE_LOGIN_CLIENT_ID') && env('GOOGLE_LOGIN_CLIENT_SECRET'))
      list.push('GOOGLE');
    return list;
  }

  authorizeUrl(provider: OauthProvider, trip: OauthTrip): string {
    const common = {
      redirect_uri: trip.redirectUri,
      response_type: 'code',
      state: trip.state,
      nonce: trip.nonce,
    };
    if (this.simulated)
      return `/api/v1/account/oauth/simulated?${new URLSearchParams({ provider, state: trip.state, nonce: trip.nonce }).toString()}`;
    if (provider === 'GOOGLE')
      return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams(
        {
          ...common,
          client_id: env('GOOGLE_LOGIN_CLIENT_ID'),
          scope: 'openid email profile',
          prompt: 'select_account',
          code_challenge: createHash('sha256')
            .update(trip.codeVerifier)
            .digest('base64url'),
          code_challenge_method: 'S256',
        },
      ).toString()}`;
    // Apple answers with a POST whenever the name or the email are requested.
    return `https://appleid.apple.com/auth/authorize?${new URLSearchParams({
      ...common,
      client_id: env('APPLE_CLIENT_ID'),
      scope: 'name email',
      response_mode: 'form_post',
    }).toString()}`;
  }

  /** Trades the code for the person's identity. Throws when the provider or the token are not right. */
  async identify(
    provider: OauthProvider,
    trip: Omit<OauthTrip, 'state'>,
    answer: Record<string, unknown>,
  ): Promise<OauthIdentity> {
    const code = text(answer.code, 4_000);
    if (!code) throw new Error('code missing');
    if (this.simulated) return this.identifySimulated(provider, trip, answer);
    const apple = provider === 'APPLE';
    const audience = env(apple ? 'APPLE_CLIENT_ID' : 'GOOGLE_LOGIN_CLIENT_ID');
    const response = await fetch(
      apple
        ? 'https://appleid.apple.com/auth/token'
        : 'https://oauth2.googleapis.com/token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: trip.redirectUri,
          client_id: audience,
          client_secret: apple
            ? this.appleSecret(audience)
            : env('GOOGLE_LOGIN_CLIENT_SECRET'),
          ...(apple ? {} : { code_verifier: trip.codeVerifier }),
        }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!response.ok) throw new Error(`token: HTTP ${response.status}`);
    const tokens = (await response.json()) as {
      id_token?: string;
      refresh_token?: string;
    };
    const claims = await verifyIdToken(tokens.id_token ?? '', {
      provider,
      audience,
      nonce: trip.nonce,
      key: this.keys[provider],
    });
    const name: { firstName?: unknown; lastName?: unknown } = apple
      ? this.appleName(answer.user)
      : {
          firstName: claims.given_name as unknown,
          lastName: claims.family_name as unknown,
        };
    return {
      provider,
      subject: claims.sub,
      email: emailOf(claims),
      firstName: text(name.firstName, 60),
      lastName: text(name.lastName, 60),
      refreshToken:
        apple && tokens.refresh_token
          ? encryptToken(
              Buffer.from(env('CUSTOMER_OAUTH_TOKEN_KEY'), 'base64'),
              tokens.refresh_token,
            )
          : null,
    };
  }

  /** Apple sends the name only the first time, outside the signed token: it only fills in the form. */
  private appleName(user: unknown): {
    firstName?: unknown;
    lastName?: unknown;
  } {
    if (typeof user !== 'string' || user.length > 2_000) return {};
    try {
      return (
        (
          JSON.parse(user) as {
            name?: { firstName?: string; lastName?: string };
          }
        )?.name ?? {}
      );
    } catch {
      return {};
    }
  }

  /** The client that gets Apple's tokens on the web; empty when Apple is off. */
  get appleClientId(): string {
    return this.simulated ? 'simulated' : env('APPLE_CLIENT_ID');
  }

  /** Takes back the permission the person gave in Apple. True when Apple accepted. Never logs the token. */
  async revokeApple(sealed: string, clientId: string): Promise<boolean> {
    if (this.simulated) return true;
    const response = await fetch('https://appleid.apple.com/auth/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: this.appleSecret(clientId),
        token: decryptToken(
          Buffer.from(env('CUSTOMER_OAUTH_TOKEN_KEY'), 'base64'),
          sealed,
        ),
        token_type_hint: 'refresh_token',
      }),
      signal: AbortSignal.timeout(10_000),
    });
    return response.ok;
  }

  private appleSecret(clientId: string): string {
    // The .p8 file in base64, so it fits on one line of the environment.
    const key = Buffer.from(env('APPLE_PRIVATE_KEY'), 'base64').toString(
      'utf8',
    );
    return sign({}, key, {
      algorithm: 'ES256',
      keyid: env('APPLE_KEY_ID'),
      issuer: env('APPLE_TEAM_ID'),
      subject: clientId,
      audience: 'https://appleid.apple.com',
      expiresIn: 300,
    });
  }

  /** The test page's answer, signed here and checked the same way as a real one. */
  private async identifySimulated(
    provider: OauthProvider,
    trip: Omit<OauthTrip, 'state'>,
    answer: Record<string, unknown>,
  ): Promise<OauthIdentity> {
    this.simulatedPair ??= generateKeyPairSync('rsa', { modulusLength: 2048 });
    const { privateKey, publicKey } = this.simulatedPair;
    const email = text(answer.email, 120)?.toLowerCase() ?? '';
    const subject = createHash('sha256')
      .update(`${provider}:${email}`)
      .digest('hex')
      .slice(0, 24);
    const token = sign(
      {
        nonce: text(answer.nonce, 64),
        email: answer.hide
          ? `${subject.slice(0, 10)}@privaterelay.appleid.com`
          : email,
        email_verified: true,
      },
      privateKey,
      {
        algorithm: 'RS256',
        subject,
        issuer: ISSUERS[provider][0],
        audience: 'simulated',
        expiresIn: 300,
      },
    );
    const claims = await verifyIdToken(token, {
      provider,
      audience: 'simulated',
      nonce: trip.nonce,
      key: () => Promise.resolve(publicKey),
    });
    return {
      provider,
      subject: claims.sub,
      email: emailOf(claims),
      firstName: text(answer.firstName, 60),
      lastName: text(answer.lastName, 60),
      refreshToken: null,
    };
  }

  /** Why a sign-in failed, without codes or tokens. */
  failed(provider: OauthProvider, error: unknown) {
    this.logger.warn(
      `${provider} sign-in failed: ${error instanceof Error ? error.message.slice(0, 120) : 'unknown error'}`,
    );
  }
}
