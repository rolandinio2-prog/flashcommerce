import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

export type CodePurpose =
  | 'LOGIN'
  | 'VERIFY_PHONE'
  | 'VERIFY_EMAIL'
  | 'CHANGE_PHONE'
  | 'DELETE_ACCOUNT'
  /** FastPay Envíos E1: the driver app. A buyer's code never opens it, nor the other way round. */
  | 'DRIVER_LOGIN';
export type CodeChannel = 'WHATSAPP' | 'SMS' | 'EMAIL';

export const CODE_TTL_SECONDS = 5 * 60;
export const CODE_RESEND_SECONDS = 60;
export const CODE_MAX_ATTEMPTS = 5;
export const CODE_LOCK_SECONDS = 15 * 60;

/** Bolivian mobile in its local form (8 digits, starts with 6 or 7), or null. */
export function bolivianMobile(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 25) return null;
  const digits = value.replace(/[\s().-]/g, '').replace(/^(?:\+|00)?591/, '');
  return /^[67]\d{7}$/.test(digits) ? digits : null;
}

/** An email address in lower case, or null. */
export function emailAddress(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.normalize('NFC').trim().toLowerCase();
  return email.length <= 254 &&
    /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(email)
    ? email
    : null;
}

/** For logs: never the whole number. */
export function maskPhone(phone: string): string {
  return `•••• ${phone.slice(-4)}`;
}

export function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/**
 * Six digits are guessed in a moment from a plain hash, so the stored value needs the server's key. It is
 * tied to one code, one phone and one purpose, and an emailed code to its address.
 */
export function codeHash(
  key: string,
  input: {
    id: string;
    phone: string;
    purpose: CodePurpose;
    code: string;
    email?: string | null;
  },
): string {
  const to = input.email ? `:${input.email}` : '';
  return createHmac('sha256', key)
    .update(
      `${input.purpose}:${input.phone}:${input.id}:${input.code}${to}`,
      'utf8',
    )
    .digest('hex');
}

export function sameHash(left: string, right: string): boolean {
  const a = Buffer.from(left, 'hex');
  const b = Buffer.from(right, 'hex');
  return a.length === 32 && a.length === b.length && timingSafeEqual(a, b);
}

export interface SendHistory {
  /** Ages in seconds of the codes sent to this phone (or to this email address) in the last 24 hours. */
  phone: number[];
  /** Age in seconds of the newest code that still works, if any. A used code does not make anyone wait. */
  live: number | null;
  /** Ages in seconds of the requests from this address in the last 24 hours. */
  ip: number[];
}

const HOUR = 3600;
const DAY = 24 * HOUR;
// Mobile networks in Bolivia put many customers behind one address, so its limits are wide.
const LIMITS = {
  phone: [
    { max: 5, seconds: HOUR },
    { max: 10, seconds: DAY },
  ],
  ip: [
    { max: 30, seconds: HOUR },
    { max: 150, seconds: DAY },
  ],
};

/** Seconds to wait before another code may be sent; 0 when it may go now. */
export function sendWait(history: SendHistory): {
  seconds: number;
  reason: 'COOLDOWN' | 'LIMIT' | null;
} {
  let limit = 0;
  for (const key of ['phone', 'ip'] as const)
    for (const { max, seconds } of LIMITS[key]) {
      const inside = history[key]
        .filter((age) => age < seconds)
        .sort((a, b) => a - b);
      // Room opens when the max-th newest leaves the window.
      if (inside.length >= max)
        limit = Math.max(limit, Math.ceil(seconds - inside[max - 1]));
    }
  if (limit) return { seconds: limit, reason: 'LIMIT' };
  const last = history.live ?? Infinity;
  return last < CODE_RESEND_SECONDS
    ? { seconds: Math.ceil(CODE_RESEND_SECONDS - last), reason: 'COOLDOWN' }
    : { seconds: 0, reason: null };
}
