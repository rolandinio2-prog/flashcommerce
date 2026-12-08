import { createSign } from 'node:crypto';
import { connect } from 'node:http2';

import type { PushMessage, PushSendResult } from './push-provider';

/**
 * iOS push straight to Apple (APNs), with the team's .p8 key: the iOS apps hand the API their APNs
 * device token, so they need no Firebase SDK. Android keeps going through FCM.
 *  - APNS_KEY_ID, APNS_TEAM_ID, APNS_PRIVATE_KEY (the .p8 content, "\n" may be escaped).
 *  - APNS_HOST: api.push.apple.com (default: TestFlight and App Store builds) or
 *    api.sandbox.push.apple.com (builds installed from Xcode).
 *  - The topic is the bundle id of the app that registered the token: the driver app for driver
 *    devices, the customer app otherwise (APNS_DRIVER_TOPIC / APNS_CUSTOMER_TOPIC override them).
 */
export interface ApnsConfig {
  keyId: string;
  teamId: string;
  privateKey: string;
  host: string;
  driverTopic: string;
  customerTopic: string;
}

export function apnsConfig(
  env: NodeJS.ProcessEnv = process.env,
): ApnsConfig | null {
  const c = {
    keyId: (env.APNS_KEY_ID || '').trim(),
    teamId: (env.APNS_TEAM_ID || '').trim(),
    privateKey: (env.APNS_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim(),
    host: (env.APNS_HOST || 'api.push.apple.com').trim(),
    driverTopic: (env.APNS_DRIVER_TOPIC || 'bo.com.fastpay.repartidor').trim(),
    customerTopic: (env.APNS_CUSTOMER_TOPIC || 'bo.com.fastpay.app').trim(),
  };
  return /^[A-Z0-9]{10}$/.test(c.keyId) &&
    /^[A-Z0-9]{10}$/.test(c.teamId) &&
    c.privateKey.includes('PRIVATE KEY') &&
    /^api(\.sandbox)?\.push\.apple\.com$/.test(c.host)
    ? c
    : null;
}

/** Provider token (ES256 JWT). Apple accepts one for up to an hour and refuses a new one every request. */
export function apnsJwt(c: ApnsConfig, nowSeconds: number): string {
  const b64 = (o: object) =>
    Buffer.from(JSON.stringify(o)).toString('base64url');
  const input = `${b64({ alg: 'ES256', kid: c.keyId })}.${b64({ iss: c.teamId, iat: nowSeconds })}`;
  const signer = createSign('SHA256');
  signer.update(input);
  const sig = signer.sign({ key: c.privateKey, dsaEncoding: 'ieee-p1363' });
  return `${input}.${sig.toString('base64url')}`;
}

/**
 * Alert payload with the data keys at the top level. Only drivers' notices are time-sensitive (a new
 * delivery breaks through Focus); customers' notices are promotional and respect Focus and Sleep.
 */
export function apnsPayload(
  m: PushMessage,
  audience: 'DRIVER' | 'CUSTOMER' = 'DRIVER',
) {
  return {
    aps: {
      alert: { title: m.title, body: m.body },
      sound: 'default',
      ...(audience === 'DRIVER'
        ? { 'interruption-level': 'time-sensitive' }
        : {}),
      ...(m.tag ? { 'thread-id': m.tag } : {}),
    },
    ...m.data,
  };
}

/** 410 Unregistered, or a token Apple does not know for this app/environment. */
export function apnsTokenIsDead(status: number, body: string): boolean {
  return (
    status === 410 ||
    (status === 400 && /BadDeviceToken|DeviceTokenNotForTopic/.test(body))
  );
}

let cachedJwt: { value: string; issuedAt: number } | null = null;

export async function sendApns(
  c: ApnsConfig,
  token: string,
  m: PushMessage,
  audience: 'DRIVER' | 'CUSTOMER',
): Promise<PushSendResult> {
  if (!/^[0-9a-f]{64,200}$/i.test(token))
    return {
      ok: false,
      unregistered: true,
      error: 'APNs: not an APNs device token',
    };
  const now = Math.floor(Date.now() / 1000);
  if (!cachedJwt || now - cachedJwt.issuedAt > 40 * 60)
    cachedJwt = { value: apnsJwt(c, now), issuedAt: now };
  const headers = {
    ':method': 'POST',
    ':path': `/3/device/${token}`,
    authorization: `bearer ${cachedJwt.value}`,
    'apns-topic': audience === 'DRIVER' ? c.driverTopic : c.customerTopic,
    'apns-push-type': 'alert',
    'apns-priority': '10',
    'apns-expiration': String(now + 600),
    ...(m.tag ? { 'apns-collapse-id': m.tag.slice(0, 64) } : {}),
    'content-type': 'application/json',
  };
  return new Promise((resolve) => {
    const session = connect(`https://${c.host}`);
    const done = (r: PushSendResult) => {
      session.close();
      resolve(r);
    };
    session.on('error', (e: Error) =>
      done({ ok: false, unregistered: false, error: `APNs: ${e.message}` }),
    );
    session.setTimeout(10_000, () =>
      done({ ok: false, unregistered: false, error: 'APNs: timeout' }),
    );
    const req = session.request(headers);
    let status = 0;
    let body = '';
    req.setEncoding('utf8');
    req.on('response', (h) => (status = Number(h[':status'])));
    req.on('data', (d: string) => (body += d));
    req.on('end', () =>
      status === 200
        ? done({ ok: true })
        : done({
            ok: false,
            unregistered: apnsTokenIsDead(status, body),
            error: `APNs ${status}: ${body}`,
          }),
    );
    req.on('error', (e: Error) =>
      done({ ok: false, unregistered: false, error: `APNs: ${e.message}` }),
    );
    req.end(JSON.stringify(apnsPayload(m, audience)));
  });
}
