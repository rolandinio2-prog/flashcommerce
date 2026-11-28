import {
  isStoreOrigin,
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
