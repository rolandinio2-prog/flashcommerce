import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';

import { DatabaseService } from '../core/database/database.service';

export interface DriverPerson {
  sessionId: string;
  personId: string;
}

export interface DriverPersonRequest {
  headers: Record<string, string | string[] | undefined>;
  driverPerson?: DriverPerson;
}

/**
 * FastPay Envíos E1: the session of the person, opened with their phone and an SMS code. It only reaches
 * «Elegir flota» and «Mis flotas»; deliveries need the fleet session (DriverAccessGuard).
 */
@Injectable()
export class DriverPersonGuard implements CanActivate {
  constructor(private readonly database: DatabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<DriverPersonRequest>();
    const header = request.headers.authorization;
    const value = (Array.isArray(header) ? header[0] : header || '').trim();
    const token = /^Bearer\s+(.+)$/i.exec(value)?.[1]?.trim() ?? '';
    if (token.length < 32 || token.length > 512) throw this.invalid();
    const hash = createHash('sha256').update(token, 'utf8').digest('hex');
    const r = await this.database.query<{ id: string; person_id: string }>(
      `select s.id::text, s.person_id::text
         from public.delivery_driver_person_sessions s
        where s.token_hash = $1::text and s.revoked_at is null and s.expires_at > now()`,
      [hash],
    );
    const row = r.rows[0];
    if (!row) throw this.invalid();
    request.driverPerson = { sessionId: row.id, personId: row.person_id };
    return true;
  }

  private invalid() {
    return new UnauthorizedException('Invalid driver credentials');
  }
}
