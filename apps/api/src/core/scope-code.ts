import { BadRequestException } from '@nestjs/common';

/**
 * The business or branch code a request works on. There is no default business: a request without the
 * code is an error, never someone else's store.
 */
export function requireScopeCode(
  value: string | undefined,
  scope: 'tenant' | 'branch',
): string {
  const code = typeof value === 'string' ? value.trim() : '';
  if (!code)
    throw new BadRequestException(
      scope === 'tenant'
        ? 'Falta el código del negocio.'
        : 'Falta el código de la sucursal.',
    );
  return code;
}
