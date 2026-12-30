import {
  domainProvider,
  fromCloudflare,
  opensStore,
  providerCheck,
  providerCreate,
} from './custom-domains';
import {
  customDomainProblem,
  isStoreOrigin,
  normalizeHostname,
  setActiveCustomHosts,
} from './store-domains';

describe('custom domains', () => {
  it('normalises and validates what the operator types', () => {
    expect(normalizeHostname(' https://Tienda.BoutiqueLisbeth.com/ ')).toBe(
      'tienda.boutiquelisbeth.com',
    );
    expect(customDomainProblem('tienda.boutiquelisbeth.com')).toBeNull();
    expect(customDomainProblem('boutique.com.bo')).toBeNull();
    expect(customDomainProblem('localhost')).not.toBeNull();
    expect(customDomainProblem('ropa.fastpay.com.bo')).not.toBeNull();
    expect(customDomainProblem('x.flashcommerce.com')).not.toBeNull();
    expect(customDomainProblem('a..com')).not.toBeNull();
  });

  it('is disabled unless a provider and a CNAME target are set', () => {
    expect(domainProvider({})).toBeNull();
    expect(domainProvider({ FLASH_DOMAIN_PROVIDER: 'simulated' })).toBeNull();
    expect(
      domainProvider({
        FLASH_DOMAIN_PROVIDER: 'simulated',
        FLASH_STORE_CNAME_TARGET: 'tiendas.fastpay.com.bo',
      }),
    ).toBe('SIMULATED');
    expect(
      domainProvider({
        FLASH_DOMAIN_PROVIDER: 'cloudflare',
        FLASH_STORE_CNAME_TARGET: 'tiendas.fastpay.com.bo',
      }),
    ).toBeNull();
  });

  it('maps Cloudflare custom hostnames to our states and DNS records', () => {
    const pending = fromCloudflare(
      {
        id: 'h1',
        status: 'pending',
        ssl: {
          status: 'pending_validation',
          validation_records: [
            { txt_name: '_acme-challenge.tienda.x.com', txt_value: 'abc' },
          ],
        },
        ownership_verification: {
          type: 'txt',
          name: '_cf-custom-hostname.tienda.x.com',
          value: 'uuid',
        },
      },
      'tienda.x.com',
      'tiendas.fastpay.com.bo',
    );
    expect(pending.status).toBe('PENDING');
    expect(pending.records.map((r) => r.purpose)).toEqual([
      'routing',
      'ownership',
      'certificate',
    ]);
    expect(pending.records[0]).toMatchObject({
      type: 'CNAME',
      name: 'tienda.x.com',
      value: 'tiendas.fastpay.com.bo',
    });
    expect(
      fromCloudflare(
        { id: 'h1', status: 'active', ssl: { status: 'active' } },
        'tienda.x.com',
        't.com',
      ).status,
    ).toBe('ACTIVE');
    expect(
      fromCloudflare({ id: 'h1', status: 'blocked' }, 'tienda.x.com', 't.com')
        .status,
    ).toBe('FAILED');
  });

  it('keeps a domain active while Cloudflare deploys a change', () => {
    expect(
      fromCloudflare(
        { id: 'h1', status: 'active_redeploying', ssl: { status: 'active' } },
        'tienda.x.com',
        't.com',
      ).status,
    ).toBe('ACTIVE');
  });

  describe('asking Cloudflare', () => {
    const env = { ...process.env };
    beforeEach(() => {
      process.env.CF_SAAS_ZONE_ID = 'a'.repeat(32);
      process.env.CF_SAAS_API_TOKEN = 'test';
      process.env.FLASH_STORE_CNAME_TARGET = 'tiendas.fastpay.com.bo';
    });
    afterEach(() => {
      process.env = { ...env };
    });

    /** A fake Cloudflare: "GET" is the lookup by id and "FIND" the one by name. A number is an error status. */
    const cloudflare = (answers: Record<string, object | number>) => {
      const calls: string[] = [];
      const fetchImpl = (url: string | URL | Request, init?: RequestInit) => {
        expect(init?.signal).toBeInstanceOf(AbortSignal);
        const found = (url as string).includes('?hostname=');
        const call = found ? 'FIND' : init!.method!;
        calls.push(call);
        const answer = answers[call] ?? 500;
        return Promise.resolve(
          typeof answer === 'number'
            ? Response.json(
                { success: false, errors: [{ message: `${call} failed` }] },
                { status: answer },
              )
            : Response.json({ success: true, result: answer }),
        );
      };
      return { calls, fetchImpl };
    };
    const check = (
      cf: ReturnType<typeof cloudflare>,
      id: string | null = 'h1',
    ) => providerCheck('CLOUDFLARE', id, 'tienda.x.com', cf.fetchImpl);

    it('asks it to look again at a domain it gave up on', async () => {
      const cf = cloudflare({
        GET: { id: 'h1', status: 'moved' },
        PATCH: { id: 'h1', status: 'pending' },
      });
      await expect(check(cf)).resolves.toMatchObject({ status: 'PENDING' });
      expect(cf.calls).toEqual(['GET', 'PATCH']);
    });

    it('registers again one that it deleted', async () => {
      const cf = cloudflare({
        GET: 404,
        FIND: [],
        POST: { id: 'h2', status: 'pending' },
      });
      await expect(check(cf)).resolves.toMatchObject({
        providerId: 'h2',
        pointsHere: false,
      });
      expect(cf.calls).toEqual(['GET', 'FIND', 'POST']);
    });

    it('takes the record that is already there, and only that of the same domain', async () => {
      const active = { status: 'active', ssl: { status: 'active' } };
      const other = { id: 'h8', hostname: 'otra.tienda.x.com', ...active };
      const own = { id: 'h9', hostname: 'tienda.x.com', ...active };
      const cf = cloudflare({ GET: 404, FIND: [other, own] });
      const taken = { providerId: 'h9', status: 'ACTIVE' };
      await expect(check(cf)).resolves.toMatchObject(taken);
      await expect(check(cf, null)).resolves.toMatchObject(taken);
      await expect(
        providerCreate('CLOUDFLARE', 'tienda.x.com', cf.fetchImpl),
      ).resolves.toMatchObject(taken);
      expect(cf.calls).toEqual(['GET', 'FIND', 'FIND', 'FIND']);
      const only = cloudflare({
        FIND: [other],
        POST: { id: 'h2', status: 'pending' },
      });
      await expect(check(only, null)).resolves.toMatchObject({
        providerId: 'h2',
      });
    });

    it('keeps a lost domain lost when it cannot be asked for again', async () => {
      // Pending, not failed: the next round asks again.
      const lost = { providerId: 'h1', status: 'PENDING', pointsHere: false };
      await expect(
        check(cloudflare({ GET: { id: 'h1', status: 'moved' }, PATCH: 500 })),
      ).resolves.toMatchObject({ ...lost, error: 'PATCH failed' });
      await expect(
        check(cloudflare({ GET: 404, FIND: 500 })),
      ).resolves.toMatchObject({ ...lost, error: 'FIND failed' });
      await expect(
        check(cloudflare({ GET: 404, FIND: [], POST: 429 })),
      ).resolves.toMatchObject({ ...lost, error: 'POST failed' });
      // An expired certificate says nothing about where the domain points.
      await expect(
        check(
          cloudflare({
            GET: { id: 'h1', status: 'active', ssl: { status: 'expired' } },
            PATCH: 500,
          }),
        ),
      ).resolves.toMatchObject({ pointsHere: true, error: 'PATCH failed' });
    });

    it('tells when it did not say how the domain is', async () => {
      await expect(check(cloudflare({ GET: 500 }))).rejects.toThrow(
        'GET failed',
      );
      await expect(check(cloudflare({ FIND: 500 }), null)).rejects.toThrow(
        'FIND failed',
      );
    });
  });

  it('knows whether a domain opens its store', async () => {
    const answers = (make: () => Response) =>
      opensStore('tienda.x.com', 'MODA', () => Promise.resolve().then(make));
    const fails = (): Response => {
      throw new TypeError('getaddrinfo ENOTFOUND');
    };
    await expect(
      answers(() => Response.json({ tenantCode: 'MODA' })),
    ).resolves.toBe(true);
    for (const make of [
      fails, // expired, no DNS, bad certificate, redirect
      () => Response.json({ tenantCode: 'OTRA' }),
      () => Response.json(null),
      () => new Response('<h1>Dominio en venta</h1>'),
      () => new Response('', { status: 530 }),
    ])
      await expect(answers(make)).resolves.toBe(false);
  });

  it('accepts active custom domains as store origins', () => {
    expect(isStoreOrigin('https://tienda.boutiquelisbeth.com')).toBe(false);
    setActiveCustomHosts(['tienda.boutiquelisbeth.com']);
    expect(isStoreOrigin('https://tienda.boutiquelisbeth.com')).toBe(true);
    expect(isStoreOrigin('http://tienda.boutiquelisbeth.com')).toBe(false);
    setActiveCustomHosts([]);
    expect(isStoreOrigin('https://tienda.boutiquelisbeth.com')).toBe(false);
  });
});
