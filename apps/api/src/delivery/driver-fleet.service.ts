import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';

import { DatabaseService } from '../core/database/database.service';
import { PhoneCodeSender } from '../customer-account/phone-code-sender';
import {
  accountError,
  PhoneCodeService,
} from '../customer-account/phone-code.service';
import type { Query } from '../payments/settlements/settlement-ledger';
import type { DriverPerson } from './driver-person.guard';
import { endOpenShift } from './driver-shift.service';

/** The person's session: they choose or change their fleet with it. */
const PERSON_SESSION_DAYS = 30;
/** Same as the code and password sign-in. */
const FLEET_SESSION_MS = 12 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const sha256 = (token: string) =>
  createHash('sha256').update(token, 'utf8').digest('hex');

type Kind = 'STORE' | 'COURIER';

/**
 * FastPay Envíos E1 (design/envios/PLAN.md; Pencil ZYBvx, YozmY, K1vzY, QOZzk, ySaCl, nJd7k): the driver is
 * one person with their phone, works for the fleets whose invitation they accepted, one fleet and one
 * delivery at a time.
 */
@Injectable()
export class DriverFleetService {
  constructor(
    private readonly database: DatabaseService,
    private readonly codes: PhoneCodeService,
    private readonly sender: PhoneCodeSender,
  ) {}

  /** The driver app shows the phone sign-in only when a code can be sent; otherwise the code and password one. */
  status() {
    return { phoneSignIn: this.sender.channels().includes('SMS') };
  }

  async sendCode(phoneInput: unknown, ipKey: string) {
    const phone = this.codes.phone(phoneInput);
    if (!this.status().phoneSignIn) throw this.off();
    try {
      // The same answer whether or not the phone belongs to a driver (fc-auth-seguridad §4).
      return await this.codes.send(phone, 'DRIVER_LOGIN', ipKey, 'SMS');
    } catch (error) {
      if (this.errorCode(error) === 'CHANNEL_OFF') throw this.off();
      throw error;
    }
  }

  async verify(phoneInput: unknown, code: unknown) {
    const phone = this.codes.phone(phoneInput);
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(
      Date.now() + PERSON_SESSION_DAYS * 24 * 60 * 60 * 1000,
    );
    await this.codes.verify(phone, 'DRIVER_LOGIN', code, async (client) => {
      const invited = await client.query<{ name: string }>(
        `select first_name || ' ' || last_name as name from public.delivery_driver_invitations
          where phone_normalized = $1::text and status = 'PENDING' order by sent_at desc limit 1`,
        [phone],
      );
      await client.query(
        `insert into public.delivery_driver_people (phone_normalized, display_name)
         values ($1::text, $2::text) on conflict do nothing`,
        [phone, invited.rows[0]?.name ?? 'Repartidor'],
      );
      const person = await client.query<{ id: string }>(
        `update public.delivery_driver_people set last_login_at = now(), updated_at = now()
          where phone_normalized = $1::text returning id::text`,
        [phone],
      );
      await client.query(
        `insert into public.delivery_driver_person_sessions (person_id, token_hash, expires_at)
         values ($1::uuid, $2::text, $3::timestamptz)`,
        [person.rows[0].id, sha256(token), expiresAt.toISOString()],
      );
    });
    return { accessToken: token, expiresAt: expiresAt.toISOString() };
  }

  /** «Elegir flota» and «Mis flotas»: fleets, invitations, the fleet in use and the delivery in progress. */
  async overview(person: DriverPerson, client?: PoolClient) {
    const db = (client ?? this.database) as Query;
    const me = await db.query<{
      phone: string | null;
      display_name: string;
      active_driver_id: string | null;
    }>(
      `select phone_normalized as phone, display_name, active_driver_id::text
         from public.delivery_driver_people where id = $1::uuid`,
      [person.personId],
    );
    const row = me.rows[0];
    if (!row) throw new NotFoundException('Repartidor no encontrado.');
    const fleets = await db.query<{
      driver_id: string;
      tenant_name: string;
      kind: Kind;
      branch_name: string | null;
      drivers: number;
      pay_mode: string;
      pay_value: string;
    }>(
      `select d.id::text as driver_id, t.name as tenant_name,
              case when exists (select 1 from public.tenant_products tp where tp.tenant_id = t.id
                                  and tp.product = 'COMMERCE' and tp.status = 'ACTIVE')
                   then 'STORE' else 'COURIER' end as kind,
              (select b.name from public.delivery_driver_branches db join public.branches b on b.id = db.branch_id
                where db.driver_id = d.id and db.status = 'ENABLED' order by b.name limit 1) as branch_name,
              (select count(*)::int from public.delivery_drivers o where o.tenant_id = t.id and o.status = 'ACTIVE') as drivers,
              d.pay_mode, d.pay_value::text
         from public.delivery_drivers d
         join public.tenants t on t.id = d.tenant_id
        where d.person_id = $1::uuid and d.status = 'ACTIVE' and t.status = 'ACTIVE'
          and exists (select 1 from public.delivery_driver_branches db where db.driver_id = d.id and db.status = 'ENABLED')
        order by t.name`,
      [person.personId],
    );
    const invitations = row.phone
      ? await db.query<{
          id: string;
          tenant_name: string;
          kind: Kind;
          branch_name: string;
          pay_mode: string;
          pay_value: string;
        }>(
          `select i.id::text, t.name as tenant_name,
                  case when exists (select 1 from public.tenant_products tp where tp.tenant_id = t.id
                                      and tp.product = 'COMMERCE' and tp.status = 'ACTIVE')
                       then 'STORE' else 'COURIER' end as kind,
                  b.name as branch_name, i.pay_mode, i.pay_value::text
             from public.delivery_driver_invitations i
             join public.tenants t on t.id = i.tenant_id and t.status = 'ACTIVE'
             join public.branches b on b.id = i.branch_id
            where i.phone_normalized = $1::text and i.status = 'PENDING'
            order by i.sent_at desc`,
          [row.phone],
        )
      : { rows: [] };
    const busy = await db.query<{ order_number: string; tenant_name: string }>(
      `select o.order_number::text, t.name as tenant_name
         from public.delivery_assignments a
         join public.delivery_drivers d on d.id = a.driver_id
         join public.deliveries dl on dl.id = a.delivery_id
         join public.orders o on o.id = dl.order_id
         join public.tenants t on t.id = a.tenant_id
        where d.person_id = $1::uuid and a.status in ('ASSIGNED', 'ACCEPTED')
        order by a.assigned_at limit 1`,
      [person.personId],
    );
    const active = fleets.rows.some((f) => f.driver_id === row.active_driver_id)
      ? row.active_driver_id
      : null;
    return {
      person: { phone: row.phone, displayName: row.display_name },
      activeDriverId: active,
      deliveryInProgress: busy.rows[0]
        ? {
            orderNumber: busy.rows[0].order_number,
            fleetName: busy.rows[0].tenant_name,
          }
        : null,
      fleets: fleets.rows.map((f) => ({
        driverId: f.driver_id,
        name: f.tenant_name,
        kind: f.kind,
        branchName: f.kind === 'STORE' ? f.branch_name : null,
        drivers: Number(f.drivers),
        payMode: f.pay_mode,
        payValue: Number(f.pay_value),
      })),
      invitations: invitations.rows.map((i) => ({
        id: i.id,
        fleetName: i.tenant_name,
        kind: i.kind,
        branchName: i.kind === 'STORE' ? i.branch_name : null,
        payMode: i.pay_mode,
        payValue: Number(i.pay_value),
      })),
    };
  }

  /** Accepting joins the fleet: its row (new, or the old one back) with the branch and pay of the invitation. */
  async accept(person: DriverPerson, invitationId: string) {
    this.uuid(invitationId);
    return this.database.withTransaction(async (client) => {
      const inv = await client.query<{
        tenant_id: string;
        branch_id: string;
        first_name: string;
        last_name: string;
        pay_mode: string;
        pay_value: string;
        phone: string;
      }>(
        `select i.tenant_id::text, i.branch_id::text, i.first_name, i.last_name, i.pay_mode,
                i.pay_value::text, i.phone_normalized as phone
           from public.delivery_driver_invitations i
           join public.delivery_driver_people p on p.phone_normalized = i.phone_normalized
          where i.id = $1::uuid and p.id = $2::uuid and i.status = 'PENDING'
          for update of i`,
        [invitationId, person.personId],
      );
      const i = inv.rows[0];
      if (!i) throw this.gone();
      const name = `${i.first_name} ${i.last_name}`.trim();
      const existing = await client.query<{ id: string }>(
        'select id::text from public.delivery_drivers where tenant_id = $1::uuid and person_id = $2::uuid for update',
        [i.tenant_id, person.personId],
      );
      let driverId = existing.rows[0]?.id;
      if (driverId) {
        await client.query(
          `update public.delivery_drivers
              set status = 'ACTIVE', display_name = $2::text, first_name = $3::text, last_name = $4::text,
                  phone = $5::text, pay_mode = $6::text, pay_value = $7::numeric, updated_at = now()
            where id = $1::uuid`,
          [
            driverId,
            name,
            i.first_name,
            i.last_name,
            i.phone,
            i.pay_mode,
            i.pay_value,
          ],
        );
      } else {
        // The fleet's own short code for its lists; the driver never types it.
        for (let attempt = 0; !driverId && attempt < 8; attempt += 1) {
          const created = await client.query<{ id: string }>(
            `insert into public.delivery_drivers (tenant_id, code, display_name, phone, first_name, last_name,
                person_id, pay_mode, pay_value, password_change_required)
             values ($1::uuid, $2::text, $3::text, $4::text, $5::text, $6::text, $7::uuid, $8::text, $9::numeric, false)
             on conflict (tenant_id, code) do nothing
             returning id::text`,
            [
              i.tenant_id,
              `DRV-${randomBytes(3).toString('hex').toUpperCase()}`,
              name,
              i.phone,
              i.first_name,
              i.last_name,
              person.personId,
              i.pay_mode,
              i.pay_value,
            ],
          );
          driverId = created.rows[0]?.id;
        }
        if (!driverId)
          throw new ConflictException(
            'No pudimos completar la invitación. Inténtalo otra vez.',
          );
      }
      await client.query(
        `insert into public.delivery_driver_branches (tenant_id, branch_id, driver_id, status)
         values ($1::uuid, $2::uuid, $3::uuid, 'ENABLED')
         on conflict (tenant_id, branch_id, driver_id) do update set status = 'ENABLED', updated_at = now()`,
        [i.tenant_id, i.branch_id, driverId],
      );
      await client.query(
        `update public.delivery_driver_invitations
            set status = 'ACCEPTED', responded_at = now(), driver_id = $2::uuid
          where id = $1::uuid`,
        [invitationId, driverId],
      );
      return this.overview(person, client);
    });
  }

  async reject(person: DriverPerson, invitationId: string) {
    this.uuid(invitationId);
    const r = await this.database.query(
      `update public.delivery_driver_invitations i set status = 'REJECTED', responded_at = now()
         from public.delivery_driver_people p
        where i.id = $1::uuid and p.id = $2::uuid and p.phone_normalized = i.phone_normalized
          and i.status = 'PENDING'`,
      [invitationId, person.personId],
    );
    if (!r.rowCount) throw this.gone();
    return this.overview(person);
  }

  /**
   * «Trabajar con …»: opens the fleet session the delivery routes use. Not while a delivery of another
   * fleet is in progress; the sessions of the other fleets close.
   */
  async start(person: DriverPerson, driverId: string) {
    this.uuid(driverId);
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + FLEET_SESSION_MS);
    const driver = await this.database.withTransaction(async (client) => {
      await client.query(
        'select 1 from public.delivery_driver_people where id = $1::uuid for update',
        [person.personId],
      );
      const r = await client.query<{
        tenant_id: string;
        tenant_code: string;
        code: string;
        display_name: string;
        phone: string;
      }>(
        `select t.id::text as tenant_id, t.code as tenant_code, d.code, d.display_name, d.phone
           from public.delivery_drivers d
           join public.tenants t on t.id = d.tenant_id
          where d.id = $1::uuid and d.person_id = $2::uuid and d.status = 'ACTIVE' and t.status = 'ACTIVE'
            and exists (select 1 from public.delivery_driver_branches db where db.driver_id = d.id and db.status = 'ENABLED')`,
        [driverId, person.personId],
      );
      const row = r.rows[0];
      if (!row)
        throw new NotFoundException(
          'Ya no trabajas con esta flota. Elige otra.',
        );
      await this.assertNoDeliveryElsewhere(client, person.personId, driverId);
      // E2: a shift with another fleet ends when the driver changes fleet.
      await client.query(
        `update public.delivery_driver_shifts
            set status = 'ENDED', ended_at = now(), end_reason = 'SWITCHED_FLEET', paused_at = null,
                last_latitude = null, last_longitude = null, last_accuracy_meters = null
          where person_id = $1::uuid and driver_id <> $2::uuid and status <> 'ENDED'`,
        [person.personId, driverId],
      );
      await client.query(
        `update public.delivery_driver_credentials c set status = 'REVOKED', revoked_at = coalesce(revoked_at, now()),
                updated_at = now()
           from public.delivery_drivers d
          where d.id = c.driver_id and d.person_id = $1::uuid and c.status = 'ACTIVE'`,
        [person.personId],
      );
      await client.query(
        `insert into public.delivery_driver_credentials (tenant_id, driver_id, token_hash, expires_at)
         values ($1::uuid, $2::uuid, $3::text, $4::timestamptz)`,
        [row.tenant_id, driverId, sha256(token), expiresAt.toISOString()],
      );
      await client.query(
        `update public.delivery_driver_people set active_driver_id = $2::uuid, updated_at = now() where id = $1::uuid`,
        [person.personId, driverId],
      );
      await client.query(
        'update public.delivery_drivers set last_login_at = now(), updated_at = now() where id = $1::uuid',
        [driverId],
      );
      return row;
    });
    return {
      authenticated: true,
      accessToken: token,
      expiresAt: expiresAt.toISOString(),
      passwordChangeRequired: false,
      driver: {
        id: driverId,
        code: driver.code,
        displayName: driver.display_name,
        phone: driver.phone,
      },
      tenant: { id: driver.tenant_id, code: driver.tenant_code },
    };
  }

  /** «Salir de la flota»: not with one of its deliveries in progress. */
  async leave(person: DriverPerson, driverId: string) {
    this.uuid(driverId);
    return this.database.withTransaction(async (client) => {
      const r = await client.query<{ busy: boolean }>(
        `select exists (select 1 from public.delivery_assignments a
                         where a.driver_id = d.id and a.status in ('ASSIGNED', 'ACCEPTED')) as busy
           from public.delivery_drivers d
          where d.id = $1::uuid and d.person_id = $2::uuid and d.status = 'ACTIVE'
          for update of d`,
        [driverId, person.personId],
      );
      if (!r.rows[0])
        throw new NotFoundException('Ya no trabajas con esta flota.');
      if (r.rows[0].busy)
        throw new ConflictException(
          'Entrega el pedido en curso antes de salir de la flota.',
        );
      await endOpenShift(client, person.personId, 'LEFT_FLEET', driverId);
      await client.query(
        `update public.delivery_drivers set status = 'INACTIVE', updated_at = now() where id = $1::uuid`,
        [driverId],
      );
      await client.query(
        `update public.delivery_driver_branches set status = 'DISABLED', updated_at = now() where driver_id = $1::uuid`,
        [driverId],
      );
      await client.query(
        `update public.delivery_driver_credentials set status = 'REVOKED', revoked_at = coalesce(revoked_at, now()),
                updated_at = now()
          where driver_id = $1::uuid and status = 'ACTIVE'`,
        [driverId],
      );
      await client.query(
        `update public.delivery_driver_people set active_driver_id = null, updated_at = now()
          where id = $1::uuid and active_driver_id = $2::uuid`,
        [person.personId, driverId],
      );
      return this.overview(person, client);
    });
  }

  /** «Cerrar sesión»: the person's session and the fleet session close. */
  async logout(person: DriverPerson) {
    await this.database.withTransaction(async (client) => {
      await client.query(
        'update public.delivery_driver_person_sessions set revoked_at = now() where id = $1::uuid and revoked_at is null',
        [person.sessionId],
      );
      await endOpenShift(client, person.personId, 'SIGNED_OUT');
      await client.query(
        `update public.delivery_driver_credentials c set status = 'REVOKED', revoked_at = coalesce(revoked_at, now()),
                updated_at = now()
           from public.delivery_drivers d
          where d.id = c.driver_id and d.person_id = $1::uuid and c.status = 'ACTIVE'`,
        [person.personId],
      );
      await client.query(
        'update public.delivery_driver_people set active_driver_id = null, updated_at = now() where id = $1::uuid',
        [person.personId],
      );
    });
    return { loggedOut: true };
  }

  private async assertNoDeliveryElsewhere(
    client: PoolClient,
    personId: string,
    driverId: string,
  ) {
    const r = await client.query<{ order_number: string }>(
      `select o.order_number::text
         from public.delivery_assignments a
         join public.delivery_drivers d on d.id = a.driver_id
         join public.deliveries dl on dl.id = a.delivery_id
         join public.orders o on o.id = dl.order_id
        where d.person_id = $1::uuid and d.id <> $2::uuid and a.status in ('ASSIGNED', 'ACCEPTED')
        limit 1`,
      [personId, driverId],
    );
    if (r.rows[0])
      throw new ConflictException(
        `Entrega el pedido #${r.rows[0].order_number} para cambiar de flota. Trabajas con un envío a la vez.`,
      );
  }

  private uuid(value: string) {
    if (!UUID.test(value)) throw new NotFoundException('No encontrado.');
  }

  private gone() {
    return new NotFoundException(
      'Esta invitación ya no está disponible. Pide a la flota que te invite otra vez.',
    );
  }

  private off() {
    return accountError(
      HttpStatus.SERVICE_UNAVAILABLE,
      'CHANNEL_OFF',
      'El ingreso con celular todavía no está disponible. Ingresa con el código de tu flota y tu contraseña.',
    );
  }

  private errorCode(error: unknown) {
    if (!(error instanceof HttpException)) return null;
    const body = error.getResponse();
    return typeof body === 'object' && body && 'code' in body
      ? (body as { code?: unknown }).code
      : null;
  }
}
