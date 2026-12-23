import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';

import { DatabaseService } from '../core/database/database.service';

/** Without a location for this long, and with no delivery in progress, the shift closes by itself. */
export const SHIFT_SIGNAL_TIMEOUT_MINUTES = 15;
/** «Cerramos tu turno…» stays on the driver's screen for this long after a closing for lack of signal. */
const CLOSED_NOTICE_HOURS = 12;

export type ShiftEndReason =
  | 'MANUAL'
  | 'NO_SIGNAL'
  | 'SWITCHED_FLEET'
  | 'LEFT_FLEET'
  | 'SIGNED_OUT'
  | 'DRIVER_INACTIVE';

export type DriverShiftState = {
  status: 'OFF' | 'ACTIVE' | 'PAUSED';
  startedAt: string | null;
  pausedAt: string | null;
  /** Set when the last shift with this fleet was closed for lack of signal and none started since. */
  closedForNoSignalAt: string | null;
};

type ShiftRow = {
  id: string;
  status: 'ACTIVE' | 'PAUSED';
  started_at: string;
  paused_at: string | null;
};

const BUSY_SQL = `exists (select 1 from public.delivery_assignments a
                           join public.delivery_drivers d on d.id = a.driver_id
                          where d.person_id = $1::uuid and a.status in ('ASSIGNED', 'ACCEPTED'))`;

/** Ends the person's open shift. Used on sign-out, fleet switch and leaving a fleet. */
export async function endOpenShift(
  client: Pick<PoolClient, 'query'>,
  personId: string,
  reason: ShiftEndReason,
  onlyDriverId?: string,
) {
  await client.query(
    `update public.delivery_driver_shifts
        set status = 'ENDED', ended_at = now(), end_reason = $2::text, paused_at = null,
            last_latitude = null, last_longitude = null, last_accuracy_meters = null
      where person_id = $1::uuid and status <> 'ENDED'
        and ($3::uuid is null or driver_id = $3::uuid)`,
    [personId, reason, onlyDriverId ?? null],
  );
}

/**
 * FastPay Envíos E2 (design/envios/PLAN.md «E2, turnos»; Pencil MB894, nO0Nc, B3M3fi, S0PiTO, j2fzi, MHrOO):
 * the driver starts, pauses, resumes and ends a shift with the fleet they work with now. Only a driver in an
 * ACTIVE shift receives deliveries from auto-dispatch. In shift without a delivery only the last position is kept.
 */
@Injectable()
export class DriverShiftService {
  constructor(private readonly database: DatabaseService) {}

  async state(tenantId: string, driverId: string): Promise<DriverShiftState> {
    const open = await this.database.query<ShiftRow>(
      `select id::text, status, started_at::text, paused_at::text from public.delivery_driver_shifts
        where tenant_id = $1::uuid and driver_id = $2::uuid and status <> 'ENDED'`,
      [tenantId, driverId],
    );
    const row = open.rows[0];
    if (row)
      return {
        status: row.status,
        startedAt: iso(row.started_at),
        pausedAt: row.paused_at ? iso(row.paused_at) : null,
        closedForNoSignalAt: null,
      };
    const last = await this.database.query<{ ended_at: string }>(
      `select ended_at::text from public.delivery_driver_shifts
        where tenant_id = $1::uuid and driver_id = $2::uuid and status = 'ENDED'
          and end_reason = 'NO_SIGNAL' and ended_at > now() - make_interval(hours => $3::int)
          and not exists (select 1 from public.delivery_driver_shifts later
                           where later.driver_id = $2::uuid and later.started_at > delivery_driver_shifts.ended_at)
        order by ended_at desc limit 1`,
      [tenantId, driverId, CLOSED_NOTICE_HOURS],
    );
    return {
      status: 'OFF',
      startedAt: null,
      pausedAt: null,
      closedForNoSignalAt: last.rows[0] ? iso(last.rows[0].ended_at) : null,
    };
  }

  /** «Empezar turno». An open shift with another fleet ends, unless a delivery is in progress there. */
  async start(tenantId: string, driverId: string, location: unknown) {
    const point = parseLocation(location);
    return this.database.withTransaction(async (client) => {
      const personId = await this.lockPerson(client, tenantId, driverId);
      const open = await this.open(client, personId);
      if (open && open.driver_id === driverId)
        return this.stateIn(client, tenantId, driverId);
      if (open) {
        const busy = await client.query<{ busy: boolean }>(
          `select ${BUSY_SQL} as busy`,
          [personId],
        );
        if (busy.rows[0]?.busy)
          throw new ConflictException(
            'Entrega el pedido en curso con tu otra flota antes de empezar turno aquí.',
          );
        await endOpenShift(client, personId, 'SWITCHED_FLEET');
      }
      await client.query(
        `insert into public.delivery_driver_shifts
           (person_id, tenant_id, driver_id, status, last_latitude, last_longitude, last_accuracy_meters, last_location_at)
         values ($1::uuid, $2::uuid, $3::uuid, 'ACTIVE', $4::float8, $5::float8, $6::numeric, now())`,
        [
          personId,
          tenantId,
          driverId,
          point.latitude,
          point.longitude,
          point.accuracyMeters,
        ],
      );
      return this.stateIn(client, tenantId, driverId);
    });
  }

  /** «Pausar»: no new deliveries; the fleet still sees where the driver is. */
  pause(tenantId: string, driverId: string) {
    return this.change(
      tenantId,
      driverId,
      'ACTIVE',
      async (client, shiftId) => {
        await client.query(
          `update public.delivery_driver_shifts set status = 'PAUSED', paused_at = now() where id = $1::uuid`,
          [shiftId],
        );
      },
    );
  }

  /** «Seguir recibiendo envíos». */
  resume(tenantId: string, driverId: string) {
    return this.change(
      tenantId,
      driverId,
      'PAUSED',
      async (client, shiftId) => {
        await client.query(
          `update public.delivery_driver_shifts set status = 'ACTIVE', paused_at = null, last_seen_at = now()
          where id = $1::uuid`,
          [shiftId],
        );
      },
    );
  }

  /** «Terminar turno». */
  end(tenantId: string, driverId: string) {
    return this.change(
      tenantId,
      driverId,
      null,
      async (client, _shiftId, personId) => {
        await endOpenShift(client, personId, 'MANUAL', driverId);
      },
    );
  }

  /** The app's position while in shift without a delivery: only the last one is kept. */
  async ping(tenantId: string, driverId: string, location: unknown) {
    const point = parseLocation(location);
    const r = await this.database.query<{ id: string }>(
      `update public.delivery_driver_shifts
          set last_seen_at = now(), last_latitude = $3::float8, last_longitude = $4::float8,
              last_accuracy_meters = $5::numeric, last_location_at = now()
        where tenant_id = $1::uuid and driver_id = $2::uuid and status <> 'ENDED'
        returning id::text`,
      [
        tenantId,
        driverId,
        point.latitude,
        point.longitude,
        point.accuracyMeters,
      ],
    );
    return {
      recorded: r.rows.length > 0,
      shift: await this.state(tenantId, driverId),
    };
  }

  private async change(
    tenantId: string,
    driverId: string,
    from: 'ACTIVE' | 'PAUSED' | null,
    apply: (
      client: PoolClient,
      shiftId: string,
      personId: string,
    ) => Promise<void>,
  ) {
    return this.database.withTransaction(async (client) => {
      const personId = await this.lockPerson(client, tenantId, driverId);
      const open = await this.open(client, personId);
      if (!open || open.driver_id !== driverId)
        throw new ConflictException('No estás en turno con esta flota.');
      if (from && open.status !== from)
        return this.stateIn(client, tenantId, driverId);
      const busy = await client.query<{ busy: boolean }>(
        `select ${BUSY_SQL} as busy`,
        [personId],
      );
      if (busy.rows[0]?.busy)
        throw new ConflictException(
          'Termina el envío en curso para pausar o terminar el turno.',
        );
      await apply(client, open.id, personId);
      return this.stateIn(client, tenantId, driverId);
    });
  }

  private async lockPerson(
    client: PoolClient,
    tenantId: string,
    driverId: string,
  ) {
    const r = await client.query<{ person_id: string }>(
      `select p.id::text as person_id
         from public.delivery_drivers d
         join public.delivery_driver_people p on p.id = d.person_id
        where d.id = $2::uuid and d.tenant_id = $1::uuid and d.status = 'ACTIVE'
        for update of p`,
      [tenantId, driverId],
    );
    if (!r.rows[0])
      throw new NotFoundException('Ya no trabajas con esta flota.');
    return r.rows[0].person_id;
  }

  private async open(client: PoolClient, personId: string) {
    const r = await client.query<ShiftRow & { driver_id: string }>(
      `select id::text, status, started_at::text, paused_at::text, driver_id::text
         from public.delivery_driver_shifts where person_id = $1::uuid and status <> 'ENDED'`,
      [personId],
    );
    return r.rows[0];
  }

  private async stateIn(
    client: PoolClient,
    tenantId: string,
    driverId: string,
  ) {
    const r = await client.query<ShiftRow>(
      `select id::text, status, started_at::text, paused_at::text from public.delivery_driver_shifts
        where tenant_id = $1::uuid and driver_id = $2::uuid and status <> 'ENDED'`,
      [tenantId, driverId],
    );
    const row = r.rows[0];
    return {
      status: row?.status ?? 'OFF',
      startedAt: row ? iso(row.started_at) : null,
      pausedAt: row?.paused_at ? iso(row.paused_at) : null,
      closedForNoSignalAt: null,
    } satisfies DriverShiftState;
  }
}

function iso(value: string) {
  return new Date(value).toISOString();
}

export function parseLocation(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new BadRequestException(
      'Falta tu ubicación. Activa el GPS para empezar el turno.',
    );
  const body = input as Record<string, unknown>;
  const latitude = Number(body.latitude);
  const longitude = Number(body.longitude);
  if (
    typeof body.latitude !== 'number' ||
    typeof body.longitude !== 'number' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  )
    throw new BadRequestException('La ubicación no es válida.');
  const accuracy = body.accuracyMeters;
  const accuracyMeters =
    typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0
      ? accuracy
      : null;
  return { latitude, longitude, accuracyMeters };
}
