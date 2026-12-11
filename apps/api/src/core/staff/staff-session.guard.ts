import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { billingOnlyPathAllowed, StaffService } from './staff.service';
import { StaffAuthenticatedRequest } from './staff.types';

export const SUSPENDED_MESSAGE =
  'Tu tienda está suspendida por falta de pago. Paga tu plan para volver a abrirla.';

@Injectable()
export class StaffSessionGuard implements CanActivate {
  constructor(private readonly staffService: StaffService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<StaffAuthenticatedRequest>();

    const token = this.staffService.readSessionToken(request.headers);

    if (!token) {
      throw new UnauthorizedException('Staff authentication required');
    }

    const principal = await this.staffService.resolveSession(token);

    if (!principal) {
      throw new UnauthorizedException('Staff session is invalid or expired');
    }

    if (
      principal.billingOnly &&
      !billingOnlyPathAllowed((request as { path?: string }).path)
    ) {
      throw new ForbiddenException(SUSPENDED_MESSAGE);
    }

    request.staff = principal;

    return true;
  }
}
