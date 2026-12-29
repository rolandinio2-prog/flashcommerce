import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';

import {
  MAX_IMAGE_BYTES,
  sniffImage,
} from '../core/branch-operations/catalog-setup.service';
import { DatabaseService } from '../core/database/database.service';
import {
  CORRECTION_FIELDS,
  ISSUED_IN,
  type CorrectionField,
} from '../payments/settlements/payout-verification.service';
import { driverEarnings } from '../payments/settlements/driver-settlement';
import {
  ACCOUNT_CHANGED,
  type Query,
  reviewedVersion,
} from '../payments/settlements/settlement-ledger';
import {
  BANKS,
  lastDigits,
  parseBankAccount,
  todayLaPaz,
} from '../payments/settlements/settlement-rules';
import type { PlatformPrincipal } from '../platform/platform-auth.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (v: unknown) =>
  typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';

type Row = Record<string, string | null>;

export interface DriverRef {
  tenantId: string;
  driverId: string;
}

const view = (r: Row) => ({
  status: r.status as 'PENDING' | 'CONFIRMED' | 'CORRECTION',
  bank: String(r.bank),
  accountType: r.account_type as 'SAVINGS' | 'CHECKING',
  accountNumber: String(r.account_number),
  lastDigits: lastDigits(String(r.account_number)),
  holderName: String(r.holder_name),
  holderDocument: String(r.holder_document),
  documentIssuedIn: String(r.document_issued_in),
  frontDocumentId: String(r.front_document_id),
  backDocumentId: String(r.back_document_id),
  submittedAt: String(r.submitted_at),
  correction: r.correction_field
    ? { field: r.correction_field, reason: r.correction_reason }
    : null,
});

/** The fleet rows of the same person: one bank account for all of them (E1, 2026-12-23). */
const SAME_PERSON = `(select o.id from public.delivery_drivers o where o.person_id = (select person_id from public.delivery_drivers where id = $1::uuid))`;
const PERSON = `(select person_id from public.delivery_drivers where id = $1::uuid)`;

const SELECT = `select a.status, a.bank, a.account_type, a.account_number, a.holder_name, a.holder_document,
  a.document_issued_in, a.front_document_id::text, a.back_document_id::text, a.submitted_at::text,
  a.correction_field, a.correction_reason`;

/**
 * LQ4a «Cuenta para depósitos» of the driver app: the driver sends where FastPay deposits what they
 * earn; a platform operator confirms it once or asks for one correction.
 */
@Injectable()
export class DriverPayoutAccountService {
  constructor(private readonly db: DatabaseService) {}

  private q(c?: unknown) {
    return (c ?? this.db) as Query;
  }

  /* --------------------------------------------------------------- driver */

  async get(d: DriverRef) {
    const r = await this.q().query<Row>(
      `${SELECT} from public.driver_bank_accounts a where a.person_id=${PERSON}`,
      [d.driverId],
    );
    return {
      account: r.rows[0] ? view(r.rows[0]) : null,
      banks: BANKS,
      issuedIn: ISSUED_IN,
    };
  }

  async uploadDocument(
    d: DriverRef,
    bytes: unknown,
    declaredType: string | undefined,
  ) {
    if (!Buffer.isBuffer(bytes) || !bytes.length)
      throw new BadRequestException('Envía la foto como archivo.');
    if (bytes.length > MAX_IMAGE_BYTES)
      throw new PayloadTooLargeException('La foto supera 500 KB.');
    const type = sniffImage(bytes);
    if (!type || (declaredType && declaredType.split(';')[0].trim() !== type))
      throw new BadRequestException('Solo se aceptan fotos JPG, PNG o WEBP.');
    const r = await this.q().query<{ id: string }>(
      `insert into public.driver_payout_documents (tenant_id, driver_id, content_type, byte_size, sha256, bytes)
       values ($1::uuid,$2::uuid,$3,$4,$5,$6) returning id::text`,
      [
        d.tenantId,
        d.driverId,
        type,
        bytes.length,
        createHash('sha256').update(bytes).digest('hex'),
        bytes,
      ],
    );
    return { id: r.rows[0].id };
  }

  earnings(d: DriverRef) {
    return driverEarnings(this.q(), d.driverId, todayLaPaz());
  }

  readOwnDocument(d: DriverRef, id: string) {
    return this.readDocument(id, d.driverId);
  }

  async submit(d: DriverRef, body: unknown) {
    const b = (body ?? {}) as Record<string, unknown>;
    const a = parseBankAccount(b);
    const issued = text(b.documentIssuedIn);
    if (!(ISSUED_IN as readonly string[]).includes(issued))
      throw new BadRequestException('Elige dónde se expidió tu CI.');
    const front = text(b.frontDocumentId);
    if (!UUID.test(front))
      throw new BadRequestException('Toma la foto del frente de tu carnet.');
    const back = text(b.backDocumentId);
    if (!UUID.test(back))
      throw new BadRequestException('Toma la foto del reverso de tu carnet.');
    await this.db.withTransaction(async (client) => {
      const c = this.q(client);
      const cur = await c.query<Row>(
        `select driver_id::text, status from public.driver_bank_accounts where person_id=${PERSON} for update`,
        [d.driverId],
      );
      const status = cur.rows[0]?.status;
      if (status === 'PENDING')
        throw new ConflictException(
          'Ya enviaste tu cuenta. FastPay la está revisando.',
        );
      const docs = await c.query<{ n: number }>(
        `select count(*)::int as n from public.driver_payout_documents where driver_id in ${SAME_PERSON} and id = any($2::uuid[])`,
        [d.driverId, [front, back]],
      );
      if (Number(docs.rows[0].n) !== 2)
        throw new BadRequestException('Vuelve a tomar las fotos del carnet.');
      // The person's account stays on the fleet row where it was first sent; a leftover row of this fleet
      // from before E1 (a second account of the same person) gives way to it.
      const owner = cur.rows[0]?.driver_id ?? d.driverId;
      if (owner !== d.driverId)
        await c.query(
          'delete from public.driver_bank_accounts where driver_id=$1::uuid and person_id is null',
          [d.driverId],
        );
      await c.query(
        `insert into public.driver_bank_accounts
           (driver_id, tenant_id, bank, account_type, account_number, holder_name, holder_document,
            document_issued_in, front_document_id, back_document_id, person_id)
         values ($1::uuid,(select tenant_id from public.delivery_drivers where id=$1::uuid),$2,$3,$4,$5,$6,$7,$8::uuid,$9::uuid,
                 (select person_id from public.delivery_drivers where id=$10::uuid))
         on conflict (driver_id) do update set bank=excluded.bank, account_type=excluded.account_type,
           account_number=excluded.account_number, holder_name=excluded.holder_name,
           holder_document=excluded.holder_document, document_issued_in=excluded.document_issued_in,
           front_document_id=excluded.front_document_id, back_document_id=excluded.back_document_id,
           person_id=excluded.person_id, status='PENDING', correction_field=null, correction_reason=null,
           reviewed_by_platform_user_id=null, reviewed_at=null, submitted_at=now(), updated_at=now()`,
        [
          owner,
          a.bank,
          a.accountType,
          a.accountNumber,
          a.holderName,
          a.holderDocument,
          issued,
          front,
          back,
          d.driverId,
        ],
      );
    });
    return this.get(d);
  }

  /* ------------------------------------------------------------- platform */

  /** Driver accounts waiting for review, oldest first (shown in «Depósitos»). */
  async queue() {
    const r = await this.q().query<Row>(
      `${SELECT}, a.driver_id::text, dr.display_name, t.name as tenant_name
         from public.driver_bank_accounts a
         join public.delivery_drivers dr on dr.id=a.driver_id
         join public.tenants t on t.id=a.tenant_id
        where a.status='PENDING' order by a.submitted_at limit 200`,
    );
    return r.rows.map((x) => ({
      driverId: String(x.driver_id),
      driverName: String(x.display_name),
      tenantName: String(x.tenant_name),
      ...view(x),
    }));
  }

  async readDocument(id: string, driverId: string) {
    if (!UUID.test(id) || !UUID.test(driverId))
      throw new NotFoundException('Foto no encontrada.');
    const r = await this.q().query<{ content_type: string; bytes: Buffer }>(
      `select content_type, bytes from public.driver_payout_documents
        where id=$2::uuid and driver_id in ${SAME_PERSON}`,
      [driverId, id],
    );
    if (!r.rows[0]) throw new NotFoundException('Foto no encontrada.');
    return r.rows[0];
  }

  async review(
    actor: PlatformPrincipal,
    driverId: string,
    input: {
      decision?: unknown;
      field?: unknown;
      reason?: unknown;
      submittedAt?: unknown;
    },
  ) {
    if (!UUID.test(driverId)) throw new BadRequestException('id no es válido.');
    const confirm = input?.decision === 'CONFIRM';
    if (!confirm && input?.decision !== 'CORRECTION')
      throw new BadRequestException('Elige confirmar o pedir corrección.');
    const field = input?.field as CorrectionField;
    const reason = text(input?.reason).slice(0, 300);
    if (!confirm && !CORRECTION_FIELDS.includes(field))
      throw new BadRequestException('Elige qué dato debe corregir.');
    if (!confirm && reason.length < 5)
      throw new BadRequestException('Escribe el motivo para el repartidor.');
    const version = reviewedVersion(input?.submittedAt);
    await this.db.withTransaction(async (client) => {
      const c = this.q(client);
      const r = await c.query<Row>(
        `update public.driver_bank_accounts set status=$2, correction_field=$3, correction_reason=$4,
           reviewed_by_platform_user_id=$5::uuid, reviewed_at=now(), updated_at=now()
          where driver_id=$1::uuid and status='PENDING' and submitted_at=$6::timestamptz returning tenant_id::text`,
        [
          driverId,
          confirm ? 'CONFIRMED' : 'CORRECTION',
          confirm ? null : field,
          confirm ? null : reason,
          actor.userId,
          version,
        ],
      );
      if (!r.rowCount) throw new ConflictException(ACCOUNT_CHANGED);
      await c.query(
        'insert into public.platform_audit_events (actor_user_id, action, tenant_id, details) values ($1::uuid,$2,$3::uuid,$4::jsonb)',
        [
          actor.userId,
          confirm ? 'DRIVER_ACCOUNT_CONFIRMED' : 'DRIVER_ACCOUNT_CORRECTION',
          r.rows[0].tenant_id,
          JSON.stringify(confirm ? { driverId } : { driverId, field, reason }),
        ],
      );
    });
    return { ok: true };
  }
}
