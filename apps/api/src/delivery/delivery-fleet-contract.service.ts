import { randomBytes } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { DatabaseService } from '../core/database/database.service';
import type { StaffSessionPrincipal } from '../core/staff/staff.types';
import { requireUuid } from './delivery-helpers';

type Db = Pick<DatabaseService, 'query'>;

export type TariffZone = {
  code: string;
  name: string;
  fee: number;
  etaMin: number;
  etaMax: number;
};

/** Fleets listed within this distance of the store branch count as «its city». */
const DIRECTORY_RADIUS_METERS = 40_000;

/**
 * E4 «Contrato entre tienda y flota» (Pencil fastpay-web V6: NPuR9, PNv3f, E4Zot, l3t55).
 * Store side: directory, request, cancel, end, accept a new tariff (per branch).
 * Fleet side: profile (listed, base), requests to accept or reject, clients.
 */
@Injectable()
export class DeliveryFleetContractService {
  constructor(private readonly databaseService: DatabaseService) {}

  private requireRole(staff: StaffSessionPrincipal, write: boolean) {
    if (staff.role === 'ADMIN') return;
    if (!write && staff.role === 'MANAGER') return;
    throw new ForbiddenException(
      write
        ? 'Solo el administrador puede cambiar el contrato.'
        : 'Solo el administrador o el encargado ven esta sección.',
    );
  }

  private async assertDeliveryProduct(db: Db, tenantId: string) {
    const r = await db.query<{ ok: boolean }>(
      "select exists(select 1 from public.tenant_products where tenant_id=$1::uuid and product='DELIVERY' and status='ACTIVE') as ok",
      [tenantId],
    );
    if (!r.rows[0]?.ok)
      throw new ForbiddenException(
        'El producto Delivery no está activo para este negocio.',
      );
  }

  static async tariffOf(db: Db, tenantId: string, branchId: string) {
    const r = await db.query<{
      code: string;
      name: string;
      fee: string;
      eta_min: number;
      eta_max: number;
    }>(
      `select code, name, delivery_fee::text as fee, eta_min_minutes as eta_min, eta_max_minutes as eta_max
         from public.delivery_zones
        where tenant_id=$1::uuid and branch_id=$2::uuid and status='ACTIVE'
        order by priority, code, id`,
      [tenantId, branchId],
    );
    return r.rows.map((z): TariffZone => ({
      code: z.code,
      name: z.name,
      fee: Number(z.fee),
      etaMin: z.eta_min,
      etaMax: z.eta_max,
    }));
  }

  // ---------------- store side ----------------

  async directory(staff: StaffSessionPrincipal) {
    this.requireRole(staff, false);
    const r = await this.databaseService.query<{
      tenant_id: string;
      name: string;
      description: string | null;
      base_branch_id: string;
      drivers: number;
    }>(
      `select p.tenant_id::text, t.name, p.description, p.base_branch_id::text,
              (select count(distinct db.driver_id)::int from public.delivery_driver_branches db
                 join public.delivery_drivers drv on drv.id = db.driver_id and drv.status = 'ACTIVE'
                where db.tenant_id = p.tenant_id and db.status = 'ENABLED') as drivers
         from public.delivery_fleet_profiles p
         join public.tenants t on t.id = p.tenant_id and t.status = 'ACTIVE'
         join public.branches fb on fb.tenant_id = p.tenant_id and fb.id = p.base_branch_id
         left join public.branches sb on sb.tenant_id = $1::uuid and sb.id = $2::uuid
        where p.listed and p.tenant_id <> $1::uuid
          and exists (select 1 from public.tenant_products tp where tp.tenant_id = p.tenant_id
                        and tp.product = 'DELIVERY' and tp.status = 'ACTIVE')
          and (sb.delivery_origin_latitude is null or fb.delivery_origin_latitude is null
               or gis.ST_DWithin(
                    gis.ST_SetSRID(gis.ST_MakePoint(sb.delivery_origin_longitude::float8, sb.delivery_origin_latitude::float8), 4326)::gis.geography,
                    gis.ST_SetSRID(gis.ST_MakePoint(fb.delivery_origin_longitude::float8, fb.delivery_origin_latitude::float8), 4326)::gis.geography,
                    $3))
        order by t.name`,
      [staff.tenantId, staff.branchId, DIRECTORY_RADIUS_METERS],
    );
    const fleets = [];
    for (const f of r.rows) {
      const tariff = await DeliveryFleetContractService.tariffOf(
        this.databaseService,
        f.tenant_id,
        f.base_branch_id,
      );
      if (tariff.length === 0) continue;
      fleets.push({
        id: f.tenant_id,
        name: f.name,
        description: f.description,
        drivers: f.drivers,
        zones: tariff.map((z) => z.name),
        fromFee: Math.min(...tariff.map((z) => z.fee)),
        tariff,
      });
    }
    return { fleets };
  }

  async storeContract(staff: StaffSessionPrincipal) {
    this.requireRole(staff, false);
    const r = await this.databaseService.query<{
      id: string;
      status: string;
      fleet_tenant_id: string;
      fleet_name: string;
      tariff: TariffZone[];
      tariff_version: number;
      current_version: number | null;
      base_branch_id: string | null;
      requested_at: string;
      responded_at: string | null;
      month_total: number;
      month_fleet: number;
    }>(
      `select c.id::text, c.status, c.fleet_tenant_id::text, t.name as fleet_name, c.tariff, c.tariff_version,
              p.tariff_version as current_version, p.base_branch_id::text,
              c.requested_at::text, c.responded_at::text,
              (select count(*)::int from public.deliveries d
                where d.tenant_id = c.store_tenant_id and d.branch_id = c.store_branch_id
                  and d.created_at >= date_trunc('month', now())) as month_total,
              (select count(*)::int from public.deliveries d
                where d.fleet_contract_id = c.id and d.created_at >= date_trunc('month', now())) as month_fleet
         from public.delivery_fleet_contracts c
         join public.tenants t on t.id = c.fleet_tenant_id
         left join public.delivery_fleet_profiles p on p.tenant_id = c.fleet_tenant_id
        where c.store_tenant_id = $1::uuid and c.store_branch_id = $2::uuid
          and c.status in ('REQUESTED', 'ACTIVE')
        limit 1`,
      [staff.tenantId, staff.branchId],
    );
    const c = r.rows[0];
    if (!c) return { contract: null };
    const needsTariffAcceptance =
      c.status === 'ACTIVE' &&
      c.current_version !== null &&
      c.current_version > c.tariff_version;
    const newTariff =
      needsTariffAcceptance && c.base_branch_id
        ? await DeliveryFleetContractService.tariffOf(
            this.databaseService,
            c.fleet_tenant_id,
            c.base_branch_id,
          )
        : null;
    return {
      contract: {
        id: c.id,
        status: c.status,
        fleet: { id: c.fleet_tenant_id, name: c.fleet_name },
        tariff: c.tariff,
        newTariff,
        needsTariffAcceptance,
        requestedAt: new Date(c.requested_at).toISOString(),
        respondedAt: c.responded_at
          ? new Date(c.responded_at).toISOString()
          : null,
        month: { total: c.month_total, byFleet: c.month_fleet },
      },
    };
  }

  async request(staff: StaffSessionPrincipal, fleetIdInput: unknown) {
    this.requireRole(staff, true);
    const fleetId = requireUuid(fleetIdInput, 'fleetId');
    if (fleetId === staff.tenantId)
      throw new BadRequestException('No puedes contratar a tu propio negocio.');
    return this.databaseService.withTransaction(async (client) => {
      const p = await client.query<{
        base_branch_id: string;
        tariff_version: number;
      }>(
        `select p.base_branch_id::text, p.tariff_version from public.delivery_fleet_profiles p
           join public.tenants t on t.id = p.tenant_id and t.status = 'ACTIVE'
          where p.tenant_id = $1::uuid and p.listed
            and exists (select 1 from public.tenant_products tp where tp.tenant_id = p.tenant_id
                          and tp.product = 'DELIVERY' and tp.status = 'ACTIVE')
          for share of p`,
        [fleetId],
      );
      const profile = p.rows[0];
      if (!profile)
        throw new NotFoundException('La empresa de envíos no está disponible.');
      const tariff = await DeliveryFleetContractService.tariffOf(
        client,
        fleetId,
        profile.base_branch_id,
      );
      if (tariff.length === 0)
        throw new ConflictException('La empresa todavía no publicó su tarifa.');
      try {
        await client.query(
          `insert into public.delivery_fleet_contracts
             (store_tenant_id, store_branch_id, fleet_tenant_id, status, tariff, tariff_version)
           values ($1::uuid, $2::uuid, $3::uuid, 'REQUESTED', $4::jsonb, $5)`,
          [
            staff.tenantId,
            staff.branchId,
            fleetId,
            JSON.stringify(tariff),
            profile.tariff_version,
          ],
        );
      } catch (e) {
        if ((e as { code?: string }).code === '23505')
          throw new ConflictException(
            'Esta sucursal ya tiene una empresa de envíos o una solicitud pendiente.',
          );
        throw e;
      }
      return { ok: true };
    });
  }

  private async closeStore(
    staff: StaffSessionPrincipal,
    from: 'REQUESTED' | 'ACTIVE',
    to: 'CANCELLED' | 'ENDED',
  ) {
    this.requireRole(staff, true);
    const r = await this.databaseService.query(
      `update public.delivery_fleet_contracts
          set status = $4, ended_at = now(), updated_at = now()
        where store_tenant_id = $1::uuid and store_branch_id = $2::uuid and status = $3
        returning id`,
      [staff.tenantId, staff.branchId, from, to],
    );
    if (!r.rowCount)
      throw new ConflictException(
        from === 'REQUESTED'
          ? 'No hay una solicitud pendiente.'
          : 'No hay un contrato activo.',
      );
    return { ok: true };
  }

  cancel(staff: StaffSessionPrincipal) {
    return this.closeStore(staff, 'REQUESTED', 'CANCELLED');
  }

  end(staff: StaffSessionPrincipal) {
    // Deliveries already with the fleet finish there; no new ones pass.
    return this.closeStore(staff, 'ACTIVE', 'ENDED');
  }

  async acceptTariff(staff: StaffSessionPrincipal) {
    this.requireRole(staff, true);
    return this.databaseService.withTransaction(async (client) => {
      const r = await client.query<{
        id: string;
        fleet_tenant_id: string;
        base_branch_id: string;
        current_version: number;
        tariff_version: number;
      }>(
        `select c.id::text, c.fleet_tenant_id::text, p.base_branch_id::text,
                p.tariff_version as current_version, c.tariff_version
           from public.delivery_fleet_contracts c
           join public.delivery_fleet_profiles p on p.tenant_id = c.fleet_tenant_id
          where c.store_tenant_id = $1::uuid and c.store_branch_id = $2::uuid and c.status = 'ACTIVE'
          for update of c`,
        [staff.tenantId, staff.branchId],
      );
      const c = r.rows[0];
      if (!c) throw new ConflictException('No hay un contrato activo.');
      if (c.current_version <= c.tariff_version) return { ok: true };
      const tariff = await DeliveryFleetContractService.tariffOf(
        client,
        c.fleet_tenant_id,
        c.base_branch_id,
      );
      await client.query(
        `update public.delivery_fleet_contracts
            set tariff = $2::jsonb, tariff_version = $3, updated_at = now()
          where id = $1::uuid`,
        [c.id, JSON.stringify(tariff), c.current_version],
      );
      return { ok: true };
    });
  }

  // ---------------- fleet side ----------------

  async fleetAdmin(staff: StaffSessionPrincipal) {
    this.requireRole(staff, false);
    await this.assertDeliveryProduct(this.databaseService, staff.tenantId);
    const p = await this.databaseService.query<{
      listed: boolean;
      base_branch_id: string;
      base_name: string;
      tariff_version: number;
    }>(
      `select p.listed, p.base_branch_id::text, b.name as base_name, p.tariff_version
         from public.delivery_fleet_profiles p
         join public.branches b on b.id = p.base_branch_id
        where p.tenant_id = $1::uuid`,
      [staff.tenantId],
    );
    const profile = p.rows[0] ?? null;
    const baseId = profile?.base_branch_id ?? staff.branchId;
    const tariff = await DeliveryFleetContractService.tariffOf(
      this.databaseService,
      staff.tenantId,
      baseId,
    );
    const c = await this.databaseService.query<{
      id: string;
      status: string;
      store_name: string;
      branch_name: string;
      tariff_version: number;
      requested_at: string;
      month_deliveries: number;
    }>(
      `select c.id::text, c.status, t.name as store_name, b.name as branch_name, c.tariff_version,
              c.requested_at::text,
              (select count(*)::int from public.deliveries d
                where d.fleet_contract_id = c.id and d.created_at >= date_trunc('month', now())) as month_deliveries
         from public.delivery_fleet_contracts c
         join public.tenants t on t.id = c.store_tenant_id
         join public.branches b on b.id = c.store_branch_id
        where c.fleet_tenant_id = $1::uuid and c.status in ('REQUESTED', 'ACTIVE')
        order by c.requested_at desc`,
      [staff.tenantId],
    );
    const version = profile?.tariff_version ?? 1;
    return {
      profile: {
        listed: profile?.listed ?? false,
        base: { id: baseId, name: profile?.base_name ?? null },
      },
      tariff,
      requests: c.rows
        .filter((r) => r.status === 'REQUESTED')
        .map((r) => ({
          id: r.id,
          store: r.store_name,
          branch: r.branch_name,
          requestedAt: new Date(r.requested_at).toISOString(),
        })),
      clients: c.rows
        .filter((r) => r.status === 'ACTIVE')
        .map((r) => ({
          id: r.id,
          store: r.store_name,
          branch: r.branch_name,
          monthDeliveries: r.month_deliveries,
          tariffAccepted: r.tariff_version >= version,
        })),
    };
  }

  async setProfile(staff: StaffSessionPrincipal, body: { listed?: unknown }) {
    this.requireRole(staff, true);
    if (typeof body?.listed !== 'boolean')
      throw new BadRequestException('listed is required');
    await this.assertDeliveryProduct(this.databaseService, staff.tenantId);
    // The base is the branch of whoever turns it on; its zones are the tariff.
    await this.databaseService.query(
      `insert into public.delivery_fleet_profiles (tenant_id, base_branch_id, listed)
       values ($1::uuid, $2::uuid, $3)
       on conflict (tenant_id) do update set listed = excluded.listed, updated_at = now()`,
      [staff.tenantId, staff.branchId, body.listed],
    );
    return this.fleetAdmin(staff);
  }

  async respond(
    staff: StaffSessionPrincipal,
    contractIdInput: unknown,
    accept: boolean,
  ) {
    this.requireRole(staff, true);
    const contractId = requireUuid(contractIdInput, 'contractId');
    return this.databaseService.withTransaction(async (client) => {
      const r = await client.query<{
        store_tenant_id: string;
        store_name: string;
        branch_name: string;
        lat: string | null;
        lng: string | null;
        tenant_code: string;
      }>(
        `select c.store_tenant_id::text, t.name as store_name, b.name as branch_name, t.code as tenant_code,
                b.delivery_origin_latitude::text as lat, b.delivery_origin_longitude::text as lng
           from public.delivery_fleet_contracts c
           join public.tenants t on t.id = c.store_tenant_id
           join public.branches b on b.id = c.store_branch_id
          where c.id = $1::uuid and c.fleet_tenant_id = $2::uuid and c.status = 'REQUESTED'
          for update of c`,
        [contractId, staff.tenantId],
      );
      const c = r.rows[0];
      if (!c) throw new NotFoundException('La solicitud ya no está pendiente.');
      if (!accept) {
        await client.query(
          `update public.delivery_fleet_contracts set status = 'REJECTED', responded_at = now(), updated_at = now()
            where id = $1::uuid`,
          [contractId],
        );
        return { ok: true };
      }
      // The store becomes a courier client of the fleet: its deliveries show in the fleet's requests and statements.
      const code = `TIENDA-${c.tenant_code.slice(0, 12).toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`;
      const cc = await client.query<{ id: string }>(
        `insert into public.courier_clients (tenant_id, code, name, pickup_latitude, pickup_longitude, billing_mode, status)
         values ($1::uuid, $2, $3, $4::numeric, $5::numeric, 'PERIODIC', 'ACTIVE')
         returning id::text`,
        [
          staff.tenantId,
          code,
          `${c.store_name}, ${c.branch_name}`.slice(0, 120),
          c.lat,
          c.lng,
        ],
      );
      await client.query(
        `update public.delivery_fleet_contracts
            set status = 'ACTIVE', responded_at = now(), courier_client_id = $2::uuid, updated_at = now()
          where id = $1::uuid`,
        [contractId, cc.rows[0].id],
      );
      return { ok: true };
    });
  }
}
