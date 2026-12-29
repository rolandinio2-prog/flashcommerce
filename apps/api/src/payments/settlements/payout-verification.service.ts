import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';

import { DatabaseService } from '../../core/database/database.service';
import {
  MAX_IMAGE_BYTES,
  sniffImage,
} from '../../core/branch-operations/catalog-setup.service';
import type { StaffSessionPrincipal } from '../../core/staff/staff.types';
import type { PlatformPrincipal } from '../../platform/platform-auth.service';
import { Mailer } from '../../signup/mailer';
import {
  ACCOUNT_CHANGED,
  bankAccount,
  type Query,
  reviewedVersion,
} from './settlement-ledger';
import { BANKS, parseBankAccount } from './settlement-rules';

export const ISSUED_IN = [
  'La Paz',
  'Santa Cruz',
  'Cochabamba',
  'Oruro',
  'Potosí',
  'Chuquisaca',
  'Tarija',
  'Beni',
  'Pando',
] as const;
export const CORRECTION_FIELDS = [
  'DOCUMENT',
  'FRONT_PHOTO',
  'BACK_PHOTO',
  'BANK_ACCOUNT',
  'HOLDER',
] as const;
export type CorrectionField = (typeof CORRECTION_FIELDS)[number];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (v: unknown) =>
  typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
/** Compares holder names without case, accents or extra spaces. */
export const sameName = (a: string, b: string) => {
  const k = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  return k(a) === k(b);
};

export interface VerificationInput {
  holderKind: 'PERSON' | 'COMPANY';
  holderName: string;
  documentNumber: string;
  documentIssuedIn: string | null;
  legalRepName: string | null;
  frontDocumentId: string;
  backDocumentId: string;
}

/** Validates «Quién cobra»; messages are shown as they are. */
export function parseVerification(input: unknown): VerificationInput {
  const b = (input ?? {}) as Record<string, unknown>;
  const holderKind = b.holderKind === 'COMPANY' ? 'COMPANY' : 'PERSON';
  if (b.holderKind !== 'PERSON' && b.holderKind !== 'COMPANY')
    throw new BadRequestException('Elige si cobras como persona o empresa.');
  const holderName = text(b.holderName);
  if (holderName.length < 3 || holderName.length > 120)
    throw new BadRequestException(
      holderKind === 'PERSON'
        ? 'Escribe tu nombre completo como figura en tu CI.'
        : 'Escribe la razón social de la empresa.',
    );
  const documentNumber = text(b.documentNumber)
    .replace(/\s/g, '')
    .toUpperCase();
  if (!/^[0-9A-Z-]{4,20}$/.test(documentNumber))
    throw new BadRequestException(
      holderKind === 'PERSON'
        ? 'Escribe el número de tu CI.'
        : 'Escribe el NIT de la empresa.',
    );
  const issued = text(b.documentIssuedIn);
  if (
    holderKind === 'PERSON' &&
    !(ISSUED_IN as readonly string[]).includes(issued)
  )
    throw new BadRequestException('Elige dónde se expidió tu CI.');
  const legalRepName = text(b.legalRepName).slice(0, 120);
  const front = text(b.frontDocumentId);
  if (!UUID.test(front))
    throw new BadRequestException(
      holderKind === 'PERSON'
        ? 'Sube la foto del anverso de tu CI.'
        : 'Sube la foto del NIT de la empresa.',
    );
  const back = text(b.backDocumentId);
  if (!UUID.test(back))
    throw new BadRequestException(
      holderKind === 'PERSON'
        ? 'Sube la foto del reverso de tu CI.'
        : 'Sube la foto del CI del representante.',
    );
  return {
    holderKind,
    holderName,
    documentNumber,
    documentIssuedIn: holderKind === 'PERSON' ? issued : null,
    legalRepName:
      holderKind === 'COMPANY' && legalRepName ? legalRepName : null,
    frontDocumentId: front,
    backDocumentId: back,
  };
}

/**
 * A3 «Activa tus cobros»: the seller sends who collects and where, once; a platform operator approves
 * it (the store becomes VERIFIED: it charges with QR and appears in the marketplace) or asks for a fix.
 */
@Injectable()
export class PayoutVerificationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly mailer: Mailer,
  ) {}

  private q(c?: unknown) {
    return (c ?? this.db) as Query;
  }

  /* --------------------------------------------------------------- seller */

  async get(staff: StaffSessionPrincipal) {
    const c = this.q();
    const r = await c.query<Record<string, string | null>>(
      `select t.payments_status, t.name,
              v.holder_kind, v.holder_name, v.document_number, v.document_issued_in, v.legal_rep_name,
              v.front_document_id::text, v.back_document_id::text, v.correction_field, v.correction_reason,
              v.submitted_at::text,
              trim(coalesce(ss.first_name,'') || ' ' || coalesce(ss.last_name,'')) as owner_name
         from public.tenants t
         left join public.tenant_payout_verifications v on v.tenant_id = t.id
         left join public.seller_signups ss on ss.tenant_id = t.id and ss.status = 'CONFIRMED'
        where t.id = $1::uuid`,
      [staff.tenantId],
    );
    const row = r.rows[0];
    if (!row) throw new NotFoundException('Negocio no encontrado.');
    return {
      status: row.payments_status,
      ownerName: row.owner_name || null,
      verification: row.holder_kind
        ? {
            holderKind: row.holder_kind,
            holderName: row.holder_name,
            documentNumber: row.document_number,
            documentIssuedIn: row.document_issued_in,
            legalRepName: row.legal_rep_name,
            frontDocumentId: row.front_document_id,
            backDocumentId: row.back_document_id,
            submittedAt: row.submitted_at,
          }
        : null,
      correction: row.correction_field
        ? { field: row.correction_field, reason: row.correction_reason }
        : null,
      account: await bankAccount(c, staff.tenantId),
      banks: BANKS,
      issuedIn: ISSUED_IN,
    };
  }

  async uploadDocument(
    staff: StaffSessionPrincipal,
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
      `insert into public.tenant_payout_documents (tenant_id, content_type, byte_size, sha256, bytes, created_by_staff_user_id)
       values ($1::uuid,$2,$3,$4,$5,$6::uuid) returning id::text`,
      [
        staff.tenantId,
        type,
        bytes.length,
        createHash('sha256').update(bytes).digest('hex'),
        bytes,
        staff.userId,
      ],
    );
    return { id: r.rows[0].id };
  }

  /** One of the store's own ID photos (the seller sees what they sent). */
  async readOwnDocument(staff: StaffSessionPrincipal, id: string) {
    return this.readDocument(id, staff.tenantId);
  }

  async submit(staff: StaffSessionPrincipal, body: unknown) {
    const b = (body ?? {}) as Record<string, unknown>;
    const v = parseVerification(b);
    const a = parseBankAccount({
      ...(b.account ?? {}),
      holderName: v.holderName,
      holderDocument: v.documentNumber,
    });
    await this.db.withTransaction(async (client) => {
      const c = this.q(client);
      const t = await c.query<Record<string, unknown>>(
        'select payments_status from public.tenants where id=$1::uuid for update',
        [staff.tenantId],
      );
      const status = t.rows[0]?.payments_status as string | undefined;
      if (status === 'PENDING')
        throw new ConflictException(
          'Ya enviaste tus datos. Te avisamos por correo cuando los revisemos.',
        );
      if (status === 'VERIFIED')
        throw new ConflictException(
          'Tus cobros ya están activos. Para cambiar la cuenta usa Liquidaciones.',
        );
      const docs = await c.query<Record<string, unknown>>(
        'select count(*)::int as n from public.tenant_payout_documents where tenant_id=$1::uuid and id = any($2::uuid[])',
        [staff.tenantId, [v.frontDocumentId, v.backDocumentId].filter(Boolean)],
      );
      if (Number(docs.rows[0].n) !== 2)
        throw new BadRequestException('Vuelve a subir las fotos.');
      await c.query(
        `insert into public.tenant_payout_verifications
           (tenant_id, holder_kind, holder_name, document_number, document_issued_in, legal_rep_name,
            front_document_id, back_document_id, updated_by_staff_user_id)
         values ($1::uuid,$2,$3,$4,$5,$6,$7::uuid,$8::uuid,$9::uuid)
         on conflict (tenant_id) do update set holder_kind=excluded.holder_kind, holder_name=excluded.holder_name,
           document_number=excluded.document_number, document_issued_in=excluded.document_issued_in,
           legal_rep_name=excluded.legal_rep_name, front_document_id=excluded.front_document_id,
           back_document_id=excluded.back_document_id, submitted_at=now(), correction_field=null,
           correction_reason=null, reviewed_by_platform_user_id=null, reviewed_at=null,
           updated_by_staff_user_id=excluded.updated_by_staff_user_id, updated_at=now()`,
        [
          staff.tenantId,
          v.holderKind,
          v.holderName,
          v.documentNumber,
          v.documentIssuedIn,
          v.legalRepName,
          v.frontDocumentId,
          v.backDocumentId,
          staff.userId,
        ],
      );
      await c.query(
        `insert into public.tenant_bank_accounts
           (tenant_id, bank, account_type, account_number, holder_name, holder_document, status, updated_by_staff_user_id)
         values ($1::uuid,$2,$3,$4,$5,$6,'PENDING',$7::uuid)
         on conflict (tenant_id) do update set bank=excluded.bank, account_type=excluded.account_type,
           account_number=excluded.account_number, holder_name=excluded.holder_name,
           holder_document=excluded.holder_document, status='PENDING', reject_reason=null,
           reviewed_by_platform_user_id=null, reviewed_at=null,
           updated_by_staff_user_id=excluded.updated_by_staff_user_id, updated_at=now()`,
        [
          staff.tenantId,
          a.bank,
          a.accountType,
          a.accountNumber,
          a.holderName,
          a.holderDocument,
          staff.userId,
        ],
      );
      await c.query(
        "update public.tenants set payments_status='PENDING' where id=$1::uuid",
        [staff.tenantId],
      );
    });
    return this.get(staff);
  }

  /* ------------------------------------------------------------- platform */

  /** «Por verificar»: stores waiting for review, oldest first. */
  async queue() {
    const r = await this.q().query<Record<string, string>>(
      `select t.id::text as tenant_id, t.name, v.holder_kind, v.holder_name, v.submitted_at::text
         from public.tenants t
         join public.tenant_payout_verifications v on v.tenant_id = t.id
        where t.payments_status = 'PENDING'
        order by v.submitted_at
        limit 200`,
    );
    return {
      items: r.rows.map((x) => ({
        tenantId: x.tenant_id,
        name: x.name,
        holderKind: x.holder_kind,
        holderName: x.holder_name,
        submittedAt: x.submitted_at,
      })),
    };
  }

  async detail(tenantId: string) {
    if (!UUID.test(tenantId)) throw new BadRequestException('id no es válido.');
    const c = this.q();
    const r = await c.query<Record<string, string | boolean | null>>(
      `select t.id::text as tenant_id, t.name, t.store_subdomain, t.payments_status,
              v.holder_kind, v.holder_name, v.document_number, v.document_issued_in, v.legal_rep_name,
              v.front_document_id::text, v.back_document_id::text, v.submitted_at::text,
              pp.name as plan_name, ts.paid_until::text as paid_until,
              (ss.confirmed_at is not null) as email_confirmed, ss.email
         from public.tenants t
         join public.tenant_payout_verifications v on v.tenant_id = t.id
         left join public.seller_signups ss on ss.tenant_id = t.id and ss.status = 'CONFIRMED'
         left join public.platform_plans pp on pp.code = ss.plan_code
         left join public.tenant_subscriptions ts on ts.tenant_id = t.id
        where t.id = $1::uuid`,
      [tenantId],
    );
    const x = r.rows[0];
    if (!x) throw new NotFoundException('Solicitud no encontrada.');
    const account = await bankAccount(c, tenantId);
    return {
      tenantId: x.tenant_id,
      name: x.name,
      subdomain: x.store_subdomain,
      status: x.payments_status,
      planName: x.plan_name,
      paidUntil: x.paid_until,
      emailConfirmed: Boolean(x.email_confirmed),
      holderKind: x.holder_kind,
      holderName: x.holder_name,
      documentNumber: x.document_number,
      documentIssuedIn: x.document_issued_in,
      legalRepName: x.legal_rep_name,
      frontDocumentId: x.front_document_id,
      backDocumentId: x.back_document_id,
      submittedAt: x.submitted_at,
      account,
      holderMatches: account
        ? sameName(account.holderName, String(x.holder_name))
        : false,
    };
  }

  async readDocument(id: string, tenantId?: string) {
    if (!UUID.test(id)) throw new NotFoundException('Foto no encontrada.');
    const r = await this.q().query<{
      content_type: string;
      bytes: Buffer;
    }>(
      `select content_type, bytes from public.tenant_payout_documents
        where id=$1::uuid and ($2::uuid is null or tenant_id=$2::uuid)`,
      [id, tenantId ?? null],
    );
    if (!r.rows[0]) throw new NotFoundException('Foto no encontrada.');
    return r.rows[0];
  }

  async approve(
    actor: PlatformPrincipal,
    tenantId: string,
    input: { accountUpdatedAt?: unknown },
  ) {
    if (!UUID.test(tenantId)) throw new BadRequestException('id no es válido.');
    const version = reviewedVersion(input?.accountUpdatedAt);
    const email = await this.db.withTransaction(async (client) => {
      const c = this.q(client);
      const t = await c.query<Record<string, unknown>>(
        `update public.tenants set payments_status='VERIFIED'
          where id=$1::uuid and payments_status='PENDING' returning name`,
        [tenantId],
      );
      if (!t.rowCount)
        throw new ConflictException('La solicitud ya fue revisada o cambió.');
      await c.query(
        `update public.tenant_payout_verifications set reviewed_by_platform_user_id=$2::uuid, reviewed_at=now(),
           correction_field=null, correction_reason=null where tenant_id=$1::uuid`,
        [tenantId, actor.userId],
      );
      // The store may change the account from Liquidaciones while its data waits for review.
      const account = await c.query(
        `update public.tenant_bank_accounts set status='CONFIRMED', reject_reason=null,
           reviewed_by_platform_user_id=$2::uuid, reviewed_at=now()
          where tenant_id=$1::uuid and updated_at=$3::timestamptz`,
        [tenantId, actor.userId, version],
      );
      if (!account.rowCount) throw new ConflictException(ACCOUNT_CHANGED);
      await this.audit(c, actor, 'PAYOUTS_VERIFIED', tenantId, {});
      return this.sellerEmail(c, tenantId, String(t.rows[0].name));
    });
    if (email)
      await this.mailer.send({
        to: email.to,
        subject: `Tus cobros en ${email.name} están activos`,
        text: `Revisamos tus datos y ya puedes cobrar con QR. ${email.name} ya aparece en FastPay.`,
        html: `<p>Revisamos tus datos y ya puedes cobrar con QR.</p><p><strong>${escapeHtml(email.name)}</strong> ya aparece en FastPay.</p>`,
      });
    return { ok: true };
  }

  async requestCorrection(
    actor: PlatformPrincipal,
    tenantId: string,
    input: { field?: unknown; reason?: unknown },
  ) {
    if (!UUID.test(tenantId)) throw new BadRequestException('id no es válido.');
    const field = input?.field as CorrectionField;
    if (!CORRECTION_FIELDS.includes(field))
      throw new BadRequestException('Elige qué dato debe corregir.');
    const reason =
      typeof input?.reason === 'string'
        ? input.reason.trim().replace(/\s+/g, ' ').slice(0, 300)
        : '';
    if (reason.length < 5)
      throw new BadRequestException('Escribe el motivo para el vendedor.');
    const email = await this.db.withTransaction(async (client) => {
      const c = this.q(client);
      const t = await c.query<Record<string, unknown>>(
        `update public.tenants set payments_status='CORRECTION'
          where id=$1::uuid and payments_status='PENDING' returning name`,
        [tenantId],
      );
      if (!t.rowCount)
        throw new ConflictException('La solicitud ya fue revisada o cambió.');
      await c.query(
        `update public.tenant_payout_verifications set correction_field=$2, correction_reason=$3,
           reviewed_by_platform_user_id=$4::uuid, reviewed_at=now() where tenant_id=$1::uuid`,
        [tenantId, field, reason, actor.userId],
      );
      await c.query(
        `update public.tenant_bank_accounts set status='REJECTED', reject_reason=$2,
           reviewed_by_platform_user_id=$3::uuid, reviewed_at=now() where tenant_id=$1::uuid`,
        [tenantId, reason, actor.userId],
      );
      await this.audit(c, actor, 'PAYOUTS_CORRECTION', tenantId, {
        field,
        reason,
      });
      return this.sellerEmail(c, tenantId, String(t.rows[0].name));
    });
    if (email)
      await this.mailer.send({
        to: email.to,
        subject: `Hay un dato por corregir en ${email.name}`,
        text: `Revisamos tus datos para activar tus cobros y falta corregir uno:\n\n${reason}\n\nEntra a tu panel, en Administración, para corregirlo.`,
        html: `<p>Revisamos tus datos para activar tus cobros y falta corregir uno:</p><p>${escapeHtml(reason)}</p><p>Entra a tu panel, en Administración, para corregirlo.</p>`,
      });
    return { ok: true };
  }

  private async sellerEmail(c: Query, tenantId: string, name: string) {
    const r = await c.query<Record<string, unknown>>(
      "select email from public.seller_signups where tenant_id=$1::uuid and status='CONFIRMED' limit 1",
      [tenantId],
    );
    const to = r.rows[0]?.email as string | undefined;
    return to ? { to, name } : null;
  }

  private audit(
    c: Query,
    actor: PlatformPrincipal,
    action: string,
    tenantId: string,
    details: object,
  ) {
    return c.query(
      'insert into public.platform_audit_events (actor_user_id, action, tenant_id, details) values ($1::uuid,$2,$3::uuid,$4::jsonb)',
      [actor.userId, action, tenantId, JSON.stringify(details)],
    );
  }
}

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (ch) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        ch
      ] as string,
  );
