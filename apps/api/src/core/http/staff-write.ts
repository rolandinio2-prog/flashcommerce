type Headers = Record<string, string | string[] | undefined>;

/**
 * A staff write must come from our web pages: JSON (or `typeAllowed`, for the raw uploads) and a trusted Origin.
 * Without Origin only a Bearer client passes, because a browser never adds that header by itself.
 */
export function isTrustedStaffWrite(
  headers: Headers,
  typeAllowed = false,
): boolean {
  const header = (name: string) => {
    const value = headers[name];
    return typeof value === 'string' ? value : '';
  };
  const origin = header('origin');
  const allowed = [
    ...(process.env.FLASH_ALLOWED_ORIGINS || '').split(','),
    process.env.FLASH_CUSTOMER_URL || '',
    ...(process.env.NODE_ENV !== 'production' ? ['http://localhost:3000'] : []),
  ]
    .map((value) => value.trim())
    .filter(Boolean);
  const json =
    header('content-type').split(';')[0].trim().toLowerCase() ===
    'application/json';
  return (
    (json || typeAllowed) &&
    header('sec-fetch-site') !== 'cross-site' &&
    (origin
      ? allowed.includes(origin)
      : header('authorization').startsWith('Bearer '))
  );
}

export const isRead = (method?: string) =>
  ['GET', 'HEAD', 'OPTIONS'].includes(method ?? '');

export const UNTRUSTED_ORIGIN = 'Origen de solicitud no permitido.';
