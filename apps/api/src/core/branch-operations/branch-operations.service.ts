import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { isPromotionCategory } from '../../commerce/cart/sauce-pricing';
import { DatabaseService } from '../database/database.service';
import type { StaffSessionPrincipal } from '../staff/staff.types';
import {
  defaultStates,
  serviceFitsBusiness,
  loadOffered,
  parseStates,
  SERVICE_KEYS,
  SERVICE_LABELS,
  validateTransition,
  type ServiceKey,
  type ServiceStates,
} from './service-policy';
const AUTH_BRANCH = `select b.id::text,b.delivery_enabled,b.cash_on_delivery_enabled from public.branches b join public.tenants t on t.id=b.tenant_id
 join public.staff_user_branches sb on sb.tenant_id=b.tenant_id and sb.branch_id=b.id and sb.user_id=$3::uuid
 join public.staff_users u on u.tenant_id=sb.tenant_id and u.id=sb.user_id
 join public.staff_sessions s on s.tenant_id=sb.tenant_id and s.branch_id=sb.branch_id and s.user_id=sb.user_id and s.id=$4::uuid
 where b.tenant_id=$1::uuid and b.id=$2::uuid and b.status='ACTIVE' and t.status='ACTIVE'
 and sb.status='ACTIVE' and sb.role='ADMIN' and u.status='ACTIVE' and u.password_change_required=false
 and s.revoked_at is null and s.expires_at>now()`;
const PRODUCTS = `select bp.product_id::text,p.name,c.name as category,c.slug as category_slug,
 bp.price::text,bp.currency,bp.is_available,bp.updated_at::text as updated,
 p.image_url,p.presentation_parent_id::text as parent_id,p.variant_size is not null as is_variant,p.variant_size as size,p.variant_color as color,bp.available_quantity as stock
 from public.branch_products bp join public.products p on p.tenant_id=bp.tenant_id and p.id=bp.product_id
 join public.product_categories c on c.tenant_id=p.tenant_id and c.id=p.category_id
 where bp.tenant_id=$1::uuid and bp.branch_id=$2::uuid and bp.removed_at is null and p.active=true and c.active=true`;
type ProductRow = {
  product_id: string;
  name: string;
  category: string;
  category_slug: string;
  price: string;
  currency: string;
  is_available: boolean;
  updated: string;
  image_url?: string | null;
  parent_id?: string | null;
  is_variant?: boolean;
  stock?: number | null;
  size?: string | null;
  color?: string | null;
};
export function objectInput(input: unknown, keys: string[]) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new BadRequestException('Datos inválidos.');
  const value = input as Record<string, unknown>;
  if (Object.keys(value).some((k) => !keys.includes(k)))
    throw new BadRequestException('Campos no permitidos.');
  return value;
}
export function changeReason(value: unknown) {
  if (
    typeof value !== 'string' ||
    value.trim().length < 5 ||
    value.trim().length > 200 ||
    // eslint-disable-next-line no-control-regex -- intentionally rejects control characters in user/provider input
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw new BadRequestException(
      'Escribe un motivo de 5 a 200 caracteres, sin datos personales.',
    );
  return value.trim();
}
export function priceInput(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^(0|[1-9]\d{0,5})(\.\d{1,2})?$/.test(value) ||
    Number(value) <= 0
  )
    throw new BadRequestException(
      'Indica un precio mayor que cero con hasta dos decimales.',
    );
  return Number(value).toFixed(2);
}
export function productRevision(row: ProductRow) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        row.product_id,
        row.price,
        row.currency,
        row.is_available,
        row.updated,
      ]),
    )
    .digest('hex');
}
@Injectable()
export class BranchOperationsService {
  constructor(private readonly db: DatabaseService) {}
  async authorize(c: PoolClient, p: StaffSessionPrincipal, write = false) {
    if (p.role !== 'ADMIN' || p.passwordChangeRequired)
      throw new ForbiddenException(
        'Solo un administrador puede configurar la sucursal.',
      );
    const r = await c.query<{
      id: string;
      delivery_enabled: boolean;
      cash_on_delivery_enabled: boolean;
    }>(
      AUTH_BRANCH +
        (write
          ? ' FOR UPDATE OF b FOR SHARE OF t,sb,u,s'
          : ' FOR SHARE OF b,t,sb,u,s'),
      [p.tenantId, p.branchId, p.userId, p.sessionId],
    );
    if (!r.rows[0])
      throw new ForbiddenException('Sesión administrativa no disponible.');
    return r.rows[0];
  }
  private async settings(c: PoolClient, tenant: string, branch: string) {
    const r = await c.query<{ revision: string; states: ServiceStates }>(
      'select revision::text,states from public.branch_service_settings where tenant_id=$1::uuid and branch_id=$2::uuid',
      [tenant, branch],
    );
    return r.rows[0]
      ? { revision: r.rows[0].revision, states: parseStates(r.rows[0].states) }
      : { revision: '0', states: defaultStates() };
  }
  private async active(c: PoolClient, tenant: string, branch: string) {
    const orders = await c.query<{ order_type: string; count: string }>(
      `select order_type,count(*)::text as count from public.orders where tenant_id=$1::uuid and branch_id=$2::uuid and status not in ('COMPLETED','CANCELLED') group by order_type`,
      [tenant, branch],
    );
    const reservations = await c.query<{ count: string }>(
      `select count(*)::text as count from public.table_reservations where tenant_id=$1::uuid and branch_id=$2::uuid and status in ('PENDING','CONFIRMED','SEATED')`,
      [tenant, branch],
    );
    const sessions = await c.query<{ count: string }>(
      `select count(*)::text as count from public.table_sessions where tenant_id=$1::uuid and branch_id=$2::uuid and status='OPEN'`,
      [tenant, branch],
    );
    const counts = Object.fromEntries(
      SERVICE_KEYS.map((k) => [k, 0]),
    ) as Record<ServiceKey, number>;
    for (const r of orders.rows) {
      counts.ORDERING += Number(r.count);
      if (SERVICE_KEYS.includes(r.order_type as ServiceKey))
        counts[r.order_type as ServiceKey] += Number(r.count);
    }
    counts.RESERVATIONS = Number(reservations.rows[0]?.count ?? 0);
    counts.DINE_IN +=
      counts.RESERVATIONS + Number(sessions.rows[0]?.count ?? 0);
    return counts;
  }
  async getServices(p: StaffSessionPrincipal) {
    return this.db.withTransaction(async (c) => {
      const branch = await this.authorize(c, p),
        settings = await this.settings(c, p.tenantId, p.branchId);
      return {
        tenantCode: p.tenantCode,
        branchCode: p.branchCode,
        ...settings,
        labels: SERVICE_LABELS,
        active: await this.active(c, p.tenantId, p.branchId),
        deliveryConfigured: branch.delivery_enabled,
        cashOnDelivery: branch.cash_on_delivery_enabled,
        // P5: services the business offers; the others are not shown in Administración.
        offered: await loadOffered(c, p.tenantId),
      };
    });
  }
  /** Cash on delivery for store orders (the driver collects it), turned on per branch. */
  async savePayments(p: StaffSessionPrincipal, input: unknown) {
    const data = objectInput(input, ['cashOnDelivery', 'reason']),
      reason = changeReason(data.reason);
    if (typeof data.cashOnDelivery !== 'boolean')
      throw new BadRequestException(
        'Indica si aceptas efectivo contra entrega.',
      );
    const enabled = data.cashOnDelivery;
    return this.db.withTransaction(async (c) => {
      const branch = await this.authorize(c, p, true);
      if (enabled && !branch.delivery_enabled)
        throw new ConflictException(
          'El efectivo contra entrega requiere que la sucursal tenga delivery configurado.',
        );
      // V6: only a FastPay driver collects cash; the store's own delivery leaves already paid with QR.
      if (enabled) {
        const drivers = await c.query<{ ok: boolean }>(
          'select public.tenant_platform_delivery_v1($1::uuid) as ok',
          [p.tenantId],
        );
        if (!drivers.rows[0]?.ok)
          throw new ConflictException(
            'El efectivo al recibir lo cobran los repartidores FastPay. Actívalos en Mi plan.',
          );
      }
      if (branch.cash_on_delivery_enabled !== enabled) {
        await c.query(
          'update public.branches set cash_on_delivery_enabled=$3 where tenant_id=$1::uuid and id=$2::uuid',
          [p.tenantId, p.branchId, enabled],
        );
        await this.audit(
          c,
          p,
          'PAYMENTS_UPDATED',
          null,
          reason,
          { cashOnDelivery: branch.cash_on_delivery_enabled },
          { cashOnDelivery: enabled },
        );
      }
      return { cashOnDelivery: enabled };
    });
  }
  async saveServices(p: StaffSessionPrincipal, input: unknown) {
    const data = objectInput(input, ['revision', 'states', 'reason']),
      states = parseStates(data.states),
      reason = changeReason(data.reason);
    if (typeof data.revision !== 'string' || !/^\d{1,19}$/.test(data.revision))
      throw new BadRequestException('Recarga la configuración.');
    return this.db.withTransaction(async (c) => {
      const branch = await this.authorize(c, p, true),
        before = await this.settings(c, p.tenantId, p.branchId);
      if (before.revision !== data.revision)
        throw new ConflictException(
          'La configuración cambió en otra sesión. Recarga y revisa antes de guardar.',
        );
      validateTransition(
        before.states,
        states,
        await this.active(c, p.tenantId, p.branchId),
      );
      if (
        states.DELIVERY === 'ENABLED' &&
        before.states.DELIVERY !== 'ENABLED' &&
        !branch.delivery_enabled
      )
        throw new ConflictException(
          'Delivery requiere configuración operativa de la sucursal.',
        );
      const result = await c.query<{ revision: string }>(
        `insert into public.branch_service_settings(tenant_id,branch_id,states) values($1::uuid,$2::uuid,$3::jsonb)
    on conflict(tenant_id,branch_id) do update set states=excluded.states,revision=branch_service_settings.revision+1,updated_at=clock_timestamp() returning revision::text`,
        [p.tenantId, p.branchId, JSON.stringify(states)],
      );
      await this.audit(c, p, 'SERVICES_UPDATED', null, reason, before, {
        revision: result.rows[0].revision,
        states,
      });
      return { revision: result.rows[0].revision, states };
    });
  }
  async publicServices(tenant: string | undefined, branch: string | undefined) {
    if (
      !tenant ||
      !branch ||
      ![tenant, branch].every((v) => /^[A-Za-z0-9_-]{1,80}$/.test(v))
    )
      throw new BadRequestException('Sucursal inválida.');
    const r = await this.db.query<{
      delivery_enabled: boolean;
      cash_on_delivery_enabled: boolean;
      store_delivery: boolean;
      business_category: string;
      offered_services: string[] | null;
      states: ServiceStates | null;
      prep_minutes: number | null;
      fee_from: string | null;
      minimum_order: string | null;
      eta_min: number | null;
      eta_max: number | null;
    }>(
      `select b.delivery_enabled,(b.cash_on_delivery_enabled and public.tenant_platform_delivery_v1(t.id)) as cash_on_delivery_enabled,
          not public.tenant_platform_delivery_v1(t.id) as store_delivery,t.business_category,t.offered_services,s.states,b.delivery_default_prep_minutes as prep_minutes,
          z.fee_from::text as fee_from,z.minimum_order::text as minimum_order,z.eta_min,z.eta_max
   from public.branches b join public.tenants t on t.id=b.tenant_id
   left join public.branch_service_settings s on s.tenant_id=b.tenant_id and s.branch_id=b.id
   left join lateral (select min(dz.delivery_fee) as fee_from,min(dz.minimum_order) as minimum_order,
       min(dz.eta_min_minutes) as eta_min,max(dz.eta_max_minutes) as eta_max
     from public.delivery_zones dz where dz.tenant_id=b.tenant_id and dz.branch_id=b.id and dz.status='ACTIVE') z on true
   where t.code=$1 and b.code=$2 and t.status='ACTIVE' and b.status='ACTIVE'`,
      [tenant, branch],
    );
    if (!r.rows[0]) throw new NotFoundException('Sucursal no disponible.');
    const row = r.rows[0],
      states = row.states ? parseStates(row.states) : defaultStates();
    const available = Object.fromEntries(
      SERVICE_KEYS.map((k) => [
        k,
        states[k] === 'ENABLED' &&
          (k !== 'DELIVERY' || row.delivery_enabled) &&
          serviceFitsBusiness(k, row.business_category, row.offered_services),
      ]),
    ) as Record<ServiceKey, boolean>;
    return {
      available,
      // How the customer may pay a delivery order: QR always, cash only where the branch allows it.
      cashOnDelivery: available.DELIVERY && row.cash_on_delivery_enabled,
      // V6: the store sends delivery orders with its own delivery (Yango, PedidosYa…), paid with QR first.
      storeDelivery: available.DELIVERY && row.store_delivery,
      // What the store header shows: delivery time window, cheapest fee and smallest minimum.
      delivery:
        available.DELIVERY && row.eta_min != null && row.eta_max != null
          ? {
              etaMin: row.eta_min,
              etaMax: row.eta_max,
              feeFrom: row.fee_from != null ? Number(row.fee_from) : null,
              minimumOrder:
                row.minimum_order != null ? Number(row.minimum_order) : null,
            }
          : null,
      pickupMinutes: row.prep_minutes ?? null,
    };
  }
  async getProducts(p: StaffSessionPrincipal) {
    return this.db.withTransaction(async (c) => {
      await this.authorize(c, p);
      const r = await c.query<ProductRow>(
        PRODUCTS + ' order by c.sort_order,p.name',
        [p.tenantId, p.branchId],
      );
      return {
        products: r.rows.map((row) => ({
          id: row.product_id,
          name: row.name,
          category: row.category,
          price: row.price,
          currency: row.currency,
          available: row.is_available,
          priceLocked: isPromotionCategory(p, row.category_slug),
          revision: productRevision(row),
          imageUrl: row.image_url ?? null,
          parentId: row.parent_id ?? null,
          variant: row.is_variant ?? false,
          size: row.size ?? null,
          color: row.color ?? null,
          stock: row.stock ?? null,
        })),
      };
    });
  }
  async saveProduct(p: StaffSessionPrincipal, id: string, input: unknown) {
    const data = objectInput(input, [
        'revision',
        'price',
        'available',
        'reason',
      ]),
      price = priceInput(data.price),
      reason = changeReason(data.reason);
    if (
      typeof data.available !== 'boolean' ||
      typeof data.revision !== 'string' ||
      !/^[a-f0-9]{64}$/.test(data.revision)
    )
      throw new BadRequestException('Datos de producto inválidos.');
    return this.db.withTransaction(async (c) => {
      await this.authorize(c, p, true);
      const r = await c.query<ProductRow>(
          PRODUCTS + ' and bp.product_id=$3::uuid for update of bp',
          [p.tenantId, p.branchId, id],
        ),
        row = r.rows[0];
      if (!row)
        throw new NotFoundException('Producto no disponible en esta sucursal.');
      if (productRevision(row) !== data.revision)
        throw new ConflictException(
          'El producto cambió. Recarga el catálogo antes de guardar.',
        );
      if (
        isPromotionCategory(p, row.category_slug) &&
        Number(price) !== Number(row.price)
      )
        throw new ConflictException(
          'El precio adicional de salsas pertenece a la regla de dos incluidas y Bs 7 por adicional.',
        );
      await c.query(
        'update public.branch_products set price=$4::numeric,is_available=$5,updated_at=clock_timestamp() where tenant_id=$1::uuid and branch_id=$2::uuid and product_id=$3::uuid',
        [p.tenantId, p.branchId, id, price, data.available],
      );
      await this.audit(
        c,
        p,
        'PRODUCT_UPDATED',
        id,
        reason,
        {
          price: row.price,
          available: row.is_available,
          revision: data.revision,
        },
        { price, available: data.available },
      );
      return { saved: true };
    });
  }
  audit(
    c: PoolClient,
    p: StaffSessionPrincipal,
    action: string,
    target: string | null,
    reason: string,
    before: unknown,
    after: unknown,
  ) {
    return c.query(
      `insert into public.branch_operations_audit(tenant_id,branch_id,actor_id,action,target_id,reason,before_value,after_value)
   values($1::uuid,$2::uuid,$3::uuid,$4,$5::uuid,$6,$7::jsonb,$8::jsonb)`,
      [
        p.tenantId,
        p.branchId,
        p.userId,
        action,
        target,
        reason,
        JSON.stringify(before),
        JSON.stringify(after),
      ],
    );
  }
}
