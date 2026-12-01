import { randomBytes } from 'node:crypto';

import { expect, test } from '@playwright/test';

import { liveBusiness } from '../support/live-fixture';
import { origin, platformApi as api, platformLogin, withOperator } from '../support/platform-fixture';

/**
 * Custom domains (simulated provider): the console adds a business domain with the DNS records to set,
 * a check activates it, the store resolves the business by that host, and the API accepts it as a
 * store origin. Removing it closes the store on that host.
 */
test('custom domains: add, verify, open the store by host and remove', async ({ request }) => {
  await withOperator(async ({ email, password }) => {
    const platform = await platformLogin(request, email, password);
    const b = await liveBusiness(request, platform);
    const list = await request.get(api(`/platform/tenants/${b.tenantId}/domains`), { headers: platform });
    expect(list.status(), await list.text()).toBe(200);
    test.skip(((await list.json()) as { provider: string | null }).provider !== 'SIMULATED', 'API runs without FLASH_DOMAIN_PROVIDER=simulated');

    const host = `tienda-${randomBytes(3).toString('hex')}.e2e-negocio.com`;
    expect((await request.post(api(`/platform/tenants/${b.tenantId}/domains`), { headers: platform, data: { hostname: 'ropa.fastpay.com.bo' } })).status()).toBe(400);
    const added = await request.post(api(`/platform/tenants/${b.tenantId}/domains`), { headers: platform, data: { hostname: `https://${host.toUpperCase()}/` } });
    expect(added.status(), await added.text()).toBe(201);
    const domain = ((await added.json()) as { domains: { id: string; hostname: string; status: string; dnsRecords: { type: string; name: string }[] }[] }).domains[0];
    expect(domain).toMatchObject({ hostname: host, status: 'PENDING' });
    expect(domain.dnsRecords[0]).toMatchObject({ type: 'CNAME', name: host });

    // Not open until verified; the same domain cannot be taken twice.
    expect((await request.get(api(`/catalog/storefront/host?host=${host}`))).status()).toBe(404);
    expect((await request.post(api(`/platform/tenants/${b.tenantId}/domains`), { headers: platform, data: { hostname: host } })).status()).toBe(409);

    const checked = await request.post(api(`/platform/tenants/${b.tenantId}/domains/${domain.id}/check`), { headers: platform, data: {} });
    expect(((await checked.json()) as { domains: { status: string }[] }).domains[0].status).toBe('ACTIVE');
    expect(await (await request.get(api(`/catalog/storefront/host?host=${host}`))).json()).toMatchObject({ tenantCode: b.code });

    // A verified domain is a store origin (CORS for the store's API calls).
    const cors = await request.fetch(api('/catalog/branches?tenant=' + b.code), { method: 'OPTIONS', headers: { Origin: `https://${host}`, 'Access-Control-Request-Method': 'GET' } });
    expect(cors.headers()['access-control-allow-origin']).toBe(`https://${host}`);

    await request.delete(api(`/platform/tenants/${b.tenantId}/domains/${domain.id}`), { headers: { ...platform, ...origin }, data: {} });
    expect((await request.get(api(`/catalog/storefront/host?host=${host}`))).status()).toBe(404);
  });
});
