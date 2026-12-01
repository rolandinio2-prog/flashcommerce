import { domainProvider, fromCloudflare } from './custom-domains';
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

  it('accepts active custom domains as store origins', () => {
    expect(isStoreOrigin('https://tienda.boutiquelisbeth.com')).toBe(false);
    setActiveCustomHosts(['tienda.boutiquelisbeth.com']);
    expect(isStoreOrigin('https://tienda.boutiquelisbeth.com')).toBe(true);
    expect(isStoreOrigin('http://tienda.boutiquelisbeth.com')).toBe(false);
    setActiveCustomHosts([]);
    expect(isStoreOrigin('https://tienda.boutiquelisbeth.com')).toBe(false);
  });
});
