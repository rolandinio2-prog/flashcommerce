import { createVerify, generateKeyPairSync } from 'node:crypto';

import { apnsConfig, apnsJwt, apnsPayload, apnsTokenIsDead } from './apns';
import { pushProvider } from './push-provider';

const { privateKey, publicKey } = generateKeyPairSync('ec', {
  namedCurve: 'prime256v1',
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const env = {
  FLASH_PUSH_PROVIDER: 'fcm',
  APNS_KEY_ID: 'ABC123DEFG',
  APNS_TEAM_ID: 'TEAM123456',
  // As in the env file: one line, newlines written as a backslash and "n".
  APNS_PRIVATE_KEY: privateKey.replace(/\n/g, '\\n'),
};

describe('apns', () => {
  it('needs key id, team id and key; enables push without FCM', () => {
    expect(apnsConfig({})).toBeNull();
    expect(apnsConfig({ ...env, APNS_HOST: 'evil.example.com' })).toBeNull();
    const c = apnsConfig(env)!;
    expect(env.APNS_PRIVATE_KEY).not.toContain('\n');
    expect(c.privateKey).toBe(privateKey.trim());
    expect(c.host).toBe('api.push.apple.com');
    expect(c.driverTopic).toBe('bo.com.fastpay.repartidor');
    expect(pushProvider(env)).toBe('FCM');
  });

  it('signs an ES256 provider token Apple can verify', () => {
    const jwt = apnsJwt(apnsConfig(env)!, 1_800_000_000);
    const [h, p, s] = jwt.split('.');
    expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({
      alg: 'ES256',
      kid: 'ABC123DEFG',
    });
    expect(JSON.parse(Buffer.from(p, 'base64url').toString())).toEqual({
      iss: 'TEAM123456',
      iat: 1_800_000_000,
    });
    const v = createVerify('SHA256');
    v.update(`${h}.${p}`);
    expect(
      v.verify(
        { key: publicKey, dsaEncoding: 'ieee-p1363' },
        Buffer.from(s, 'base64url'),
      ),
    ).toBe(true);
  });

  it('sends an alert with the data at the top level', () => {
    expect(
      apnsPayload({
        title: 'Nuevo envío',
        body: 'Mr. Pollo',
        data: { deliveryId: 'x' },
        tag: 'd-1',
      }),
    ).toEqual({
      aps: {
        alert: { title: 'Nuevo envío', body: 'Mr. Pollo' },
        sound: 'default',
        'interruption-level': 'time-sensitive',
        'thread-id': 'd-1',
      },
      deliveryId: 'x',
    });
  });

  it('does not mark customer notices as time-sensitive', () => {
    expect(
      apnsPayload(
        { title: 'Boutique Lisbeth está en vivo', body: 'x', data: {} },
        'CUSTOMER',
      ).aps,
    ).not.toHaveProperty('interruption-level');
  });

  it('recognizes dead tokens', () => {
    expect(apnsTokenIsDead(410, '{"reason":"Unregistered"}')).toBe(true);
    expect(apnsTokenIsDead(400, '{"reason":"BadDeviceToken"}')).toBe(true);
    expect(apnsTokenIsDead(403, '{"reason":"InvalidProviderToken"}')).toBe(
      false,
    );
  });
});
