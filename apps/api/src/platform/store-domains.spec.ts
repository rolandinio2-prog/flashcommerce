import { commercialLinks } from '../core/staff/staff-commercial-links.service';
import {
  isStoreOrigin,
  storeOrigin,
  storeSubdomainFromHost,
  subdomainProblem,
} from './store-domains';

describe('store domains (R4d)', () => {
  it('validates subdomains', () => {
    expect(subdomainProblem('ropa0001')).toBeNull();
    expect(subdomainProblem('boutique-lisbeth')).toBeNull();
    expect(subdomainProblem('Ropa')).not.toBeNull();
    expect(subdomainProblem('-ropa')).not.toBeNull();
    expect(subdomainProblem('ropa-')).not.toBeNull();
    expect(subdomainProblem('ro--pa')).not.toBeNull();
    expect(subdomainProblem('ropa-staging')).not.toBeNull();
    expect(subdomainProblem('admin')).toMatch(/reservado/);
    expect(subdomainProblem('a'.repeat(41))).not.toBeNull();
  });

  it('reads the store subdomain from production and staging hosts', () => {
    expect(storeSubdomainFromHost('ropa0001.fastpay.com.bo')).toBe('ropa0001');
    expect(storeSubdomainFromHost('ROPA0001-staging.fastpay.com.bo:443')).toBe(
      'ropa0001',
    );
    expect(storeSubdomainFromHost('app.fastpay.com.bo')).toBeNull();
    expect(storeSubdomainFromHost('staging.fastpay.com.bo')).toBeNull();
    expect(storeSubdomainFromHost('a.b.fastpay.com.bo')).toBeNull();
    expect(
      storeSubdomainFromHost('ropa0001.fastpay.com.bo.evil.com'),
    ).toBeNull();
    expect(storeSubdomainFromHost('fastpay.com.bo')).toBeNull();
  });

  it('trusts only https store origins of the base domain', () => {
    expect(isStoreOrigin('https://ropa0001.fastpay.com.bo')).toBe(true);
    expect(isStoreOrigin('https://ropa0001-staging.fastpay.com.bo')).toBe(true);
    expect(isStoreOrigin('http://ropa0001.fastpay.com.bo')).toBe(false);
    expect(isStoreOrigin('https://admin.fastpay.com.bo')).toBe(false);
    expect(isStoreOrigin('https://ropa0001.fastpay.com.bo.attacker.io')).toBe(
      false,
    );
    expect(isStoreOrigin('https://evil-fastpay.com.bo')).toBe(false);
    expect(isStoreOrigin('https://ropa0001.fastpay.com.bo/path')).toBe(false);
  });
});

describe('where customers enter a store', () => {
  const app = 'https://app.fastpay.com.bo';
  const at = (sub: string | null, custom: string | null = null) => ({
    store_subdomain: sub,
    store_custom_host: custom,
  });

  it('is its own domain, or else its subdomain, in the same environment', () => {
    expect(storeOrigin(app, at('moda'))).toBe('https://moda.fastpay.com.bo');
    expect(storeOrigin('https://staging.fastpay.com.bo', at('moda'))).toBe(
      'https://moda-staging.fastpay.com.bo',
    );
    expect(storeOrigin(app, at('moda', 'tienda.moda.com'))).toBe(
      'https://tienda.moda.com',
    );
  });

  it('is unknown without an address or outside the platform domain', () => {
    expect(storeOrigin(app, at(null))).toBeNull();
    for (const url of [
      undefined,
      '',
      'http://localhost:3000',
      'https://fastpay.com.bo.evil.com',
    ])
      expect(storeOrigin(url, at('moda', 'tienda.moda.com'))).toBeNull();
  });

  it('makes the links and QR codes a store shares', () => {
    expect(commercialLinks(app, 'MODA', 'CENTRAL', 'ROPA', at('moda'))).toEqual(
      {
        commerceUrl: 'https://moda.fastpay.com.bo/tienda/MODA',
        branchUrl: 'https://moda.fastpay.com.bo/tienda/MODA/CENTRAL',
      },
    );
    // Its own domain stays short: the installed app does not open it.
    expect(
      commercialLinks(
        app,
        'MODA',
        'CENTRAL',
        'ROPA',
        at('moda', 'tienda.moda.com'),
      ),
    ).toEqual({
      commerceUrl: 'https://tienda.moda.com',
      branchUrl: 'https://tienda.moda.com/tienda/MODA/CENTRAL',
    });
    expect(commercialLinks(app, 'MODA', 'CENTRAL', 'COMIDA', at(null))).toEqual(
      {
        commerceUrl: `${app}/menu/MODA`,
        branchUrl: `${app}/menu/MODA/CENTRAL`,
      },
    );
  });
});
