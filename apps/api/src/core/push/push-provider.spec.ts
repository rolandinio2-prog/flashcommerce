import { createVerify, generateKeyPairSync } from 'node:crypto';

import {
  fcmAssertion,
  fcmBody,
  fcmConfig,
  fcmTokenIsDead,
  pushProvider,
} from './push-provider';
import { assignedMessage } from './push.service';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const fcmEnv = {
  FLASH_PUSH_PROVIDER: 'fcm',
  FCM_PROJECT_ID: 'fastpay-test',
  FCM_CLIENT_EMAIL: 'push@fastpay-test.iam.gserviceaccount.com',
  FCM_PRIVATE_KEY: privateKey.replace(/\n/g, '\\n'),
};

describe('push provider', () => {
  it('is disabled unless configured', () => {
    expect(pushProvider({})).toBeNull();
    expect(pushProvider({ FLASH_PUSH_PROVIDER: 'other' })).toBeNull();
    expect(pushProvider({ FLASH_PUSH_PROVIDER: 'fcm' })).toBeNull();
    expect(pushProvider({ FLASH_PUSH_PROVIDER: ' Simulated ' })).toBe(
      'SIMULATED',
    );
    expect(pushProvider(fcmEnv)).toBe('FCM');
  });

  it('unescapes the private key and signs a valid assertion', () => {
    const config = fcmConfig(fcmEnv)!;
    expect(config.privateKey).toContain('\n');
    const jwt = fcmAssertion(config, 1_800_000_000);
    const [header, claims, signature] = jwt.split('.');
    const verifier = createVerify('RSA-SHA256');
    verifier.update(`${header}.${claims}`);
    expect(
      verifier.verify(publicKey, Buffer.from(signature, 'base64url')),
    ).toBe(true);
    const body = JSON.parse(
      Buffer.from(claims, 'base64url').toString(),
    ) as Record<string, unknown>;
    expect(body).toMatchObject({
      iss: fcmEnv.FCM_CLIENT_EMAIL,
      aud: 'https://oauth2.googleapis.com/token',
      exp: 1_800_003_600,
    });
  });

  it('sends Android a high-priority data-only message the app shows itself', () => {
    const body = fcmBody('tok', { title: 'T', body: 'B', data: { kind: 'X' }, tag: 'delivery-1' });
    expect(body.message).toEqual({
      token: 'tok',
      data: { kind: 'X', title: 'T', body: 'B', tag: 'delivery-1' },
      android: { priority: 'HIGH', ttl: '600s' },
    });
    expect(fcmBody('tok', { title: 'T', body: 'B', data: {} }).message.data).toEqual({ title: 'T', body: 'B' });
  });

  it('sends iOS a time-sensitive alert', () => {
    const body = fcmBody('tok', { title: 'T', body: 'B', data: { kind: 'X' } }, 'IOS');
    expect(body.message).toMatchObject({
      notification: { title: 'T', body: 'B' },
      data: { kind: 'X' },
      apns: { payload: { aps: { 'interruption-level': 'time-sensitive' } } },
    });
  });

  it('builds a glanceable assignment notice', () => {
    const m = assignedMessage('d-1', 'Sucursal', {
      order_number: '62',
      pickup: 'Mr. Pollo Central',
      address: 'Av. Busch 123',
      cash: '45.5',
      currency: 'BOB',
    });
    expect(m.title).toBe('Nuevo envío asignado · Pedido #62');
    expect(m.body).toBe(
      'Recoge en Mr. Pollo Central → Lleva a Av. Busch 123. Cobra Bs 45.50 al entregar. Toca para verlo y aceptarlo.',
    );
    expect(m.data).toEqual({ kind: 'DELIVERY_ASSIGNED', deliveryId: 'd-1', orderNumber: '62' });
    expect(m.tag).toBe('delivery-d-1');
    expect(assignedMessage('d-2', null).body).toBe('Tienes un envío nuevo. Toca para verlo y aceptarlo.');
  });

  it('recognises dead tokens', () => {
    expect(fcmTokenIsDead(404, '')).toBe(true);
    expect(fcmTokenIsDead(400, '{"errorCode":"UNREGISTERED"}')).toBe(true);
    expect(
      fcmTokenIsDead(
        400,
        'The registration token is not a valid FCM registration token',
      ),
    ).toBe(true);
    expect(fcmTokenIsDead(500, 'internal')).toBe(false);
    expect(fcmTokenIsDead(401, 'auth')).toBe(false);
  });
});
