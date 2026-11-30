import { expect, test } from '@playwright/test';

import { liveBusiness } from '../support/live-fixture';
import { origin, platformApi as api, platformLogin, withOperator } from '../support/platform-fixture';

/** A minimal MP4 header: the API checks the "ftyp" box, not the video itself (simulated provider). */
const fakeMp4 = Buffer.concat([Buffer.from('\0\0\0\x18ftypisom\0\0\0\0isomiso2', 'latin1'), Buffer.alloc(2048, 1)]);

/**
 * R5c: a business uploads a product video (simulated provider), it appears on the product in the
 * catalog and in the store feed; hidden or disabled videos disappear; the limit is enforced.
 */
test('product videos: upload, show in the store, hide, limit and platform switch', async ({ request }) => {
  await withOperator(async ({ email, password }) => {
    const platform = await platformLogin(request, email, password);
    const b = await liveBusiness(request, platform);
    const list = await request.get(api('/ops/videos'), { headers: b.admin });
    expect(list.status(), await list.text()).toBe(200);
    test.skip(((await list.json()) as { provider: string | null }).provider !== 'SIMULATED', 'API runs without FLASH_VIDEO_PROVIDER=simulated');

    // Over 60 s is refused before uploading.
    expect((await request.post(api('/ops/videos'), { headers: b.admin, data: { productId: b.productId, durationSeconds: 75 } })).status()).toBe(400);

    const created = await request.post(api('/ops/videos'), { headers: b.admin, data: { productId: b.productId, durationSeconds: 24, title: 'Así queda' } });
    expect(created.status(), await created.text()).toBe(201);
    const ticket = (await created.json()) as { id: string; upload: { url: string; format: string } };
    expect(ticket.upload.format).toBe('raw');

    // Not a video: refused. A video: stored and ready.
    expect((await request.post(api(`/ops/videos/${ticket.id}/file`), { headers: { ...b.admin, 'Content-Type': 'video/mp4' }, data: Buffer.from('not a video') })).status()).toBe(400);
    const up = await request.post(api(`/ops/videos/${ticket.id}/file`), { headers: { ...b.admin, 'Content-Type': 'video/mp4' }, data: fakeMp4 });
    expect(up.status(), await up.text()).toBe(201);
    expect(await up.json()).toMatchObject({ status: 'READY', published: true, durationSeconds: 24 });

    // The store sees it on the product and in the feed; the file is served with byte ranges.
    const catalog = (await (await request.get(api(`/catalog?tenant=${b.code}&branch=CENTRAL`))).json()) as { categories: { products: { id: string; video: { id: string; kind: string; src: string } | null }[] }[] };
    const product = catalog.categories.flatMap((c) => c.products).find((p) => p.id === b.productId)!;
    expect(product.video).toMatchObject({ id: ticket.id, kind: 'file' });
    const feed = (await (await request.get(api(`/catalog/videos?tenant=${b.code}&branch=CENTRAL`))).json()) as { videos: { id: string; title: string; product: { id: string; price: number } }[] };
    expect(feed.videos).toHaveLength(1);
    expect(feed.videos[0]).toMatchObject({ id: ticket.id, title: 'Así queda', product: { id: b.productId, price: 90 } });
    const part = await request.get(api(`/catalog/videos/${ticket.id}/file`), { headers: { Range: 'bytes=0-99' } });
    expect(part.status()).toBe(206);
    expect((await part.body()).length).toBe(100);

    // Views and "Comprar" clicks are counted.
    await request.post(api(`/catalog/videos/${ticket.id}/events`), { headers: origin, data: { type: 'view' } });
    await request.post(api(`/catalog/videos/${ticket.id}/events`), { headers: origin, data: { type: 'add' } });
    expect((await (await request.get(api('/ops/videos'), { headers: b.admin })).json()).videos[0]).toMatchObject({ views: 1, adds: 1 });

    // Hidden: gone from the store.
    await request.patch(api(`/ops/videos/${ticket.id}`), { headers: b.admin, data: { published: false } });
    expect(((await (await request.get(api(`/catalog/videos?tenant=${b.code}&branch=CENTRAL`))).json()) as { videos: unknown[] }).videos).toHaveLength(0);
    await request.patch(api(`/ops/videos/${ticket.id}`), { headers: b.admin, data: { published: true } });

    // Platform: limit and switch.
    const settings = await request.put(api(`/platform/tenants/${b.tenantId}/videos`), { headers: platform, data: { limit: 1 } });
    expect(await settings.json()).toMatchObject({ enabled: true, limit: 1, used: 1 });
    expect((await request.post(api('/ops/videos'), { headers: b.admin, data: { productId: b.productId } })).status()).toBe(409);
    await request.put(api(`/platform/tenants/${b.tenantId}/videos`), { headers: platform, data: { enabled: false } });
    expect(((await (await request.get(api(`/catalog/videos?tenant=${b.code}&branch=CENTRAL`))).json()) as { videos: unknown[] }).videos).toHaveLength(0);

    // Delete.
    expect((await request.delete(api(`/ops/videos/${ticket.id}`), { headers: b.admin, data: {} })).status()).toBe(200);
    expect((await request.get(api(`/catalog/videos/${ticket.id}/file`))).status()).toBe(404);
  });
});
