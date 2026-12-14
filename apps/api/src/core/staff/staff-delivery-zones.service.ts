import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import type { StaffSessionPrincipal } from './staff.types';

/**
 * W5 Administración, delivery: the branch admin turns delivery on and keeps its zones.
 * A zone made here is a circle around the branch's delivery origin. Its code starts with
 * RADIUS_PREFIX and its priority is the radius in meters, so where circles overlap the
 * smallest one (the nearest) wins at checkout. Zones made another way keep their area and
 * show as custom (no radius).
 */
export const RADIUS_PREFIX = 'R-';
const LIMITS = {
  radiusKm: [0.5, 30],
  fee: [0, 1000],
  minimumOrder: [0, 10000],
  eta: [1, 480],
} as const;

export interface ZoneInput {
  name: string;
  radiusKm: number | null;
  fee: number;
  minimumOrder: number;
  etaMin: number;
  etaMax: number;
  active: boolean;
}

interface ZoneRow {
  id: string;
  code: string;
  name: string;
  status: string;
  delivery_fee: string;
  minimum_order: string;
  eta_min_minutes: number;
  eta_max_minutes: number;
  priority: number;
}

const money = (
  v: unknown,
  [min, max]: readonly [number, number],
  label: string,
) => {
  if (
    typeof v !== 'number' ||
    !Number.isFinite(v) ||
    v < min ||
    v > max ||
    Math.round(v * 100) !== v * 100
  )
    throw new BadRequestException(
      `${label}: escribe un monto de Bs ${min} a Bs ${max}.`,
    );
  return v;
};

/** Validates a zone from the form. `custom` zones keep their own area, so radius is not asked. */
export function validateZone(input: unknown, custom = false): ZoneInput {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new BadRequestException('Datos de la zona inválidos.');
  const d = input as Record<string, unknown>;
  const allowed = [
    'name',
    'radiusKm',
    'fee',
    'minimumOrder',
    'etaMin',
    'etaMax',
    'active',
  ];
  if (Object.keys(d).some((k) => !allowed.includes(k)))
    throw new BadRequestException('Campos no permitidos.');
  const name =
    typeof d.name === 'string' ? d.name.trim().replace(/\s+/g, ' ') : '';
  // eslint-disable-next-line no-control-regex -- rejects control characters in user input
  if (name.length < 2 || name.length > 60 || /[\u0000-\u001f\u007f]/.test(name))
    throw new BadRequestException('Escribe un nombre de 2 a 60 caracteres.');
  let radiusKm: number | null = null;
  if (!custom) {
    const r = d.radiusKm;
    if (
      typeof r !== 'number' ||
      !Number.isFinite(r) ||
      r < LIMITS.radiusKm[0] ||
      r > LIMITS.radiusKm[1]
    )
      throw new BadRequestException(
        `El radio va de ${LIMITS.radiusKm[0]} a ${LIMITS.radiusKm[1]} km.`,
      );
    radiusKm = Math.round(r * 10) / 10;
  }
  const fee = money(d.fee, LIMITS.fee, 'Tarifa');
  const minimumOrder = money(
    d.minimumOrder,
    LIMITS.minimumOrder,
    'Pedido mínimo',
  );
  const whole = (v: unknown) =>
    typeof v === 'number' &&
    Number.isInteger(v) &&
    v >= LIMITS.eta[0] &&
    v <= LIMITS.eta[1];
  if (!whole(d.etaMin) || !whole(d.etaMax))
    throw new BadRequestException(
      `El tiempo va de ${LIMITS.eta[0]} a ${LIMITS.eta[1]} minutos.`,
    );
  const etaMin = d.etaMin as number,
    etaMax = d.etaMax as number;
  if (etaMax <= etaMin)
    throw new BadRequestException(
      `El tiempo «hasta» debe ser mayor que ${etaMin}.`,
    );
  if (typeof d.active !== 'boolean')
    throw new BadRequestException('Indica si la zona está activa.');
  return {
    name,
    radiusKm,
    fee,
    minimumOrder,
    etaMin,
    etaMax,
    active: d.active,
  };
}

/** A circle of `meters` around the branch origin ($lng, $lat), as the MultiPolygon the table stores. */
export const circleSql = (lng: string, lat: string, meters: string) =>
  `gis.ST_Multi(gis.ST_Buffer(gis.ST_SetSRID(gis.ST_MakePoint(${lng}::double precision,${lat}::double precision),4326)::gis.geography,${meters}::double precision,'quad_segs=16')::gis.geometry)`;

@Injectable()
export class StaffDeliveryZonesService {
  private readonly logger = new Logger(StaffDeliveryZonesService.name);
  constructor(private readonly db: DatabaseService) {}

  private authorize(p: StaffSessionPrincipal) {
    if (p.role !== 'ADMIN' || p.passwordChangeRequired)
      throw new ForbiddenException(
        'Solo el administrador puede configurar el delivery.',
      );
  }

  /** Locks the branch row (and checks the session is still a valid admin one) for the transaction. */
  private async branch(c: PoolClient, p: StaffSessionPrincipal) {
    const r = await c.query<{
      delivery_enabled: boolean;
      latitude: string | null;
      longitude: string | null;
      address: string | null;
      platform_delivery: boolean;
    }>(
      `select b.delivery_enabled, public.tenant_platform_delivery_v1(b.tenant_id) as platform_delivery, b.delivery_origin_latitude::text as latitude, b.delivery_origin_longitude::text as longitude, b.delivery_origin_address as address
       from public.branches b
       join public.tenants t on t.id=b.tenant_id
       join public.staff_user_branches sb on sb.tenant_id=b.tenant_id and sb.branch_id=b.id and sb.user_id=$3::uuid
       join public.staff_users u on u.tenant_id=sb.tenant_id and u.id=sb.user_id
       join public.staff_sessions s on s.tenant_id=sb.tenant_id and s.branch_id=sb.branch_id and s.user_id=sb.user_id and s.id=$4::uuid
       where b.tenant_id=$1::uuid and b.id=$2::uuid and t.status='ACTIVE' and b.status='ACTIVE'
         and sb.status='ACTIVE' and sb.role='ADMIN' and u.status='ACTIVE' and u.password_change_required=false
         and s.revoked_at is null and s.expires_at>now()
       for update of b for share of s, sb, u, t`,
      [p.tenantId, p.branchId, p.userId, p.sessionId],
    );
    if (!r.rows[0])
      throw new ForbiddenException('Sucursal o sesión no disponible.');
    return r.rows[0];
  }

  private async read(c: PoolClient, p: StaffSessionPrincipal) {
    const b = await this.branch(c, p);
    const zones = await c.query<ZoneRow>(
      `select id::text, code, name, status, delivery_fee::text, minimum_order::text, eta_min_minutes, eta_max_minutes, priority
       from public.delivery_zones where tenant_id=$1::uuid and branch_id=$2::uuid order by priority, code, id`,
      [p.tenantId, p.branchId],
    );
    return {
      deliveryEnabled: b.delivery_enabled,
      // V6: FastPay drivers (plan Tienda + Envíos) or the store's own delivery.
      platformDelivery: b.platform_delivery,
      origin:
        b.latitude != null && b.longitude != null
          ? { latitude: Number(b.latitude), longitude: Number(b.longitude) }
          : null,
      originAddress: b.address?.trim() || null,
      zones: zones.rows.map((z) => ({
        id: z.id,
        name: z.name,
        radiusKm: z.code.startsWith(RADIUS_PREFIX) ? z.priority / 1000 : null,
        fee: Number(z.delivery_fee),
        minimumOrder: Number(z.minimum_order),
        etaMin: z.eta_min_minutes,
        etaMax: z.eta_max_minutes,
        active: z.status === 'ACTIVE',
      })),
    };
  }

  private log(event: string, p: StaffSessionPrincipal) {
    this.logger.log(
      `${event} ` +
        JSON.stringify({
          tenant: p.tenantCode,
          branch: p.branchCode,
          operator: p.userCode,
        }),
    );
  }

  get(p: StaffSessionPrincipal) {
    this.authorize(p);
    return this.db.withTransaction((c) => this.read(c, p));
  }

  async setEnabled(p: StaffSessionPrincipal, input: unknown) {
    this.authorize(p);
    const d = input as Record<string, unknown> | null;
    if (
      !d ||
      typeof d !== 'object' ||
      Object.keys(d).join() !== 'enabled' ||
      typeof d.enabled !== 'boolean'
    )
      throw new BadRequestException('Indica si el delivery queda encendido.');
    const enabled = d.enabled;
    const result = await this.db.withTransaction(async (c) => {
      const b = await this.branch(c, p);
      if (enabled && (b.latitude == null || b.longitude == null))
        throw new ConflictException(
          'Primero marca la ubicación de la sucursal: desde ahí se miden las zonas.',
        );
      if (b.delivery_enabled !== enabled)
        await c.query(
          'update public.branches set delivery_enabled=$3, updated_at=clock_timestamp() where tenant_id=$1::uuid and id=$2::uuid',
          [p.tenantId, p.branchId, enabled],
        );
      return this.read(c, p);
    });
    this.log(enabled ? 'DELIVERY_ENABLED' : 'DELIVERY_DISABLED', p);
    return result;
  }

  async create(p: StaffSessionPrincipal, input: unknown) {
    this.authorize(p);
    const z = validateZone(input);
    const result = await this.db.withTransaction(async (c) => {
      const b = await this.branch(c, p);
      if (b.latitude == null || b.longitude == null)
        throw new ConflictException(
          'Primero marca la ubicación de la sucursal: desde ahí se miden las zonas.',
        );
      const count = await c.query<{ n: number }>(
        'select count(*)::int as n from public.delivery_zones where tenant_id=$1::uuid and branch_id=$2::uuid',
        [p.tenantId, p.branchId],
      );
      if (count.rows[0].n >= 20)
        throw new ConflictException('Una sucursal puede tener hasta 20 zonas.');
      const meters = Math.round(z.radiusKm! * 1000);
      await c.query(
        `insert into public.delivery_zones(tenant_id,branch_id,code,name,status,area,delivery_fee,minimum_order,eta_min_minutes,eta_max_minutes,priority)
         values($1::uuid,$2::uuid,$3,$4,$5,${circleSql('$6', '$7', '$13')},$8,$9,$10,$12,$11::int)`,
        [
          p.tenantId,
          p.branchId,
          RADIUS_PREFIX + randomBytes(6).toString('hex'),
          z.name,
          z.active ? 'ACTIVE' : 'INACTIVE',
          b.longitude,
          b.latitude,
          z.fee,
          z.minimumOrder,
          z.etaMin,
          meters,
          z.etaMax,
          meters,
        ],
      );
      return this.read(c, p);
    });
    this.log('DELIVERY_ZONE_CREATED', p);
    return result;
  }

  private async zone(c: PoolClient, p: StaffSessionPrincipal, id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id))
      throw new NotFoundException('Zona no encontrada.');
    const r = await c.query<{ code: string }>(
      'select code from public.delivery_zones where tenant_id=$1::uuid and branch_id=$2::uuid and id=$3::uuid for update',
      [p.tenantId, p.branchId, id],
    );
    if (!r.rows[0]) throw new NotFoundException('Zona no encontrada.');
    return r.rows[0];
  }

  async update(p: StaffSessionPrincipal, id: string, input: unknown) {
    this.authorize(p);
    const result = await this.db.withTransaction(async (c) => {
      const b = await this.branch(c, p);
      const current = await this.zone(c, p, id);
      const custom = !current.code.startsWith(RADIUS_PREFIX);
      const z = validateZone(input, custom);
      const args: unknown[] = [
        p.tenantId,
        p.branchId,
        id,
        z.name,
        z.active ? 'ACTIVE' : 'INACTIVE',
        z.fee,
        z.minimumOrder,
        z.etaMin,
        z.etaMax,
      ];
      let area = '';
      if (!custom) {
        if (b.latitude == null || b.longitude == null)
          throw new ConflictException(
            'Primero marca la ubicación de la sucursal: desde ahí se miden las zonas.',
          );
        const meters = Math.round(z.radiusKm! * 1000);
        args.push(meters, b.longitude, b.latitude, meters);
        area = `, priority=$10::int, area=${circleSql('$11', '$12', '$13')}`;
      }
      await c.query(
        `update public.delivery_zones set name=$4, status=$5, delivery_fee=$6, minimum_order=$7, eta_min_minutes=$8, eta_max_minutes=$9${area}, updated_at=clock_timestamp()
         where tenant_id=$1::uuid and branch_id=$2::uuid and id=$3::uuid`,
        args,
      );
      return this.read(c, p);
    });
    this.log('DELIVERY_ZONE_UPDATED', p);
    return result;
  }

  async remove(p: StaffSessionPrincipal, id: string) {
    this.authorize(p);
    const result = await this.db.withTransaction(async (c) => {
      await this.branch(c, p);
      await this.zone(c, p, id);
      const used = await c.query(
        'select 1 from public.deliveries where tenant_id=$1::uuid and branch_id=$2::uuid and zone_id=$3::uuid limit 1',
        [p.tenantId, p.branchId, id],
      );
      if (used.rows[0])
        throw new ConflictException(
          'Esta zona ya tiene envíos registrados. Apágala en lugar de eliminarla.',
        );
      await c.query(
        'delete from public.delivery_zones where tenant_id=$1::uuid and branch_id=$2::uuid and id=$3::uuid',
        [p.tenantId, p.branchId, id],
      );
      return this.read(c, p);
    });
    this.log('DELIVERY_ZONE_DELETED', p);
    return result;
  }
}
