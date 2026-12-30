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
  return (
    !!m &&
    (storeSubdomainFromHost(m[1]) !== null || activeCustomHosts.has(m[1]))
  );
}

/**
 * ACTIVE business custom domains (e.g. tienda.boutiquelisbeth.com), kept fresh by CustomDomainsService.
 * Only domains verified by the provider are here, so they are first-party store origins too.
 */
const activeCustomHosts = new Set<string>();
export function setActiveCustomHosts(hosts: Iterable<string>) {
  activeCustomHosts.clear();
  for (const h of hosts) activeCustomHosts.add(h.toLowerCase());
}

const HOSTNAME = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** Problem with a custom domain a business wants, or null when it can be added. */
export function customDomainProblem(value: string): string | null {
  if (value.length > 253 || !HOSTNAME.test(value))
    return 'Escribe solo el dominio, por ejemplo tienda.minegocio.com (sin https:// ni barras).';
  if (
    value === STORE_BASE_DOMAIN ||
    value.endsWith(`.${STORE_BASE_DOMAIN}`) ||
    /(^|\.)(flashcommerce|fastpay)\.[a-z.]+$/.test(value) ||
    /(^|\.)(cloudflare|cloudflarestream)\.com$/.test(value)
  )
    return 'Ese dominio pertenece a la plataforma. Usa un dominio del negocio.';
  return null;
}

/** Normalises what an operator typed ("https://Tienda.Com/" → "tienda.com"). */
export function normalizeHostname(input: unknown): string {
  return typeof input === 'string'
    ? input
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/\/.*$/, '')
        .replace(/\.$/, '')
    : '';
}

export function storeUrl(subdomain: string, staging: boolean): string {
  return `https://${subdomain}${staging ? '-staging' : ''}.${STORE_BASE_DOMAIN}`;
}

/** Where a store lives. Read it with STORE_ADDRESS_COLUMNS. */
export interface StoreAddress {
  store_subdomain: string | null;
  store_custom_host: string | null;
}

/** For a query with `public.tenants t`. A simulated domain does not open in a browser, and one that stopped
 * answering would lead nowhere: neither is an address. */
export const STORE_ADDRESS_COLUMNS = `t.store_subdomain,
  (select d.hostname from public.tenant_custom_domains d
    where d.tenant_id = t.id and d.status = 'ACTIVE' and d.provider = 'CLOUDFLARE'
      and d.unreachable_since is null
    order by d.activated_at, d.hostname limit 1) as store_custom_host`;

/**
 * The origin customers use to enter a store: its own domain, or else its subdomain, in the environment of
 * `customerUrl` (FLASH_CUSTOMER_URL). Null when there is none, or outside the platform domain (local, tests):
 * there the store opens by its path.
 */
export function storeOrigin(
  customerUrl: string | undefined,
  address: StoreAddress,
): string | null {
  let host: string;
  try {
    host = new URL(customerUrl?.trim() ?? '').hostname;
  } catch {
    return null;
  }
  if (host !== STORE_BASE_DOMAIN && !host.endsWith(`.${STORE_BASE_DOMAIN}`))
    return null;
  if (address.store_custom_host) return `https://${address.store_custom_host}`;
  if (!address.store_subdomain) return null;
  const staging =
    host === `staging.${STORE_BASE_DOMAIN}` ||
    host.endsWith(`-staging.${STORE_BASE_DOMAIN}`);
  return storeUrl(address.store_subdomain, staging);
}
