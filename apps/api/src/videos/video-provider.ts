import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * R5c video hosting. FLASH_VIDEO_PROVIDER picks it:
 *  - "cloudflare": Cloudflare Stream (direct creator uploads, webhook when ready, iframe player).
 *  - "simulated": the file is kept in our database; for staging and local tests only.
 *  - unset/anything else: videos are disabled (uploads refused, nothing shown).
 */
export type VideoProviderName = 'SIMULATED' | 'CLOUDFLARE';

export const MAX_VIDEO_SECONDS = 60;
// Below the 20 MB nginx request limit.
export const MAX_SIMULATED_BYTES = 18 * 1024 * 1024;
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];

export interface CloudflareConfig {
  accountId: string;
  apiToken: string;
  customerCode: string;
  webhookSecret: string;
}

export function videoProvider(
  env: NodeJS.ProcessEnv = process.env,
): VideoProviderName | null {
  const name = (env.FLASH_VIDEO_PROVIDER || '').trim().toLowerCase();
  if (name === 'simulated') return 'SIMULATED';
  if (name === 'cloudflare' && cloudflareConfig(env)) return 'CLOUDFLARE';
  return null;
}

export function cloudflareConfig(
  env: NodeJS.ProcessEnv = process.env,
): CloudflareConfig | null {
  const c = {
    accountId: (env.CF_STREAM_ACCOUNT_ID || '').trim(),
    apiToken: (env.CF_STREAM_API_TOKEN || '').trim(),
    customerCode: (env.CF_STREAM_CUSTOMER_CODE || '').trim(),
    webhookSecret: (env.CF_STREAM_WEBHOOK_SECRET || '').trim(),
  };
  return c.accountId && c.apiToken && /^[a-z0-9]+$/i.test(c.customerCode)
    ? c
    : null;
}

/** How the store plays a video. */
export function playback(
  provider: VideoProviderName,
  id: string,
  uid: string | null,
  env: NodeJS.ProcessEnv = process.env,
) {
  if (provider === 'CLOUDFLARE' && uid) {
    const code = cloudflareConfig(env)?.customerCode;
    const base = `https://customer-${code}.cloudflarestream.com/${encodeURIComponent(uid)}`;
    return {
      kind: 'iframe' as const,
      src: `${base}/iframe?muted=true&loop=true&autoplay=true&controls=false&preload=auto`,
      posterUrl: `${base}/thumbnails/thumbnail.jpg?time=1s&height=640`,
    };
  }
  return {
    kind: 'file' as const,
    src: `/api/v1/catalog/videos/${id}/file`,
    posterUrl: null,
  };
}

/** First bytes of an MP4/MOV ("ftyp" box) or WEBM (EBML header). */
export function sniffVideo(bytes: Buffer): string | null {
  if (bytes.length >= 12 && bytes.toString('latin1', 4, 8) === 'ftyp')
    return bytes.toString('latin1', 8, 10) === 'qt'
      ? 'video/quicktime'
      : 'video/mp4';
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  )
    return 'video/webm';
  return null;
}

/** Parses an HTTP Range header ("bytes=a-b") for a file of `size` bytes. */
export function parseRange(
  header: string | undefined,
  size: number,
): { start: number; end: number } | null | 'invalid' {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (!m[1] && !m[2])) return 'invalid';
  let start: number;
  let end: number;
  if (!m[1]) {
    const suffix = Number(m[2]);
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  }
  if (start > end || start >= size) return 'invalid';
  return { start, end };
}

/**
 * Cloudflare Stream webhook signature: header "Webhook-Signature: time=<unix>,sig1=<hex>", where
 * sig1 = HMAC-SHA256(secret, "<time>.<raw body>"). Rejects signatures older than 5 minutes.
 */
export function verifyCloudflareSignature(
  header: string | undefined,
  rawBody: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(
    header.split(',').map((p) => {
      const i = p.indexOf('=');
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()];
    }),
  );
  const time = Number(parts.time);
  if (!Number.isInteger(time) || Math.abs(nowSeconds - time) > 300)
    return false;
  const expected = createHmac('sha256', secret)
    .update(`${parts.time}.${rawBody}`)
    .digest('hex');
  const got = String(parts.sig1 || '');
  return (
    got.length === expected.length &&
    timingSafeEqual(Buffer.from(got), Buffer.from(expected))
  );
}

/** Asks Stream for a one-time upload URL limited to MAX_VIDEO_SECONDS. */
export async function cloudflareDirectUpload(
  c: CloudflareConfig,
  meta: Record<string, string>,
  fetchImpl: typeof fetch = fetch,
): Promise<{ uid: string; uploadUrl: string }> {
  const res = await fetchImpl(
    `https://api.cloudflare.com/client/v4/accounts/${c.accountId}/stream/direct_upload`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${c.apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        maxDurationSeconds: MAX_VIDEO_SECONDS,
        requireSignedURLs: false,
        meta,
      }),
    },
  );
  const body = (await res.json().catch(() => null)) as {
    success?: boolean;
    result?: { uid?: string; uploadURL?: string };
  } | null;
  if (!res.ok || !body?.success || !body.result?.uid || !body.result.uploadURL)
    throw new Error(`Cloudflare Stream direct_upload failed (${res.status})`);
  return { uid: body.result.uid, uploadUrl: body.result.uploadURL };
}

/** Best effort: removes the video from Stream. */
export async function cloudflareDelete(
  c: CloudflareConfig,
  uid: string,
  fetchImpl: typeof fetch = fetch,
) {
  await fetchImpl(
    `https://api.cloudflare.com/client/v4/accounts/${c.accountId}/stream/${encodeURIComponent(uid)}`,
    { method: 'DELETE', headers: { Authorization: `Bearer ${c.apiToken}` } },
  ).catch(() => undefined);
}
