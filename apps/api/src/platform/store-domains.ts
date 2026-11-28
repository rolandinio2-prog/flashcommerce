/**
 * R4d store addresses. A business store lives at https://<subdomain>.<base> (production) or
 * https://<subdomain>-staging.<base> (staging); <base> is fastpay.com.bo unless FLASH_STORE_BASE_DOMAIN
 * says otherwise. Only one DNS level is used so Cloudflare's universal certificate covers it.
 */
export const STORE_BASE_DOMAIN = (
  process.env.FLASH_STORE_BASE_DOMAIN ?? 'fastpay.com.bo'
)
  .trim()
  .toLowerCase();

/** Names used by the platform itself or likely to confuse customers. */
export const RESERVED_SUBDOMAINS = new Set([
  'app',
  'ops',
  'admin',
  'api',
  'driver',
  'drivers',
  'q',
  'realtime',
  'staging',
  'staging-driver',
  'www',
  'mail',
  'smtp',
  'ftp',
  'cdn',
  'static',
  'assets',
  'media',
  'img',
  'images',
  'platform',
  'consola',
  'console',
  'panel',
  'soporte',
  'support',
  'help',
  'ayuda',
  'status',
  'blog',
  'docs',
  'dev',
  'test',
  'demo',
  'beta',
  'preview',
  'auth',
  'login',
  'account',
  'cuenta',
  'pagos',
  'payments',
  'pay',
  'qr',
  'bcp',
  'fastpay',
  'flashcommerce',
  'delivery',
  'live',
  'tienda',
  'store',
  'shop',
  'menu',
  'tracking',
  'seguimiento',
  'kong',
  'supabase',
]);

const FORMAT = /^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/;

/** Validation error message, or null when the subdomain can be assigned. */
export function subdomainProblem(value: string): string | null {
  if (!FORMAT.test(value) || value.includes('--'))
    return 'Usa de 1 a 40 letras minúsculas, números o guiones (sin empezar ni terminar con guion).';
  if (value.endsWith('-staging')) return 'No puede terminar en "-staging".';
  if (RESERVED_SUBDOMAINS.has(value))
    return 'Ese nombre está reservado por la plataforma.';
  return null;
}

/** The store subdomain in a request host, e.g. "ropa0001" from "ropa0001-staging.fastpay.com.bo". */
export function storeSubdomainFromHost(
  host: string | undefined | null,
): string | null {
  const h = (host ?? '').split(':')[0].trim().toLowerCase();
  const suffix = `.${STORE_BASE_DOMAIN}`;
  if (!h.endsWith(suffix)) return null;
  const label = h.slice(0, -suffix.length).replace(/-staging$/, '');
  if (label.includes('.') || subdomainProblem(label)) return null;
  return label;
}

/**
 * Browser origins of business stores (any one-level https subdomain of the base domain that is not
 * reserved). The platform controls that DNS zone, so these are first-party origins.
 */
export function isStoreOrigin(origin: string | undefined | null): boolean {
  const m = /^https:\/\/([^/:]+)$/.exec((origin ?? '').trim().toLowerCase());
  return !!m && storeSubdomainFromHost(m[1]) !== null;
}

export function storeUrl(subdomain: string, staging: boolean): string {
  return `https://${subdomain}${staging ? '-staging' : ''}.${STORE_BASE_DOMAIN}`;
}
