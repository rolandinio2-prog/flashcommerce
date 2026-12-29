import { HttpException, HttpStatus } from '@nestjs/common';
import { createHash } from 'node:crypto';

import type { DatabaseService } from '../database/database.service';

/** Wrong passwords allowed per account in each window; the next try locks it for LOCK_MINUTES. */
export const MAX_PASSWORD_ATTEMPTS = 10;
export const LOCK_MINUTES = 15;

type AccountKind = 'STAFF' | 'DRIVER' | 'PLATFORM';

/**
 * Counts the try before the password is checked, in one statement, so parallel tries cannot pass the limit.
 * It runs the same for an account that does not exist: the lock does not tell which ones do. Call it outside
 * the sign-in transaction, or a wrong password would roll the count back. Returns what to call on success.
 */
export async function countPasswordAttempt(
  db: Pick<DatabaseService, 'query'>,
  kind: AccountKind,
  ...account: string[]
): Promise<() => Promise<void>> {
  const hash = createHash('sha256')
    .update(JSON.stringify([kind, ...account]), 'utf8')
    .digest('hex');
  const r = await db.query<{ attempts: number; seconds: number }>(
    `insert into public.password_login_attempts as a (account_hash, attempts, expires_at)
     values ($1::text, 1, now() + make_interval(mins => $3::int))
     on conflict (account_hash) do update set
       attempts = case when a.expires_at <= now() then 1 else least(a.attempts + 1, $2::int + 1) end,
       expires_at = case when a.expires_at <= now() or a.attempts = $2::int
                         then now() + make_interval(mins => $3::int) else a.expires_at end
     returning attempts, greatest(1, ceil(extract(epoch from expires_at - now())))::int as seconds`,
    [hash, MAX_PASSWORD_ATTEMPTS, LOCK_MINUTES],
  );
  const { attempts, seconds } = r.rows[0];
  if (attempts > MAX_PASSWORD_ATTEMPTS) {
    const minutes = Math.ceil(seconds / 60);
    throw new HttpException(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: 'PASSWORD_LOCKED',
        message: `Demasiados intentos. Espera ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'} y vuelve a ingresar.`,
        retryAfterSeconds: seconds,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
  return async () => {
    // A right password starts the count again; old rows of other accounts go too.
    await db.query(
      `delete from public.password_login_attempts
        where account_hash = $1::text or expires_at < now() - interval '1 day'`,
      [hash],
    );
  };
}
