import { generateKeyPairSync, type KeyObject } from 'node:crypto';
import { decode, sign, type JwtPayload } from 'jsonwebtoken';

import { decryptToken } from '../core/crypto/sealed-token';
import { signInOrigin } from './account-browser.service';
import { OauthProviders, remoteKeys, verifyIdToken } from './oauth-providers';
import { safePath } from './oauth-sign-in.service';

const pair = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
const { privateKey, publicKey } = pair();
const NONCE = 'n'.repeat(43);
const now = () => Math.floor(Date.now() / 1000);
const CLAIMS = {
  iss: 'https://accounts.google.com',
  aud: 'client',
  sub: '123',
  nonce: NONCE,
};
const token = (
  claims: Record<string, unknown> = {},
  key: KeyObject = privateKey,
) =>
  sign({ ...CLAIMS, exp: now() + 300, ...claims }, key, {
    algorithm: 'RS256',
    keyid: 'k1',
  });
const check = (idToken: string, provider: 'GOOGLE' | 'APPLE' = 'GOOGLE') =>
  verifyIdToken(idToken, {
    provider,
    audience: 'client',
    nonce: NONCE,
    key: (kid) => Promise.resolve(kid === 'k1' ? publicKey : null),
  });

describe('id_token', () => {
  it('is accepted when everything matches', async () => {
    expect((await check(token())).sub).toBe('123');
    expect((await check(token({ iss: 'accounts.google.com' }))).sub).toBe(
      '123',
    );
    expect(
      (await check(token({ iss: 'https://appleid.apple.com' }), 'APPLE')).sub,
    ).toBe('123');
  });

  it.each([
    ['another audience', { aud: 'other-app' }],
    ['another issuer', { iss: 'https://evil.example' }],
    ["the other provider's issuer", { iss: 'https://appleid.apple.com' }],
    ['expired', { exp: now() - 3600 }],
    ['another nonce', { nonce: 'x' }],
    ['no nonce', { nonce: undefined }],
    ['no subject', { sub: '' }],
  ])('is refused with %s', async (_name, claims) => {
    await expect(check(token(claims))).rejects.toThrow();
  });

  it('is refused with a false signature, an unknown key, no expiry or another algorithm', async () => {
    await expect(check(token({}, pair().privateKey))).rejects.toThrow(
      /signature/,
    );
    await expect(
      check(
        sign({ ...CLAIMS, exp: now() + 300 }, privateKey, {
          algorithm: 'RS256',
          keyid: 'k2',
        }),
      ),
    ).rejects.toThrow(/key/);
    await expect(
      check(sign(CLAIMS, privateKey, { algorithm: 'RS256', keyid: 'k1' })),
    ).rejects.toThrow(/claims/);
    // The public key used as if it were a shared secret.
    const pem = publicKey.export({ type: 'spki', format: 'pem' }) as string;
    const forged = `${Buffer.from('{"alg":"HS256","kid":"k1"}').toString('base64url')}.${Buffer.from(JSON.stringify({ ...CLAIMS, exp: now() + 300 })).toString('base64url')}.${Buffer.from(pem).toString('base64url')}`;
    await expect(check(forged)).rejects.toThrow(/algorithm/);
    const none = `${Buffer.from('{"alg":"none","kid":"k1"}').toString('base64url')}.${forged.split('.')[1]}.`;
    await expect(check(none)).rejects.toThrow();
    await expect(check('')).rejects.toThrow();
  });
});

const urlOf = (input: string | URL | Request) =>
  input instanceof Request ? input.url : input.toString();

describe('providers', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
    jest.restoreAllMocks();
  });
  const use = (vars: Record<string, string>) => {
    process.env = { ...saved, NODE_ENV: 'test', FLASH_DEPLOYMENT: '', ...vars };
    const providers = new OauthProviders();
    providers.onModuleInit();
    return providers;
  };
  const trip = {
    state: 's',
    nonce: NONCE,
    codeVerifier: 'v'.repeat(43),
    redirectUri: 'https://app.example/cb',
  };

  it('offers only what is configured, and never the simulator in production', () => {
    expect(use({}).available()).toEqual([]);
    expect(
      use({
        GOOGLE_LOGIN_CLIENT_ID: 'a',
        GOOGLE_LOGIN_CLIENT_SECRET: 'b',
      }).available(),
    ).toEqual(['GOOGLE']);
    const simulated = {
      CUSTOMER_OAUTH_PROVIDER: 'simulated',
      NODE_ENV: 'production',
    };
    expect(() => use(simulated)).toThrow(/production/);
    expect(
      use({ ...simulated, FLASH_DEPLOYMENT: 'staging' }).available(),
    ).toEqual(['APPLE', 'GOOGLE']);
    expect(() => use({ APPLE_CLIENT_ID: 'x' })).toThrow(/TOKEN_KEY/);
  });

  it('asks Google with PKCE and a nonce, and reads the identity from the signed token', async () => {
    const providers = use({
      GOOGLE_LOGIN_CLIENT_ID: 'client',
      GOOGLE_LOGIN_CLIENT_SECRET: 'secret',
    });
    const url = new URL(providers.authorizeUrl('GOOGLE', trip));
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).not.toBe(trip.codeVerifier);
    expect(url.searchParams.get('nonce')).toBe(NONCE);

    const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1' };
    const calls: string[] = [];
    jest.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      calls.push(
        `${urlOf(input)} ${init?.body instanceof URLSearchParams ? init.body.toString() : ''}`,
      );
      return Promise.resolve(
        Response.json(
          calls.length === 1
            ? {
                id_token: token({
                  email: 'Ana@Gmail.com',
                  email_verified: false,
                  given_name: 'Ana',
                  family_name: 'G',
                }),
              }
            : { keys: [jwk] },
        ),
      );
    });
    expect(await providers.identify('GOOGLE', trip, { code: 'c' })).toEqual({
      provider: 'GOOGLE',
      subject: '123',
      // Google did not verify it, so it is not taken.
      email: null,
      firstName: 'Ana',
      lastName: 'G',
      refreshToken: null,
    });
    expect(calls[0]).toContain(`code_verifier=${trip.codeVerifier}`);
    await expect(providers.identify('GOOGLE', trip, {})).rejects.toThrow(
      /code/,
    );
  });

  it('signs the request to Apple and keeps its token encrypted', async () => {
    const apple = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const key = Buffer.alloc(32, 7);
    const providers = use({
      APPLE_CLIENT_ID: 'client',
      APPLE_TEAM_ID: 'TEAM',
      APPLE_KEY_ID: 'KEY',
      APPLE_PRIVATE_KEY: Buffer.from(
        apple.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
      ).toString('base64'),
      CUSTOMER_OAUTH_TOKEN_KEY: key.toString('base64'),
    });
    expect(
      new URL(providers.authorizeUrl('APPLE', trip)).searchParams.get(
        'response_mode',
      ),
    ).toBe('form_post');
    let body = new URLSearchParams();
    jest.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (urlOf(input).endsWith('/auth/keys'))
        return Promise.resolve(
          Response.json({
            keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }],
          }),
        );
      body = init?.body as URLSearchParams;
      return Promise.resolve(
        Response.json({
          id_token: token({
            iss: 'https://appleid.apple.com',
            email: 'x@privaterelay.appleid.com',
            email_verified: 'true',
          }),
          refresh_token: 'apple-refresh',
        }),
      );
    });
    const identity = await providers.identify('APPLE', trip, {
      code: 'c',
      user: '{"name":{"firstName":"Ana","lastName":"Gutiérrez"}}',
    });
    expect(identity).toMatchObject({
      email: 'x@privaterelay.appleid.com',
      firstName: 'Ana',
      lastName: 'Gutiérrez',
    });
    expect(identity.refreshToken).not.toContain('apple-refresh');
    expect(decryptToken(key, identity.refreshToken!)).toBe('apple-refresh');
    const secret = decode(body.get('client_secret')!, { complete: true })!;
    expect(secret.header).toMatchObject({ alg: 'ES256', kid: 'KEY' });
    expect(secret.payload as JwtPayload).toMatchObject({
      iss: 'TEAM',
      sub: 'client',
      aud: 'https://appleid.apple.com',
    });

    // Deleting the account gives that permission back, with the client that got it.
    const revoke = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 400 }));
    expect(await providers.revokeApple(identity.refreshToken!, 'the-app')).toBe(
      true,
    );
    const [address, init] = revoke.mock.lastCall!;
    expect(address).toBe('https://appleid.apple.com/auth/revoke');
    const sent = init?.body as URLSearchParams;
    expect(sent.get('token')).toBe('apple-refresh');
    expect(sent.get('client_id')).toBe('the-app');
    expect(decode(sent.get('client_secret')!)).toMatchObject({
      sub: 'the-app',
    });
    expect(await providers.revokeApple(identity.refreshToken!, 'the-app')).toBe(
      false,
    );
  });

  it('reads the keys again only when an unknown one shows up, at most once a minute', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        Response.json({
          keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }],
        }),
      ),
    );
    const keys = remoteKeys('https://keys.example');
    expect(await keys('k1')).not.toBeNull();
    expect(await keys('k1')).not.toBeNull();
    expect(await keys('other')).toBeNull();
    expect(await keys(undefined)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('addresses', () => {
  it('goes back only to a path of this site', () => {
    expect(safePath('/menu/A/B?live=1#x')).toBe('/menu/A/B?live=1');
    for (const bad of [
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      '/\t/evil.example',
      '/.//evil.example',
      '/ingresar?next=/x',
      'x',
      '',
      null,
      ['/a'],
      `/${'a'.repeat(600)}`,
    ])
      expect(safePath(bad)).toBe('/tiendas');
  });

  it('is offered only at the registered FastPay addresses', () => {
    const saved = { ...process.env };
    process.env.FLASH_CUSTOMER_URL = 'https://app.fastpay.com.bo';
    process.env.FLASH_ALLOWED_ORIGINS = 'https://www.fastpay.com.bo/, bad';
    const at = (headers: Record<string, string>) => signInOrigin({ headers });
    expect(
      at({ host: 'api:3001', 'x-forwarded-host': 'app.fastpay.com.bo' }),
    ).toBe('https://app.fastpay.com.bo');
    expect(at({ host: 'www.fastpay.com.bo' })).toBe(
      'https://www.fastpay.com.bo',
    );
    expect(at({ host: 'ropa.fastpay.com.bo' })).toBeNull();
    expect(at({ 'x-forwarded-host': 'evil.example' })).toBeNull();
    expect(at({})).toBeNull();
    process.env = saved;
  });
});
