import {
  domainProvider,
  fromCloudflare,
  opensStore,
  providerCheck,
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

  it('asks Cloudflare to look again at a domain it gave up on', async () => {
    const env = { ...process.env };
    process.env.CF_SAAS_ZONE_ID = 'a'.repeat(32);
    process.env.CF_SAAS_API_TOKEN = 'test';
    process.env.FLASH_STORE_CNAME_TARGET = 'tiendas.fastpay.com.bo';
    const methods: string[] = [];
    const cloudflare = (_url: string, init: RequestInit) => {
      methods.push(init.method!);
      const status = init.method === 'GET' ? 'moved' : 'pending';
      return Promise.resolve(
        Response.json({ success: true, result: { id: 'h1', status } }),
      );
    };
    try {
      await expect(
        providerCheck('CLOUDFLARE', 'h1', 'tienda.x.com', cloudflare),
      ).resolves.toMatchObject({ status: 'PENDING' });
      expect(methods).toEqual(['GET', 'PATCH']);

      // It deleted the domain: it is registered again. Any other failure is told, not hidden.
      const answering = (status: number) => (_url: string, init: RequestInit) =>
        Promise.resolve(
          init.method === 'POST'
            ? Response.json({
                success: true,
                result: { id: 'h2', status: 'pending' },
              })
            : Response.json(
                { success: false, errors: [{ message: 'Not here' }] },
                { status },
              ),
        );
      await expect(
        providerCheck('CLOUDFLARE', 'h1', 'tienda.x.com', answering(404)),
      ).resolves.toMatchObject({ providerId: 'h2', pointsHere: false });
      await expect(
        providerCheck('CLOUDFLARE', 'h1', 'tienda.x.com', answering(500)),
      ).rejects.toThrow('Not here');
    } finally {
      process.env = env;
    }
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
