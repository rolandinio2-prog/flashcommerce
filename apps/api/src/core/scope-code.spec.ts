import { BadRequestException } from '@nestjs/common';

import { requireScopeCode } from './scope-code';

describe('requireScopeCode', () => {
  it('returns the trimmed code', () => {
    expect(requireScopeCode(' PIZZERIA ', 'tenant')).toBe('PIZZERIA');
  });

  it.each([undefined, '', '   '])(
    'never falls back to a business (%p)',
    (v) => {
      expect(() => requireScopeCode(v, 'tenant')).toThrow(BadRequestException);
      expect(() => requireScopeCode(v, 'branch')).toThrow(
        'Falta el código de la sucursal.',
      );
    },
  );
});
