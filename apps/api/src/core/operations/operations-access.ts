import {
  applyDecorators,
  BadRequestException,
  CallHandler,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NestInterceptor,
  SetMetadata,
  UnauthorizedException,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash, randomUUID } from 'node:crypto';
import { tap } from 'rxjs/operators';
import { SUSPENDED_MESSAGE } from '../staff/staff-session.guard';
import { billingOnlyPathAllowed, StaffService } from '../staff/staff.service';
import type { StaffAuthenticatedRequest } from '../staff/staff.types';
import {
  OPERATION_KEY,
  OPERATIONS_POLICY,
  ORDER_STATUSES_BY_ROLE,
  type Operation,
} from './operations-policy';

type OperationRequest = StaffAuthenticatedRequest & {
  method: string;
  path?: string;
  query?: Record<string, unknown>;
  body?: Record<string, unknown>;
  operationAudit?: { action: Operation; requestId: string };
};
const audit = new Logger('OperationsAudit');
const IMAGE_UPLOAD_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const VIDEO_UPLOAD_TYPES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);
const fingerprint = (value?: string) =>
  value ? createHash('sha256').update(value).digest('hex').slice(0, 16) : null;

// No headers, URLs, bodies, GPS, tokens, customer data or raw internal IDs.
function record(request: OperationRequest, outcome: string, status: number) {
  audit.log(
    JSON.stringify({
      event: 'operations.access.v1',
      requestId: request.operationAudit?.requestId,
      action: request.operationAudit?.action ?? 'unmapped',
      outcome,
      status,
      actor: fingerprint(request.staff?.userId),
      session: fingerprint(request.staff?.sessionId),
      tenant: fingerprint(request.staff?.tenantId),
      branch: fingerprint(request.staff?.branchId),
      role: request.staff?.role ?? null,
    }),
  );
}
@Injectable()
export class OperationsGuard implements CanActivate {
  constructor(
    private readonly staffService: StaffService,
    private readonly reflector: Reflector,
  ) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<OperationRequest>();
    context
      .switchToHttp()
      .getResponse<{ setHeader(name: string, value: string): void }>()
      .setHeader('Cache-Control', 'no-store');
    const action = this.reflector.getAllAndOverride<Operation>(OPERATION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    request.operationAudit = { action, requestId: randomUUID() };
    try {
      const token = this.staffService.readSessionToken(request.headers);
      const principal = token
        ? await this.staffService.resolveSession(token)
        : null;
      if (
        !principal ||
        !principal.tenantId ||
        !principal.branchId ||
        !principal.tenantCode ||
        !principal.branchCode ||
        !Number.isFinite(Date.parse(principal.expiresAt)) ||
        Date.parse(principal.expiresAt) <= Date.now()
      ) {
        throw new UnauthorizedException(
          'Inicia sesión en Operaciones para continuar.',
        );
      }
      request.staff = principal;
      // A store suspended for not paying: its ADMIN may only use «Mi plan».
      if (principal.billingOnly && !billingOnlyPathAllowed(request.path))
        throw new ForbiddenException(SUSPENDED_MESSAGE);
      if (
        principal.passwordChangeRequired ||
        !action ||
        !Object.prototype.hasOwnProperty.call(OPERATIONS_POLICY, action) ||
        !OPERATIONS_POLICY[action].roles.includes(principal.role)
      ) {
        throw new ForbiddenException(
          'Tu usuario no tiene permiso para esta acción.',
        );
      }
      // Compatibility parameters may assert scope, but can never select it.
      for (const supplied of [request.query, request.body]) {
        for (const [key, expected] of [
          ['tenant', principal.tenantCode],
          ['tenantCode', principal.tenantCode],
          ['branch', principal.branchCode],
          ['branchCode', principal.branchCode],
          ['tenantId', principal.tenantId],
          ['branchId', principal.branchId],
        ]) {
          const value = supplied?.[key];
          if (
            value !== undefined &&
            (typeof value !== 'string' ||
              value.trim().toUpperCase() !== expected.toUpperCase())
          ) {
            throw new ForbiddenException(
              'El alcance no corresponde a tu sesión.',
            );
          }
        }
      }
      if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
        const header = (name: string) =>
          typeof request.headers[name] === 'string'
            ? request.headers[name]
            : '';
        const origin = header('origin');
        const allowed = new Set(
          [
            ...(process.env.FLASH_ALLOWED_ORIGINS || '').split(','),
            process.env.FLASH_CUSTOMER_URL || '',
            ...(process.env.NODE_ENV !== 'production'
              ? ['http://localhost:3000']
              : []),
          ]
            .map((value) => value.trim())
            .filter(Boolean),
        );
        // Cookies require trusted Origin. Bearer clients still pass identical
        // session, role and scope checks; a shared key cannot bypass them.
        const bearer = header('authorization').startsWith('Bearer ');
        const contentType = header('content-type')
          .split(';')[0]
          .trim()
          .toLowerCase();
        // R4c: the catalog image upload sends the raw image. These types are not CORS-safelisted,
        // so a cross-site page still cannot send them without a preflight; Origin is checked below.
        const imageUpload =
          IMAGE_UPLOAD_TYPES.has(contentType) &&
          (/\/ops\/branch-configuration\/images$/.test(request.path ?? '') ||
            // A3: the private ID photos of «Activa tus cobros».
            /\/ops\/payout-verification\/documents$/.test(request.path ?? '') ||
            // V5: the photo of the courier receipt when an order is marked shipped.
            /\/ops\/shipping\/orders\/[0-9a-f-]{36}\/shipped$/i.test(
              request.path ?? '',
            ));
        // R5c: the simulated video upload sends the raw video file.
        const videoUpload =
          VIDEO_UPLOAD_TYPES.has(contentType) &&
          /\/ops\/videos\/[0-9a-f-]{36}\/file$/i.test(request.path ?? '');
        if (
          (contentType !== 'application/json' &&
            !imageUpload &&
            !videoUpload) ||
          header('sec-fetch-site') === 'cross-site' ||
          (origin ? !allowed.has(origin) : !bearer)
        ) {
          throw new ForbiddenException('Origen de solicitud no permitido.');
        }
      }
      if (action === 'orders.status') {
        const status = request.body?.status;
        if (typeof status !== 'string' || !status.trim())
          throw new BadRequestException('Indica un estado válido.');
        if (
          !ORDER_STATUSES_BY_ROLE[principal.role]?.includes(
            status.trim().toUpperCase(),
          )
        ) {
          throw new ForbiddenException(
            'Tu rol no puede realizar este cambio de estado.',
          );
        }
      }
      return true;
    } catch (error) {
      record(
        request,
        'DENIED',
        error instanceof HttpException ? error.getStatus() : 500,
      );
      throw error;
    }
  }
}
@Injectable()
export class OperationsAuditInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const request = context.switchToHttp().getRequest<OperationRequest>();
    return next.handle().pipe(
      tap({
        next: () =>
          record(
            request,
            'COMPLETED',
            context.switchToHttp().getResponse<{ statusCode: number }>()
              .statusCode,
          ),
        error: (error: unknown) =>
          record(
            request,
            'FAILED',
            error instanceof HttpException ? error.getStatus() : 500,
          ),
      }),
    );
  }
}
export const OperationsAccess = () =>
  applyDecorators(
    UseGuards(OperationsGuard),
    UseInterceptors(OperationsAuditInterceptor),
  );
export const OperationPermission = (action: Operation) =>
  SetMetadata(OPERATION_KEY, action);
