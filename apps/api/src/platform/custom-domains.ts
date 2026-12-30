/**
 * Custom domain provider. FLASH_DOMAIN_PROVIDER picks it:
 *  - "cloudflare": Cloudflare for SaaS custom hostnames on the platform zone (CF_SAAS_ZONE_ID,
 *    CF_SAAS_API_TOKEN). Cloudflare checks ownership and issues the certificate.
 *  - "simulated": no DNS or certificate; a check activates the domain. Staging and local only.
 *  - unset/anything else: custom domains are disabled.
 * FLASH_STORE_CNAME_TARGET is the name businesses point their domain to (e.g. tiendas.fastpay.com.bo).
 */
export type DomainProviderName = 'SIMULATED' | 'CLOUDFLARE';

export interface DnsRecord {
  type: 'CNAME' | 'TXT';
  name: string;
  value: string;
  purpose: 'routing' | 'ownership' | 'certificate';
}

export interface ProviderState {
  providerId: string | null;
  status: 'PENDING' | 'ACTIVE' | 'FAILED';
  sslStatus: string | null;
  records: DnsRecord[];
  error: string | null;
}

export function domainProvider(
  env: NodeJS.ProcessEnv = process.env,
): DomainProviderName | null {
  const name = (env.FLASH_DOMAIN_PROVIDER || '').trim().toLowerCase();
  if (name === 'simulated' && cnameTarget(env)) return 'SIMULATED';
  if (name === 'cloudflare' && cloudflareSaas(env) && cnameTarget(env))
    return 'CLOUDFLARE';
  return null;
}

export function cnameTarget(env: NodeJS.ProcessEnv = process.env) {
  const t = (env.FLASH_STORE_CNAME_TARGET || '').trim().toLowerCase();
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(t) ? t : null;
}

function cloudflareSaas(env: NodeJS.ProcessEnv = process.env) {
  const zoneId = (env.CF_SAAS_ZONE_ID || '').trim();
  const token = (env.CF_SAAS_API_TOKEN || '').trim();
  return /^[a-f0-9]{32}$/i.test(zoneId) && token ? { zoneId, token } : null;
}

const routing = (hostname: string, target: string): DnsRecord => ({
  type: 'CNAME',
  name: hostname,
  value: target,
  purpose: 'routing',
});

const SSL = {
  method: 'txt',
  type: 'dv',
  settings: { min_tls_version: '1.2' },
};

interface CfHostname {
  id: string;
  status?: string;
  ssl?: {
    status?: string;
    validation_records?: { txt_name?: string; txt_value?: string }[];
    validation_errors?: { message?: string }[];
  };
  ownership_verification?: { type?: string; name?: string; value?: string };
  verification_errors?: string[];
}

/** Maps Cloudflare's custom hostname to our state and the DNS records still needed. */
export function fromCloudflare(
  h: CfHostname,
  hostname: string,
  target: string,
): ProviderState {
  const records: DnsRecord[] = [routing(hostname, target)];
  const own = h.ownership_verification;
  if (own?.type === 'txt' && own.name && own.value)
    records.push({
      type: 'TXT',
      name: own.name,
      value: own.value,
      purpose: 'ownership',
    });
  for (const v of h.ssl?.validation_records ?? [])
    if (v.txt_name && v.txt_value)
      records.push({
        type: 'TXT',
        name: v.txt_name,
        value: v.txt_value,
        purpose: 'certificate',
      });
  const active =
    ['active', 'active_redeploying'].includes(h.status ?? '') &&
    h.ssl?.status === 'active';
  const errors = [
    ...(h.verification_errors ?? []),
    ...(h.ssl?.validation_errors ?? []).map((e) => e.message ?? ''),
  ].filter(Boolean);
  const failed = ['blocked', 'moved', 'deleted'].includes(h.status ?? '');
  return {
    providerId: h.id,
    status: active ? 'ACTIVE' : failed ? 'FAILED' : 'PENDING',
    sslStatus: h.ssl?.status ?? null,
    records,
    error: errors.length ? errors.join(' ').slice(0, 300) : null,
  };
}

async function cf<T>(
  method: string,
  path: string,
  body?: unknown,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const c = cloudflareSaas()!;
  const res = await fetchImpl(
    `https://api.cloudflare.com/client/v4/zones/${c.zoneId}/custom_hostnames${path}`,
    {
      method,
      headers: {
        Authorization: `Bearer ${c.token}`,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
  );
  const json = (await res.json().catch(() => null)) as {
    success?: boolean;
    result?: T;
    errors?: { message?: string }[];
  } | null;
  if (!res.ok || !json?.success)
    throw new Error(
      json?.errors
        ?.map((e) => e.message)
        .filter(Boolean)
        .join(' ') || `Cloudflare ${res.status}`,
    );
  return json.result as T;
}

export async function providerCreate(
  provider: DomainProviderName,
  hostname: string,
): Promise<ProviderState> {
  const target = cnameTarget()!;
  if (provider === 'SIMULATED')
    return {
      providerId: null,
      status: 'PENDING',
      sslStatus: null,
      records: [routing(hostname, target)],
      error: null,
    };
  const h = await cf<CfHostname>('POST', '', {
    hostname,
    ssl: SSL,
  });
  return fromCloudflare(h, hostname, target);
}

export async function providerCheck(
  provider: DomainProviderName,
  providerId: string | null,
  hostname: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ProviderState> {
  const target = cnameTarget()!;
  if (provider === 'SIMULATED')
    return {
      providerId: null,
      status: 'ACTIVE',
      sslStatus: 'active',
      records: [routing(hostname, target)],
      error: null,
    };
  const path = `/${encodeURIComponent(providerId ?? '')}`;
  let h = await cf<CfHostname>('GET', path, undefined, fetchImpl);
  // Cloudflare gave up on a domain that stopped pointing here: it only looks again when asked.
  if (h.status === 'moved')
    h = await cf<CfHostname>('PATCH', path, { ssl: SSL }, fetchImpl);
  return fromCloudflare(h, hostname, target);
}

/**
 * Whether the domain opens this store right now: it asks, through the domain itself, which business it belongs to.
 * An expired domain, another server or a broken certificate all fail.
 */
export async function opensStore(
  hostname: string,
  tenantCode: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const res = await fetchImpl(
      `https://${hostname}/api/v1/catalog/storefront/host?host=${encodeURIComponent(hostname)}`,
      { redirect: 'error', signal: AbortSignal.timeout(10_000) },
    );
    if (!res.ok) return false;
    const store = (await res.json()) as { tenantCode?: unknown } | null;
    return store?.tenantCode === tenantCode;
  } catch {
    return false;
  }
}

export async function providerDelete(
  provider: DomainProviderName,
  providerId: string | null,
) {
  if (provider === 'CLOUDFLARE' && providerId && cloudflareSaas())
    await cf('DELETE', `/${encodeURIComponent(providerId)}`).catch(
      () => undefined,
    );
}
