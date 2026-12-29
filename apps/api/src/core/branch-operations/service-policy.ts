import { BadRequestException, ConflictException } from '@nestjs/common';
import type { PoolClient, QueryResultRow } from 'pg';
export const SERVICE_KEYS = [
  'ORDERING',
  'DELIVERY',
  'TAKEAWAY',
  'PICKUP',
  'DINE_IN',
  'RESERVATIONS',
] as const;
export type ServiceKey = (typeof SERVICE_KEYS)[number];
export type ServiceState = 'ENABLED' | 'DRAINING' | 'DISABLED';
export type ServiceStates = Record<ServiceKey, ServiceState>;
export const SERVICE_LABELS: Record<ServiceKey, string> = {
  ORDERING: 'Nuevos pedidos',
  DELIVERY: 'Delivery',
  TAKEAWAY: 'Retiro en local',
  PICKUP: 'Retiro programado',
  DINE_IN: 'Consumo en local',
  RESERVATIONS: 'Reservas de mesas',
};
/** Table reservations only make sense for restaurants: other businesses never offer them. */
export const offersReservations = (
  businessCategory: string | null | undefined,
) => businessCategory === 'COMIDA';

/** P5: what a business offers its customers, chosen on the platform (tenants.offered_services). */
export const OFFERED_SERVICES = [
  'TAKEAWAY',
  'DELIVERY',
  'SHIPPING',
  'DINE_IN',
  'RESERVATIONS',
] as const;
export type OfferedService = (typeof OFFERED_SERVICES)[number];
const RESTAURANT_ONLY: readonly OfferedService[] = ['DINE_IN', 'RESERVATIONS'];

/** The usual services for a business category: restaurants offer everything, other businesses never tables or reservations. */
export const defaultOffered = (
  businessCategory: string | null | undefined,
): OfferedService[] =>
  OFFERED_SERVICES.filter(
    (s) => offersReservations(businessCategory) || !RESTAURANT_ONLY.includes(s),
  );

/**
 * What the business really offers: its own choice (null = default for its category). Tables and
 * reservations are dropped for a business that is not a restaurant, whatever was stored.
 */
export function effectiveOffered(
  businessCategory: string | null | undefined,
  offered: readonly string[] | null | undefined,
): OfferedService[] {
  const base = offered ?? defaultOffered(businessCategory);
  return OFFERED_SERVICES.filter(
    (s) =>
      base.includes(s) &&
      (offersReservations(businessCategory) || !RESTAURANT_ONLY.includes(s)),
  );
}

/** Validates a list of offered services sent by the platform console. */
export function parseOffered(
  value: unknown,
  businessCategory: string | null | undefined,
): OfferedService[] {
  if (
    !Array.isArray(value) ||
    value.some(
      (v) =>
        typeof v !== 'string' ||
        !(OFFERED_SERVICES as readonly string[]).includes(v),
    )
  )
    throw new BadRequestException('Elige los servicios de la lista.');
  const list = OFFERED_SERVICES.filter((s) => value.includes(s));
  if (
    !offersReservations(businessCategory) &&
    list.some((s) => RESTAURANT_ONLY.includes(s))
  )
    throw new BadRequestException(
      'Comer en el local y Reservas son solo para el rubro Comida.',
    );
  return list;
}

/** Which offered service a branch service belongs to (ORDERING is the store itself). */
const OFFER_OF: Record<ServiceKey, OfferedService | null> = {
  ORDERING: null,
  DELIVERY: 'DELIVERY',
  TAKEAWAY: 'TAKEAWAY',
  PICKUP: 'TAKEAWAY',
  DINE_IN: 'DINE_IN',
  RESERVATIONS: 'RESERVATIONS',
};

/** A branch service fits the business when its category allows it and the business offers it. */
export const serviceFitsBusiness = (
  key: ServiceKey,
  businessCategory: string | null | undefined,
  offered?: readonly string[] | null,
) =>
  OFFER_OF[key] === null ||
  effectiveOffered(businessCategory, offered).includes(OFFER_OF[key]);
export const defaultStates = (): ServiceStates =>
  Object.fromEntries(SERVICE_KEYS.map((k) => [k, 'ENABLED'])) as ServiceStates;
export function parseStates(value: unknown): ServiceStates {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new BadRequestException('Configuración de servicios inválida.');
  const record = value as Record<string, unknown>;
  if (
    Object.keys(record).length !== SERVICE_KEYS.length ||
    SERVICE_KEYS.some(
      (k) =>
        typeof record[k] !== 'string' ||
        !['ENABLED', 'DRAINING', 'DISABLED'].includes(record[k]),
    )
  )
    throw new BadRequestException('Indica el estado de cada servicio.');
  return { ...record } as ServiceStates;
}
export function validateTransition(
  before: ServiceStates,
  after: ServiceStates,
  active: Record<ServiceKey, number>,
) {
  if (after.RESERVATIONS === 'ENABLED' && after.DINE_IN !== 'ENABLED')
    throw new ConflictException(
      'Pausa las nuevas reservas antes de cerrar el consumo en local.',
    );
  for (const key of SERVICE_KEYS) {
    if (after[key] === 'DISABLED' && before[key] === 'ENABLED')
      throw new ConflictException(
        'Primero pausa las nuevas solicitudes y termina las operaciones pendientes.',
      );
    if (after[key] === 'DISABLED' && active[key] > 0)
      throw new ConflictException(
        `${SERVICE_LABELS[key]} tiene operaciones pendientes.`,
      );
  }
}
// Shared branch lock serializes new admissions with configuration/price edits
// until the caller commits. Missing settings preserve existing behavior;
// database errors must never silently enable services.
export async function lockBranchAdmission(
  client: PoolClient,
  tenantId: string,
  branchId: string,
  required: ServiceKey[],
) {
  const branch = await client.query<{
    delivery_enabled: boolean;
    business_category: string;
    offered_services: string[] | null;
  }>(
    `select b.delivery_enabled, t.business_category, t.offered_services from public.branches b join public.tenants t on t.id=b.tenant_id
    where b.tenant_id=$1::uuid and b.id=$2::uuid and b.status='ACTIVE' and t.status='ACTIVE' for share of b,t`,
    [tenantId, branchId],
  );
  if (!branch.rows[0])
    throw new ConflictException('La sucursal no está disponible.');
  const r = await client.query<{ states: ServiceStates }>(
    'select states from public.branch_service_settings where tenant_id=$1::uuid and branch_id=$2::uuid',
    [tenantId, branchId],
  );
  const states = r.rows[0] ? parseStates(r.rows[0].states) : defaultStates();
  for (const key of required)
    if (
      states[key] !== 'ENABLED' ||
      (key === 'DELIVERY' && !branch.rows[0].delivery_enabled) ||
      !serviceFitsBusiness(
        key,
        branch.rows[0].business_category,
        branch.rows[0].offered_services,
      )
    )
      throw new ConflictException(
        `${SERVICE_LABELS[key]} no acepta nuevas solicitudes. Tus pedidos existentes se conservan.`,
      );
}

/** P5: the services a business offers, for the staff screens (Ops strip, Administración). */
export async function loadOffered(
  client: {
    query<T extends QueryResultRow>(
      text: string,
      values?: unknown[],
    ): Promise<{ rows: T[] }>;
  },
  tenantId: string,
): Promise<OfferedService[]> {
  const r = await client.query<{
    business_category: string | null;
    offered_services: string[] | null;
  }>(
    'select business_category, offered_services from public.tenants where id=$1::uuid',
    [tenantId],
  );
  const row = r.rows[0];
  return row
    ? effectiveOffered(row.business_category, row.offered_services)
    : [];
}

const several = (n: number, one: string, many: string) =>
  n ? [`${n} ${n === 1 ? one : many}`] : [];

/**
 * The console cannot take tables or reservations away while a branch still has some: Ops would hide the tabs
 * that finish them. Call it with the business row locked FOR UPDATE: new ones wait in `lockBranchAdmission`.
 */
export async function assertCanStopOffering(
  client: PoolClient,
  tenantId: string,
  before: readonly OfferedService[],
  after: readonly OfferedService[],
) {
  const removed = RESTAURANT_ONLY.filter(
    (s) => before.includes(s) && !after.includes(s),
  );
  if (!removed.length) return;
  const r = await client.query<{
    tables: number;
    orders: number;
    reservations: number;
  }>(
    `select (select count(*)::int from public.table_sessions where tenant_id=$1::uuid and status='OPEN') as tables,
            (select count(*)::int from public.orders where tenant_id=$1::uuid and order_type='DINE_IN'
                and status not in ('COMPLETED','CANCELLED')) as orders,
            (select count(*)::int from public.table_reservations where tenant_id=$1::uuid
                and status in ('PENDING','CONFIRMED','SEATED')) as reservations`,
    [tenantId],
  );
  const { tables, orders, reservations } = r.rows[0];
  // A reservation ends at a table, so it also needs «Comer en el local».
  const pending = [
    ...(removed.includes('DINE_IN')
      ? [
          ...several(tables, 'mesa abierta', 'mesas abiertas'),
          ...several(
            orders,
            'pedido en el local sin terminar',
            'pedidos en el local sin terminar',
          ),
        ]
      : []),
    ...several(reservations, 'reserva pendiente', 'reservas pendientes'),
  ];
  if (pending.length)
    throw new ConflictException(
      `No se puede quitar ${removed.map((s) => (s === 'DINE_IN' ? '«Comer en el local»' : '«Reservas»')).join(' ni ')} todavía. El negocio tiene: ${pending.join(', ')}. Primero debe terminar o cancelar lo pendiente en Ops.`,
    );
}
