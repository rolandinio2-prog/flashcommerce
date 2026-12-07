import { createSign } from 'node:crypto';

import { apnsConfig } from './apns';

/**
 * M2 push. FLASH_PUSH_PROVIDER picks the sender:
 *  - "fcm": Firebase Cloud Messaging HTTP v1 (Android, and iOS through APNs). Needs FCM_PROJECT_ID,
 *    FCM_CLIENT_EMAIL and FCM_PRIVATE_KEY from a Firebase service account ("\n" may be escaped).
 *  - "simulated": nothing leaves the server; the message is only recorded. Staging and local tests.
 *  - unset/anything else: push disabled (devices still register, nothing is sent).
 */
export type PushProviderName = 'SIMULATED' | 'FCM';

export interface FcmConfig {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

export interface PushMessage {
  title: string;
  body: string;
  data: Record<string, string>;
  /** Same tag = the phone replaces the previous notice instead of stacking a duplicate. */
  tag?: string;
  /**
   * Android only: 'system' lets Android show it on this channel (customer app: order updates);
   * otherwise it goes data-only and the driver app shows it itself (incoming-call style).
   */
  androidChannel?: string;
}

/** UNREGISTERED: the token is dead (app removed, data cleared) and the device must be disabled. */
export type PushSendResult =
  { ok: true } | { ok: false; unregistered: boolean; error: string };

export function pushProvider(
  env: NodeJS.ProcessEnv = process.env,
): PushProviderName | null {
  const name = (env.FLASH_PUSH_PROVIDER || '').trim().toLowerCase();
  if (name === 'simulated') return 'SIMULATED';
  // "fcm" = real push: Android through FCM, iOS through APNs (either may be configured alone).
  if (name === 'fcm' && (fcmConfig(env) || apnsConfig(env))) return 'FCM';
  return null;
}

export function fcmConfig(
  env: NodeJS.ProcessEnv = process.env,
): FcmConfig | null {
  const c = {
    projectId: (env.FCM_PROJECT_ID || '').trim(),
    clientEmail: (env.FCM_CLIENT_EMAIL || '').trim(),
    privateKey: (env.FCM_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim(),
  };
  return /^[a-z0-9-]+$/.test(c.projectId) &&
    c.clientEmail.includes('@') &&
    c.privateKey.includes('PRIVATE KEY')
    ? c
    : null;
}

const b64url = (s: string | Buffer) => Buffer.from(s).toString('base64url');

/** Signed service-account assertion for Google's OAuth token endpoint. */
export function fcmAssertion(c: FcmConfig, nowSeconds: number): string {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(
    JSON.stringify({
      iss: c.clientEmail,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSeconds,
      exp: nowSeconds + 3600,
    }),
  );
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${b64url(signer.sign(c.privateKey))}`;
}

/**
 * FCM v1 body, high priority so a driver notice wakes the phone.
 *  - Android: data-only. The driver app's own messaging service always receives it (even closed) and
 *    shows it like an incoming call: full-screen over the lock screen, ringing (title/body/tag in data).
 *  - iOS: a regular alert, time-sensitive so it breaks through Focus.
 */
export function fcmBody(
  token: string,
  m: PushMessage,
  platform: 'ANDROID' | 'IOS' = 'ANDROID',
) {
  if (platform === 'IOS') {
    return {
      message: {
        token,
        notification: { title: m.title, body: m.body },
        data: m.data,
        apns: {
          headers: { 'apns-priority': '10' },
          payload: {
            aps: { sound: 'default', 'interruption-level': 'time-sensitive' },
          },
        },
      },
    };
  }
  if (m.androidChannel) {
    // Customer app: a regular notification Android shows itself (tap opens the app with the data).
    return {
      message: {
        token,
        notification: { title: m.title, body: m.body },
        data: m.data,
        android: {
          priority: 'HIGH',
          ttl: '3600s',
          notification: {
            channel_id: m.androidChannel,
            notification_priority: 'PRIORITY_HIGH',
            visibility: 'PUBLIC',
            color: '#0234B4',
            ...(m.tag ? { tag: m.tag } : {}),
          },
        },
      },
    };
  }
  return {
    message: {
      token,
      data: {
        ...m.data,
        title: m.title,
        body: m.body,
        ...(m.tag ? { tag: m.tag } : {}),
      },
      android: { priority: 'HIGH', ttl: '600s' },
    },
  };
}

/** FCM says a token is dead with 404 UNREGISTERED (or 400 for a malformed token). */
export function fcmTokenIsDead(status: number, errorBody: string): boolean {
  return (
    status === 404 ||
    errorBody.includes('UNREGISTERED') ||
    (status === 400 && errorBody.includes('registration token'))
  );
}
