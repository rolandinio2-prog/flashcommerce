import { tenantCodeFor } from './signup.service';

describe('self signup (A1)', () => {
  it('derives the business code from the store address', () => {
    expect(tenantCodeFor('boutiquelisbeth')).toBe('BOUTIQUELISBETH');
    expect(tenantCodeFor('mi-tienda-2')).toBe('MI-TIENDA-2');
    expect(tenantCodeFor('a'.repeat(40))).toHaveLength(30);
  });
});
