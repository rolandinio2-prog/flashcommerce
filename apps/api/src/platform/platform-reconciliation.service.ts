import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { DatabaseService } from '../core/database/database.service';
import { UNAPPLIED_PAYMENT_EVENT } from '../payments/payment-shared';
import type { Query } from '../payments/settlements/settlement-ledger';
import {
  matchRecords,
  parseCsv,
  readStatement,
  recordDirection,
  unappliedLines,
  validateFormat,
  type MatchLine,
  type RecordItem,
  type StatementFormat,
  type UnappliedPayment,
} from '../payments/settlements/reconciliation-rules';
import { addDays, todayLaPaz } from '../payments/settlements/settlement-rules';
import type { PlatformPrincipal } from './platform-auth.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_TEXT = 2_000_000;
const REASONS = ['NOT_FASTPAY', 'OTHER_DAY', 'OTHER'] as const;

type Row = Record<string, string | number | null>;
const n = (v: unknown) => Number(v ?? 0);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const round = (v: number) => Math.round(v * 100) / 100;

interface Rec extends RecordItem {
  title: string;
  detail: string;
}
export interface Difference {
  kind: 'PAYMENT' | 'PAYOUT' | 'PLAN' | 'LINE';
  id: string;
  title: string;
  detail: string;
  amount: number;
  state: 'MISSING_IN_STATEMENT' | 'ONLY_IN_STATEMENT' | 'EXPLAINED';
  explanation: {
    reason: string;
    detail: string;
    by: string;
    at: string;
  } | null;
  /** The line is, or may be, a payment to give back to a buyer. */
  refund?: boolean;
  candidates: { id: string; title: string; detail: string; amount: number }[];
}

const hhmm = (iso: string) =>
  new Date(Date.parse(iso) - 4 * 3_600_000).toISOString().slice(11, 16);
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/**
 * LQ3: daily reconciliation of FastPay's records (QR payments of the day, payout deposits made that
 * day) against the BCP statement loaded with a saved column format.
 */
@Injectable()
export class PlatformReconciliationService {
  constructor(private readonly db: DatabaseService) {}

  private q(c?: unknown) {
    return (c ?? this.db) as Query;
  }

  private audit(
    c: Query,
    actor: PlatformPrincipal,
    action: string,
    details: object,
  ) {
    return c.query(
      'insert into public.platform_audit_events (actor_user_id, action, tenant_id, details) values ($1::uuid,$2,null,$3::jsonb)',
      [actor.userId, action, JSON.stringify(details)],
    );
  }

  private async formats(c: Query) {
    const r = await c.query<Row & { columns: unknown }>(
      'select id::text, name, first_row, decimal_separator, columns from public.bank_statement_formats order by updated_at desc',
    );
    return r.rows.map((f) => ({
      id: String(f.id),
      name: String(f.name),
      firstRow: n(f.first_row),
      decimalSeparator: f.decimal_separator as '.' | ',',
      columns: f.columns as StatementFormat['columns'],
    }));
  }

  private async records(c: Query, date: string): Promise<Rec[]> {
    const pays = await c.query<Row>(
      `select p.id::text, p.amount::text, coalesce(p.paid_at, p.verified_at, e.created_at)::text as at,
              coalesce(p.provider_transaction_id, '') as tx, coalesce(p.external_reference, '') as ref,
              o.order_number::text, t.name
         from public.tenant_ledger_entries e
         join public.order_payments p on p.id=e.order_payment_id
         join public.orders o on o.id=p.order_id
         join public.tenants t on t.id=p.tenant_id
        where e.kind='SALE' and e.sale_date=$1::date
        order by at`,
      [date],
    );
    const outs = await c.query<Row>(
      `select i.id::text, i.amount::text, b.paid_at::text as at, i.holder_name, i.bank,
              coalesce(dr.display_name || ', repartidor de ' || t.name,
                       f.holder_name || ', devolución del #' || o.order_number, t.name) as name, b.cut_date::text
         from public.payout_items i
         join public.payout_batches b on b.id=i.batch_id
         join public.tenants t on t.id=i.tenant_id
         left join public.delivery_drivers dr on dr.id=i.driver_id
         left join public.order_refunds f on f.id=i.refund_id
         left join public.orders o on o.id=f.order_id
        where b.status='PAID' and (b.paid_at at time zone 'America/La_Paz')::date=$1::date
        order by t.name`,
      [date],
    );
    const plans = await c.query<Row>(
      `select p.id::text, p.amount::text, p.paid_at::text as at, coalesce(p.provider_payment_id, '') as tx,
              p.external_reference as ref, t.name, pl.name as plan_name
         from public.tenant_plan_payments p
         join public.tenants t on t.id=p.tenant_id
         join public.platform_plans pl on pl.code=p.plan_code
        where p.status='PAID' and (p.paid_at at time zone 'America/La_Paz')::date=$1::date
        order by p.paid_at`,
      [date],
    );
    return [
      ...plans.rows.map((p) => ({
        id: String(p.id),
        kind: 'PLAN' as const,
        amount: n(p.amount),
        at: String(p.at),
        hints: [String(p.tx), String(p.ref)].filter(Boolean),
        title: `Pago del plan de ${p.name}`,
        detail: `${p.plan_name}, ${hhmm(String(p.at))}`,
      })),
      ...pays.rows.map((p) => ({
        id: String(p.id),
        kind: 'PAYMENT' as const,
        amount: n(p.amount),
        at: String(p.at),
        hints: [String(p.tx), String(p.ref)].filter(Boolean),
        title: `Pago con QR del pedido ${p.order_number}`,
        detail: `${p.name}, ${hhmm(String(p.at))}`,
      })),
      ...outs.rows.map((o) => ({
        id: String(o.id),
        kind: 'PAYOUT' as const,
        amount: n(o.amount),
        at: String(o.at),
        hints: [String(o.holder_name), String(o.name)],
        title: `Depósito a ${o.name}`,
        detail: `${o.bank}, ventas del ${ddmm(String(o.cut_date))}`,
      })),
    ];
  }

  /** Confirmed QR payments that no order could take: a second payment, or one after the total changed. */
  private async unapplied(c: Query, date: string) {
    const r = await c.query<Row>(
      `select e.id::text, p.amount::text, coalesce(p.provider_transaction_id, '') as tx,
              coalesce(p.external_reference, '') as ref, o.order_number::text, t.name,
              e.payload->>'reason' as reason,
              ((e.received_at at time zone 'America/La_Paz')::date)::text as day
         from public.payment_events e
         join public.order_payments p on p.id=e.payment_id
         join public.orders o on o.id=p.order_id
         join public.tenants t on t.id=p.tenant_id
        where e.event_type=$2 and not t.payment_test
          and (e.received_at at time zone 'America/La_Paz')::date between $1::date - 1 and $1::date + 1
        order by e.received_at`,
      [date, UNAPPLIED_PAYMENT_EVENT],
    );
    return r.rows.map((x) => ({
      id: String(x.id),
      amount: n(x.amount),
      hints: [String(x.tx), String(x.ref)].filter(Boolean),
      date: String(x.day),
      order: `pedido ${x.order_number} de ${x.name}`,
      paid: x.reason === 'ORDER_ALREADY_PAID',
    })) satisfies UnappliedPayment[];
  }

  /** Everything the «Conciliación» tab shows for one day, and whether its cut is blocked. */
  async day(dateInput: string | undefined, client?: unknown) {
    const today = todayLaPaz();
    const date =
      dateInput && DATE.test(dateInput) && dateInput <= today
        ? dateInput
        : addDays(today, -1);
    const c = this.q(client);
    const recs = await this.records(c, date);
    const unapplied = await this.unapplied(c, date);
    const st = await c.query<Row>(
      `select s.id::text, s.file_name, s.line_count, s.uploaded_at::text, f.name as format_name, u.display_name
         from public.bank_statements s
         join public.bank_statement_formats f on f.id=s.format_id
         join public.platform_users u on u.id=s.uploaded_by
        where s.statement_date=$1::date`,
      [date],
    );
    const statement = st.rows[0] ?? null;
    const lines: MatchLine[] = statement
      ? (
          await c.query<Row>(
            `select id::text, direction, amount::text, booked_date::text, booked_time, gloss, reference
               from public.bank_statement_lines where statement_id=$1::uuid order by line_no`,
            [statement.id],
          )
        ).rows.map((l) => ({
          id: String(l.id),
          direction: l.direction as 'IN' | 'OUT',
          amount: n(l.amount),
          date: String(l.booked_date),
          time: (l.booked_time as string) ?? null,
          gloss: String(l.gloss),
          reference: (l.reference as string) ?? null,
        }))
      : [];
    const ids = lines.map((l) => l.id);
    const links = ids.length
      ? (
          await c.query<Row>(
            `select line_id::text, coalesce(order_payment_id, payout_item_id, tenant_plan_payment_id)::text as record_id
               from public.reconciliation_links where line_id = any($1::uuid[])`,
            [ids],
          )
        ).rows.map((k) => ({
          lineId: String(k.line_id),
          recordId: String(k.record_id),
        }))
      : [];
    const ex = await c.query<Row>(
      `select coalesce(x.order_payment_id, x.payout_item_id, x.tenant_plan_payment_id, x.line_id)::text as target, x.reason, x.detail,
              x.created_at::text, u.display_name
         from public.reconciliation_explanations x join public.platform_users u on u.id=x.created_by
        where x.recon_date=$1::date`,
      [date],
    );
    const explained = new Map(
      ex.rows.map((x) => [
        String(x.target),
        {
          reason: String(x.reason),
          detail: String(x.detail),
          by: String(x.display_name),
          at: String(x.created_at),
        },
      ]),
    );
    const m = matchRecords(recs, lines, links);
    const openLines = m.unmatchedLines.filter((l) => !explained.has(l.id));
    const openRecs = m.unmatchedRecords.filter((r) => !explained.has(r.id));
    const owed = unappliedLines(m.unmatchedLines, unapplied);
    const lineTitle = (l: MatchLine) =>
      owed.has(l.id)
        ? `${owed.get(l.id)!.sure ? 'Pago' : 'Posible pago'} para devolver`
        : l.direction === 'IN'
          ? 'Ingreso sin pago registrado'
          : 'Egreso sin depósito';
    const lineDetail = (l: MatchLine) => {
      const base = `Extracto${l.time ? `, ${l.time.slice(0, 5)}` : ''}. Glosa «${l.gloss}».`;
      const o = owed.get(l.id);
      if (!o) return base;
      const u = o.payment;
      if (!o.sure)
        return `${base} Coincide en día y monto con un pago que el ${u.order} no pudo recibir. Compruébalo con el banco antes de devolverlo.`;
      return `${base} El ${u.order} ${u.paid ? 'ya estaba pagado cuando llegó otro pago' : 'no pudo recibir este pago'}: devuélvelo a su comprador.`;
    };
    const differences: Difference[] = [
      ...m.unmatchedRecords.map((r) => ({
        kind: r.kind,
        id: r.id,
        title: r.title,
        detail: `${r.detail}. ${r.kind === 'PAYOUT' ? 'No aparece como egreso en el extracto.' : 'El BCP lo confirmó, pero no aparece en el extracto.'}`,
        amount: r.amount,
        state: explained.has(r.id)
          ? ('EXPLAINED' as const)
          : ('MISSING_IN_STATEMENT' as const),
        explanation: explained.get(r.id) ?? null,
        candidates: openLines
          .filter(
            (l) =>
              l.direction === recordDirection(r.kind) &&
              Math.round(l.amount * 100) === Math.round(r.amount * 100),
          )
          .map((l) => ({
            id: l.id,
            title: l.gloss || lineTitle(l),
            detail: `Extracto, ${ddmm(l.date)}${l.time ? `, ${l.time.slice(0, 5)}` : ''}`,
            amount: l.amount,
          })),
      })),
      ...m.unmatchedLines.map((l) => ({
        kind: 'LINE' as const,
        id: l.id,
        title: lineTitle(l),
        detail: lineDetail(l),
        refund: owed.has(l.id),
        amount: l.amount,
        state: explained.has(l.id)
          ? ('EXPLAINED' as const)
          : ('ONLY_IN_STATEMENT' as const),
        explanation: explained.get(l.id) ?? null,
        candidates: openRecs
          .filter(
            (r) =>
              recordDirection(r.kind) === l.direction &&
              Math.round(l.amount * 100) === Math.round(r.amount * 100),
          )
          .map((r) => ({
            id: r.id,
            title: r.title,
            detail: r.detail,
            amount: r.amount,
          })),
      })),
    ];
    const unresolved = differences.filter(
      (d) => d.state !== 'EXPLAINED',
    ).length;
    // «Pagos con QR» counts order and plan payments: both are QR payments into the same account.
    const sum = (kind: 'PAYMENT' | 'PAYOUT', onlyMatched: boolean) => {
      const rs = recs.filter(
        (r) =>
          (kind === 'PAYOUT' ? r.kind === 'PAYOUT' : r.kind !== 'PAYOUT') &&
          (!onlyMatched || m.pairs.has(r.id)),
      );
      return {
        count: rs.length,
        amount: round(rs.reduce((t, r) => t + r.amount, 0)),
      };
    };
    const blockReason =
      (recs.length || unapplied.some((u) => u.date === date)) && !statement
        ? 'NO_STATEMENT'
        : unresolved
          ? 'DIFFERENCES'
          : null;
    return {
      today,
      date,
      formats: await this.formats(c),
      statement: statement
        ? {
            fileName: String(statement.file_name),
            formatName: String(statement.format_name),
            lineCount: n(statement.line_count),
            uploadedBy: String(statement.display_name),
            uploadedAt: String(statement.uploaded_at),
          }
        : null,
      payments: { all: sum('PAYMENT', false), matched: sum('PAYMENT', true) },
      payouts: { all: sum('PAYOUT', false), matched: sum('PAYOUT', true) },
      unresolved,
      blockReason,
      differences,
    };
  }

  /** Called before approving a cut, for each day with money in it: the day must be reconciled. */
  async assertReconciled(client: unknown, cutDate: string) {
    const d = await this.day(cutDate, client);
    if (d.blockReason === 'NO_STATEMENT')
      throw new ConflictException(
        `Carga el extracto del BCP del ${ddmm(cutDate)} y concilia antes de aprobar el corte.`,
      );
    if (d.blockReason === 'DIFFERENCES')
      throw new ConflictException(
        `Resuelve ${d.unresolved === 1 ? 'la diferencia' : `las ${d.unresolved} diferencias`} de la conciliación del ${ddmm(cutDate)} antes de aprobar el corte.`,
      );
  }

  /** Raw rows of a file, and what a format would read from it. */
  preview(input: { text?: unknown; format?: unknown }) {
    const text = typeof input?.text === 'string' ? input.text : '';
    if (!text.trim()) throw new BadRequestException('El archivo está vacío.');
    if (text.length > MAX_TEXT)
      throw new BadRequestException('El archivo es demasiado grande.');
    const rows = parseCsv(text);
    const f = input.format ? validateFormat(input.format) : null;
    const read = f && typeof f !== 'string' ? readStatement(rows, f) : null;
    return {
      rows: rows.slice(0, 60),
      columnCount: Math.min(
        60,
        Math.max(0, ...rows.slice(0, 60).map((r) => r.length)),
      ),
      formatError: typeof f === 'string' ? f : null,
      read: read
        ? {
            lines: read.lines.length,
            skipped: read.skipped,
            incoming: read.incoming,
            outgoing: read.outgoing,
            dates: [...new Set(read.lines.map((l) => l.date))].sort(),
          }
        : null,
    };
  }

  async saveFormat(actor: PlatformPrincipal, input: Record<string, unknown>) {
    const name =
      typeof input?.name === 'string' ? input.name.trim().slice(0, 60) : '';
    if (name.length < 3)
      throw new BadRequestException('Ponle un nombre al formato.');
    const f = validateFormat(input);
    if (typeof f === 'string') throw new BadRequestException(f);
    const c = this.q();
    const r = await c.query<{ id: string }>(
      `insert into public.bank_statement_formats (name, first_row, decimal_separator, columns, created_by)
       values ($1,$2,$3,$4::jsonb,$5::uuid)
       on conflict (name) do update set first_row=excluded.first_row, decimal_separator=excluded.decimal_separator,
         columns=excluded.columns, updated_at=now()
       returning id::text`,
      [
        name,
        f.firstRow,
        f.decimalSeparator,
        JSON.stringify(f.columns),
        actor.userId,
      ],
    );
    await this.audit(c, actor, 'STATEMENT_FORMAT_SAVED', { name });
    return { id: r.rows[0].id, name, ...f };
  }

  /** Loads the statement of one day; a second file for the same day replaces the first. */
  async loadStatement(
    actor: PlatformPrincipal,
    input: {
      date?: unknown;
      fileName?: unknown;
      text?: unknown;
      formatId?: unknown;
    },
  ) {
    const date = typeof input?.date === 'string' ? input.date : '';
    if (!DATE.test(date) || date > todayLaPaz())
      throw new BadRequestException('Elige el día del extracto.');
    const formatId = typeof input.formatId === 'string' ? input.formatId : '';
    if (!UUID.test(formatId))
      throw new BadRequestException('Elige el formato del extracto.');
    const fileName =
      typeof input.fileName === 'string' && input.fileName.trim()
        ? input.fileName.trim().slice(0, 200)
        : 'extracto.csv';
    const text = typeof input.text === 'string' ? input.text : '';
    if (!text.trim() || text.length > MAX_TEXT)
      throw new BadRequestException(
        'El archivo está vacío o es demasiado grande.',
      );
    await this.db.withTransaction(async (client) => {
      const c = this.q(client);
      const fr = await c.query<Row & { columns: unknown }>(
        'select first_row, decimal_separator, columns from public.bank_statement_formats where id=$1::uuid',
        [formatId],
      );
      const fx = fr.rows[0];
      if (!fx) throw new NotFoundException('Formato no encontrado.');
      const read = readStatement(parseCsv(text), {
        firstRow: n(fx.first_row),
        decimalSeparator: fx.decimal_separator as '.' | ',',
        columns: fx.columns as StatementFormat['columns'],
      });
      const lines = read.lines.filter((l) => l.date === date);
      if (!lines.length)
        throw new BadRequestException(
          'Con este formato el archivo no tiene movimientos de ese día. Revisa el día o el formato.',
        );
      await c.query('select pg_advisory_xact_lock(hashtext($1))', [
        `statement:${date}`,
      ]);
      await c.query(
        'delete from public.bank_statements where statement_date=$1::date',
        [date],
      );
      const s = await c.query<{ id: string }>(
        `insert into public.bank_statements (statement_date, file_name, format_id, line_count, uploaded_by)
         values ($1::date,$2,$3::uuid,$4,$5::uuid) returning id::text`,
        [date, fileName, formatId, lines.length, actor.userId],
      );
      for (const l of lines)
        await c.query(
          `insert into public.bank_statement_lines (statement_id, line_no, booked_date, booked_time, direction, amount, gloss, reference)
           values ($1::uuid,$2,$3::date,$4,$5,$6::numeric,$7,$8)`,
          [
            s.rows[0].id,
            l.lineNo,
            l.date,
            l.time,
            l.direction,
            l.amount,
            l.gloss,
            l.reference,
          ],
        );
      await this.audit(c, actor, 'BANK_STATEMENT_LOADED', {
        date,
        fileName,
        lines: lines.length,
      });
    });
    return this.day(date);
  }

  private async openDifference(
    c: Query,
    date: string,
    kind: string,
    id: string,
  ) {
    const d = await this.day(date, c);
    const diff = d.differences.find(
      (x) => x.id === id && x.kind === kind && x.state !== 'EXPLAINED',
    );
    if (!diff)
      throw new ConflictException('Esta diferencia ya se resolvió o cambió.');
    return diff;
  }

  /** Links a difference with one of its candidates (same amount, not linked to anything else). */
  async link(
    actor: PlatformPrincipal,
    input: {
      date?: unknown;
      kind?: unknown;
      id?: unknown;
      candidateId?: unknown;
    },
  ) {
    const date =
      typeof input?.date === 'string' && DATE.test(input.date)
        ? input.date
        : '';
    const kind = str(input?.kind);
    const id = str(input?.id);
    const candidateId = str(input?.candidateId);
    if (
      !date ||
      !UUID.test(id) ||
      !UUID.test(candidateId) ||
      !['PAYMENT', 'PAYOUT', 'PLAN', 'LINE'].includes(kind)
    )
      throw new BadRequestException('Elige el movimiento para vincular.');
    await this.db.withTransaction(async (client) => {
      const c = this.q(client);
      await c.query('select pg_advisory_xact_lock(hashtext($1))', [
        `statement:${date}`,
      ]);
      const diff = await this.openDifference(c, date, kind, id);
      if (!diff.candidates.some((x) => x.id === candidateId))
        throw new ConflictException(
          'Ese movimiento no tiene el mismo monto o ya está vinculado.',
        );
      let lineId = candidateId;
      let recordId = id;
      let recordKind = kind;
      if (kind === 'LINE') {
        lineId = id;
        recordId = candidateId;
        const d = await this.day(date, c);
        recordKind =
          d.differences.find((x) => x.id === candidateId)?.kind ?? 'PAYMENT';
      }
      await c.query(
        `insert into public.reconciliation_links (line_id, order_payment_id, payout_item_id, tenant_plan_payment_id, created_by)
         values ($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid)`,
        [
          lineId,
          recordKind === 'PAYMENT' ? recordId : null,
          recordKind === 'PAYOUT' ? recordId : null,
          recordKind === 'PLAN' ? recordId : null,
          actor.userId,
        ],
      );
      await this.audit(c, actor, 'RECONCILIATION_LINKED', {
        date,
        amount: diff.amount,
      });
    });
    return this.day(date);
  }

  /** Explains a difference that does not match; it stops blocking the cut. */
  async explain(
    actor: PlatformPrincipal,
    input: {
      date?: unknown;
      kind?: unknown;
      id?: unknown;
      reason?: unknown;
      detail?: unknown;
    },
  ) {
    const date =
      typeof input?.date === 'string' && DATE.test(input.date)
        ? input.date
        : '';
    const kind = str(input?.kind);
    const id = str(input?.id);
    const reason = str(input?.reason);
    const detail =
      typeof input?.detail === 'string'
        ? input.detail.trim().slice(0, 300)
        : '';
    if (
      !date ||
      !UUID.test(id) ||
      !['PAYMENT', 'PAYOUT', 'PLAN', 'LINE'].includes(kind)
    )
      throw new BadRequestException('Diferencia no válida.');
    if (!(REASONS as readonly string[]).includes(reason))
      throw new BadRequestException('Elige el motivo.');
    if (detail.length < 5)
      throw new BadRequestException(
        'Escribe el detalle, al menos 5 caracteres.',
      );
    await this.db.withTransaction(async (client) => {
      const c = this.q(client);
      await c.query('select pg_advisory_xact_lock(hashtext($1))', [
        `statement:${date}`,
      ]);
      const diff = await this.openDifference(c, date, kind, id);
      await c.query(
        `insert into public.reconciliation_explanations (recon_date, order_payment_id, payout_item_id, tenant_plan_payment_id, line_id, reason, detail, created_by)
         values ($1::date,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6,$7,$8::uuid)`,
        [
          date,
          kind === 'PAYMENT' ? id : null,
          kind === 'PAYOUT' ? id : null,
          kind === 'PLAN' ? id : null,
          kind === 'LINE' ? id : null,
          reason,
          detail,
          actor.userId,
        ],
      );
      await this.audit(c, actor, 'RECONCILIATION_EXPLAINED', {
        date,
        amount: diff.amount,
        reason,
        detail,
      });
    });
    return this.day(date);
  }
}
