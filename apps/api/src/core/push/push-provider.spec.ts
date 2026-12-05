import { createVerify, generateKeyPairSync } from 'node:crypto';

import {
  fcmAssertion,
  fcmBody,
  fcmConfig,
  fcmTokenIsDead,
  pushProvider,
} from './push-provider';
import { assignedMessage, orderStatusMessage } from './push.service';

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
    const body = fcmBody('tok', {
      title: 'T',
      body: 'B',
      data: { kind: 'X' },
      tag: 'delivery-1',
    });
    expect(body.message).toEqual({
      token: 'tok',
      data: { kind: 'X', title: 'T', body: 'B', tag: 'delivery-1' },
      android: { priority: 'HIGH', ttl: '600s' },
    });
    expect(
      fcmBody('tok', { title: 'T', body: 'B', data: {} }).message.data,
    ).toEqual({ title: 'T', body: 'B' });
  });

  it('sends iOS a time-sensitive alert', () => {
    const body = fcmBody(
      'tok',
      { title: 'T', body: 'B', data: { kind: 'X' } },
      'IOS',
    );
    expect(body.message).toMatchObject({
      notification: { title: 'T', body: 'B' },
      data: { kind: 'X' },
      apns: { payload: { aps: { 'interruption-level': 'time-sensitive' } } },
    });
  });

  it('writes whole cash amounts without decimals', () => {
    const m = assignedMessage('d-2', 'Sucursal', {
      order_number: '72',
      pickup: null,
      address: 'Calle Libertad 310',
      cash: '66.00',
      currency: 'BOB',
    });
    expect(m.body).toBe(
      'Recoge en Sucursal. Lleva a Calle Libertad 310. Cobra Bs 66 al entregar. Toca para verlo y aceptarlo.',
    );
  });

  it('builds a glanceable assignment notice', () => {
    const m = assignedMessage('d-1', 'Sucursal', {
      order_number: '62',
      pickup: 'Mr. Pollo Central',
      address: 'Av. Busch 123',
      cash: '45.5',
      currency: 'BOB',
    });
    expect(m.title).toBe('Nuevo envío asignado, pedido #62');
    expect(m.body).toBe(
      'Recoge en Mr. Pollo Central. Lleva a Av. Busch 123. Cobra Bs 45.50 al entregar. Toca para verlo y aceptarlo.',
    );
    expect(m.data).toEqual({
      kind: 'DELIVERY_ASSIGNED',
      deliveryId: 'd-1',
      orderNumber: '62',
    });
    expect(m.tag).toBe('delivery-d-1');
    expect(assignedMessage('d-2', null).body).toBe(
      'Tienes un envío nuevo. Toca para verlo y aceptarlo.',
    );
  });

  it('sends the customer app a system notification on the order channel', () => {
    const body = fcmBody('tok', {
      title: 'T',
      body: 'B',
      data: { kind: 'ORDER_STATUS' },
      tag: 'order-1',
      androidChannel: 'pedidos',
    });
    expect(body.message).toMatchObject({
      notification: { title: 'T', body: 'B' },
      data: { kind: 'ORDER_STATUS' },
      android: {
        priority: 'HIGH',
        notification: {
          channel_id: 'pedidos',
          tag: 'order-1',
          visibility: 'PUBLIC',
        },
      },
    });
  });

  it('tells the customer each order milestone', () => {
    const order = {
      order_number: '68',
      tracking_token: 'tk',
      order_type: 'DELIVERY',
      store: 'Mr. Pollo',
      cash: '148',
      currency: 'BOB',
    };
    expect(orderStatusMessage('CONFIRMED', order)?.title).toBe(
      'Pedido #68 confirmado',
    );
    expect(orderStatusMessage('DELIVERY_EN_ROUTE', order)?.body).toBe(
      'Pedido #68 de Mr. Pollo va hacia tu dirección. Ten a mano Bs 148 en efectivo.',
    );
    expect(
      orderStatusMessage('DELIVERY_EN_ROUTE', { ...order, cash: '45.5' })?.body,
    ).toBe(
      'Pedido #68 de Mr. Pollo va hacia tu dirección. Ten a mano Bs 45.50 en efectivo.',
    );
    expect(
      orderStatusMessage('READY', {
        ...order,
        order_type: 'TAKEAWAY',
        cash: null,
      })?.title,
    ).toBe('Pedido #68 listo para retirar');
    const done = orderStatusMessage('COMPLETED', order)!;
    expect(done.data).toEqual({
      kind: 'ORDER_STATUS',
      status: 'COMPLETED',
      trackingToken: 'tk',
      url: '/track/tk',
    });
    expect(done.androidChannel).toBe('pedidos');
    expect(orderStatusMessage('PENDING', order)).toBeNull();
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
