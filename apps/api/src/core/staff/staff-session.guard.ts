import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import {
  isRead,
  isTrustedStaffWrite,
  UNTRUSTED_ORIGIN,
} from '../http/staff-write';
import { billingOnlyPathAllowed, StaffService } from './staff.service';
import { StaffAuthenticatedRequest } from './staff.types';

export const SUSPENDED_MESSAGE =
  'Tu tienda está suspendida por falta de pago. Paga tu plan para volver a abrirla.';

/** A valid staff session and, for every write, a trusted origin: a new route is covered without its own guard. */
@Injectable()
export class StaffSessionGuard implements CanActivate {
  constructor(private readonly staffService: StaffService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<
        StaffAuthenticatedRequest & { method?: string; path?: string }
      >();

    const token = this.staffService.readSessionToken(request.headers);

    if (!token) {
      throw new UnauthorizedException('Staff authentication required');
    }

    const principal = await this.staffService.resolveSession(token);

    if (!principal) {
      throw new UnauthorizedException('Staff session is invalid or expired');
    }

    if (principal.billingOnly && !billingOnlyPathAllowed(request.path)) {
      throw new ForbiddenException(SUSPENDED_MESSAGE);
    }

    if (!isRead(request.method) && !isTrustedStaffWrite(request.headers))
      throw new ForbiddenException(UNTRUSTED_ORIGIN);

    request.staff = principal;

    return true;
  }
}
