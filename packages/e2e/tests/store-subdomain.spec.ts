import { randomBytes } from 'node:crypto';

import { expect, test } from '@playwright/test';

import { env } from '../support/env';
import { platformApi as api, platformLogin, withOperator } from '../support/platform-fixture';

/**
 * R4d: a platform operator gives a business its own store address; the store opened at
 * <subdomain>.fastpay.com.bo (simulated with the Host header) shows that business.
 */
test('store subdomain: assign, validate and open the store by host', async ({ request, page: browser }) => {
  await withOperator(async ({ email, password }) => {
    const headers = await platformLogin(request, email, password);
    const code = `E2ED${randomBytes(3).toString('hex').toUpperCase()}`;
    const created = await request.post(api('/platform/tenants'), {
      headers,
      data: { code, subdomain: code.toLowerCase(), name: `Moda ${code}`, products: ['COMMERCE'], admin: { firstName: 'Sol', lastName: 'Dominio' } },
    });
    expect(created.status(), await created.text()).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const set = (subdomain: string) => request.patch(api(`/platform/tenants/${id}/subdomain`), { headers, data: { subdomain } });

    expect((await set('admin')).status()).toBe(400); // reserved
    expect((await set('-moda')).status()).toBe(400); // format
    expect((await set('moda-staging')).status()).toBe(400);
    const sub = `${code.toLowerCase()}-tienda`;
    const ok = await set(sub);
    expect(ok.status(), await ok.text()).toBe(200);
    expect(await ok.json()).toMatchObject({ storeSubdomain: sub });

    // Another business cannot take it.
    const other = await request.post(api('/platform/tenants'), {
      headers,
      data: { code: `${code}X`, subdomain: `${code}x`.toLowerCase(), name: 'Otra', products: ['COMMERCE'], admin: { firstName: 'Ana', lastName: 'Otra' } },
    });
    const otherId = ((await other.json()) as { id: string }).id;
    expect((await request.patch(api(`/platform/tenants/${otherId}/subdomain`), { headers, data: { subdomain: sub } })).status()).toBe(409);

    // Public lookup used by the store.
    expect(await (await request.get(api(`/catalog/storefront?subdomain=${sub}`))).json()).toMatchObject({ tenantCode: code });
    expect((await request.get(api('/catalog/storefront?subdomain=nadie-aqui'))).status()).toBe(404);

    // The store root opened with that host shows the business (single branch: straight to its catalog).
    const page = await request.get(`${env.baseUrl}/`, { headers: { Host: `${sub}.fastpay.com.bo` } });
    expect(page.status()).toBe(200);
    expect(await page.text()).toContain(`Moda ${code}`);
    const staging = await request.get(`${env.baseUrl}/`, { headers: { Host: `${sub}-staging.fastpay.com.bo` } });
    expect(await staging.text()).toContain(`Moda ${code}`);

    // M7: a store's address shows only that store; the list and other stores continue in FastPay.
    const at = (path: string, host: string) => request.get(`${env.baseUrl}${path}`, { headers: { Host: host }, maxRedirects: 0 });
    for (const [host, fastpay] of [[`${sub}.fastpay.com.bo`, 'https://app.fastpay.com.bo'], [`${sub}-staging.fastpay.com.bo`, 'https://staging.fastpay.com.bo']]) {
      for (const path of ['/tiendas', '/tiendas/todas']) {
        const list = await at(path, host);
        expect([list.status(), list.headers().location]).toEqual([307, `${fastpay}/tiendas`]);
      }
      for (const path of [`/tienda/${code}X/CENTRAL?producto=1`, `/menu/${code}X`, `/live/${code}X/CENTRAL`, `/videos/${code}X/CENTRAL`]) {
        const foreign = await at(path, host);
        expect([foreign.status(), foreign.headers().location]).toEqual([307, `${fastpay}${path}`]);
      }
      expect((await at(`/live/${code}/CENTRAL`, host)).status()).toBe(200);
    }
    expect((await at('/tiendas', 'app.fastpay.com.bo')).status()).toBe(200);

    // The address it had first (code) moves to the current one, keeping what was opened.
    const first = code.toLowerCase();
    for (const path of ['/', '/?utm=qr', `/live/${code}/CENTRAL`]) {
      const moved = await at(path, `${first}.fastpay.com.bo`);
      expect([moved.status(), moved.headers().location]).toEqual([307, `https://${sub}.fastpay.com.bo${path}`]);
    }
    // The link a store shares carries its path, and with a single branch it opens that branch's products.
    for (const route of ['menu', 'tienda']) {
      const only = await at(`/${route}/${code}?utm=qr`, `${sub}.fastpay.com.bo`);
      expect([only.status(), only.headers().location]).toEqual([307, `/${route}/${code}/CENTRAL?utm=qr`]);
    }
    const shared = await request.get(`${env.baseUrl}/menu/${code}`, { headers: { Host: `${sub}.fastpay.com.bo` } });
    expect(await shared.text()).toContain(`Moda ${code}`);

    // Links and printed QR codes from before open in FastPay: they move to the store's address with all they carry.
    const own = [`/menu/${code}`, `/tienda/${code}/CENTRAL?producto=1&utm=qr`, `/live/${code}/CENTRAL?utm=qr`, `/videos/${code}/CENTRAL`, `/?tenant=${code}&branch=CENTRAL`];
    for (const [fastpay, store] of [['app.fastpay.com.bo', `${sub}.fastpay.com.bo`], ['staging.fastpay.com.bo', `${sub}-staging.fastpay.com.bo`]]) {
      for (const path of own) {
        const moved = await at(path, fastpay);
        expect([moved.status(), moved.headers().location]).toEqual([307, `https://${store}${path}`]);
        expect((await at(path, store)).headers().location ?? '').not.toContain(`//${fastpay}`);
      }
    }
    // Who is already buying in FastPay stays: the cart and the orders are in that address. So does the installed app.
    const inside = async (path: string, more: Record<string, string>) =>
      (await request.get(`${env.baseUrl}${path}`, { headers: { Host: 'app.fastpay.com.bo', ...more }, maxRedirects: 0 })).headers().location ?? '';
    const stay: Record<string, string>[] = [{ 'Sec-Fetch-Site': 'same-origin' }, { Cookie: 'fastpay_stay=1' }, { Referer: 'https://app.fastpay.com.bo/tiendas' }];
    for (const path of own) for (const more of stay) expect(await inside(path, more)).not.toContain('https://');
    const outside: Record<string, string>[] = [{ 'Sec-Fetch-Site': 'none' }, { 'Sec-Fetch-Site': 'cross-site', Referer: 'https://app.fastpay.com.bo/' }, { Referer: 'https://www.facebook.com/' }];
    for (const more of outside) expect(await inside(own[0], more)).toBe(`https://${sub}.fastpay.com.bo${own[0]}`);
    // A store opened inside FastPay stays there for a day, and only that store.
    for (const path of [`/menu/${code}`, `/live/${code}`]) {
      await browser.goto(`${path}/CENTRAL`);
      const shown = new URL(browser.url()).pathname.split('/').slice(0, 3).join('/');
      await expect.poll(async () => (await browser.context().cookies(browser.url())).find((c) => c.name === 'fastpay_stay')?.path).toBe(shown);
    }
    // An unknown store has no address to go to: the page says it.
    expect((await at('/menu/NADIEAQUI', 'app.fastpay.com.bo')).status()).toBe(200);

    // It stays reserved for this store, and a store never stays without an address.
    expect((await request.patch(api(`/platform/tenants/${otherId}/subdomain`), { headers, data: { subdomain: first } })).status()).toBe(409);
    expect((await set('')).status()).toBe(400);
  });
});
