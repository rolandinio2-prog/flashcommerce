import { Controller, Get, Module, Req } from '@nestjs/common';
import {
  GRACE_DAYS,
  addDays,
  subscriptionState,
  todayIn,
} from '../../platform/billing-rules';
import { DatabaseService } from '../database/database.service';
import { StaffModule } from '../staff/staff.module';
import type { StaffAuthenticatedRequest } from '../staff/staff.types';
import {
  OperationsAccess,
  OperationsGuard,
  OperationsAuditInterceptor,
  OperationPermission,
} from './operations-access';
import {
  STORE_ADDRESS_COLUMNS,
  storeOrigin,
  type StoreAddress,
} from '../../platform/store-domains';
import { getOperationsCapabilities } from './operations-policy';
import { loadOffered } from '../branch-operations/service-policy';

@Controller('ops/access')
@OperationsAccess()
export class OperationsCapabilitiesController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  @OperationPermission('access.read')
  async get(@Req() request: StaffAuthenticatedRequest) {
    // Products the business has contracted (R4), so the UI can hide areas it cannot use.
    const products = await this.db.query<{ product: string }>(
      "select product from public.tenant_products where tenant_id=$1::uuid and status='ACTIVE' order by product",
      [request.staff.tenantId],
    );
    // Subscription notice (R4b): only shown while due soon or in grace; exempt businesses get null.
    const sub = await this.db.query<{ paid_until: string }>(
      'select paid_until::text from public.tenant_subscriptions where tenant_id=$1::uuid',
      [request.staff.tenantId],
    );
    // T7: how the business and the branch are called, for the header of Ops.
    const names = await this.db.query<
      StoreAddress & {
        name: string;
        branch_name: string;
        logo_image_id: string | null;
        brand_color: string | null;
      }
    >(
      `select t.name, b.name as branch_name, tb.logo_image_id::text, tb.brand_color,
              ${STORE_ADDRESS_COLUMNS}
         from public.tenants t
         join public.branches b on b.tenant_id = t.id and b.id = $2::uuid
         left join public.tenant_branding tb on tb.tenant_id = t.id
        where t.id = $1::uuid`,
      [request.staff.tenantId, request.staff.branchId],
    );
    const store = names.rows[0];
    const paidUntil = sub.rows[0]?.paid_until;
    const status = paidUntil ? subscriptionState(paidUntil, todayIn()) : null;
    return {
      version: 'operations.access.v1',
      tenantCode: request.staff.tenantCode,
      branchCode: request.staff.branchCode,
      store: store
        ? {
            name: store.name,
            branchName: store.branch_name,
            logoUrl: store.logo_image_id
              ? `/api/v1/catalog/images/${store.logo_image_id}`
              : null,
            brandColor: store.brand_color,
            // Where its customers enter; null when it opens by its path (local).
            origin: storeOrigin(process.env.FLASH_CUSTOMER_URL, store),
          }
        : null,
      ...getOperationsCapabilities(request.staff.role),
      products: products.rows.map((r) => r.product),
      // P5: services the business offers, so Ops hides Mesas and Reservas for shops.
      services: await loadOffered(this.db, request.staff.tenantId),
      subscription:
        paidUntil && status && status.state !== 'ACTIVE'
          ? {
              ...status,
              paidUntil,
              suspendsOn: addDays(paidUntil, GRACE_DAYS + 1),
            }
          : null,
    };
  }
}
@Module({
  imports: [StaffModule],
  controllers: [OperationsCapabilitiesController],
  providers: [OperationsGuard, OperationsAuditInterceptor],
  exports: [StaffModule, OperationsGuard, OperationsAuditInterceptor],
})
export class OperationsModule {}
