import { isIPv6 } from 'node:net';

/**
 * Who may tell the API the visitor's address in X-Forwarded-For.
 *
 * Every production path ends in private hops: Cloudflare -> tunnel -> nginx (127.0.0.1) -> the web
 * container -> the API, or nginx -> the API. Express reads the header from the right and stops at the
 * first address that is not one of these, which is the one Cloudflare added. What a visitor writes in
 * the header stays further left and is ignored. Never use `true` here: it would trust that text.
 */
export const TRUSTED_PROXIES = ['loopback', 'linklocal', 'uniquelocal'];

/** Rate limit key: one IPv4 address, or the /64 that an IPv6 connection receives. */
export function clientIpKey(ip: string | undefined): string {
  const address = (ip ?? '').split('%')[0].toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address);
  if (mapped) return mapped[1];
  if (!isIPv6(address)) return address || 'unknown';

  const [head, tail] = address.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups =
    tail === undefined
      ? left
      : [
          ...left,
          ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill(
            '0',
          ),
          ...right,
        ];
  return `${groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':')}::/64`;
}
