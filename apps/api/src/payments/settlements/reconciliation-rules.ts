/**
 * LQ3: reading a bank statement with a saved column format, and matching its lines against FastPay's
 * QR payments and payout deposits. Pure functions: no database, so they are unit tested.
 */

export interface StatementColumns {
  date: number;
  time?: number | null;
  gloss: number;
  reference?: number | null;
  /** Incoming money (crédito). */
  credit?: number | null;
  /** Outgoing money (débito). */
  debit?: number | null;
  /** One signed amount column instead of credit and debit. */
  amount?: number | null;
}

export interface StatementFormat {
  firstRow: number;
  decimalSeparator: '.' | ',';
  columns: StatementColumns;
}

export interface StatementLine {
  lineNo: number;
  date: string;
  time: string | null;
  direction: 'IN' | 'OUT';
  amount: number;
  gloss: string;
  reference: string | null;
}

/** Parses CSV text (comma, semicolon or tab separated, quotes allowed). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const first = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = [';', '\t', ','].reduce((best, c) =>
    first.split(c).length > first.split(best).length ? c : best,
  );
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c !== ''));
}

/** «1.234,50», «1 234.50», «-55.00» → number; empty → null. */
export function parseAmount(
  raw: string | undefined,
  dec: '.' | ',',
): number | null {
  if (raw == null) return null;
  let v = raw.replace(/\s|Bs\.?|BOB/gi, '');
  if (!v) return null;
  const negative = /^\(.*\)$/.test(v) || v.startsWith('-') || v.endsWith('-');
  v = v.replace(/[()+-]/g, '');
  const thousands = dec === '.' ? ',' : '.';
  v = v.split(thousands).join('');
  if (dec === ',') v = v.replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(v)) return null;
  const n = Math.round(Number(v) * 100) / 100;
  return negative ? -n : n;
}

/** «10/12/2026», «10-12-2026», «2026-12-10» → «2026-12-10». */
export function parseDate(raw: string | undefined): string | null {
  const v = (raw ?? '').trim().slice(0, 10);
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(v);
  if (!m) return null;
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  const d = m[1].padStart(2, '0');
  const mo = m[2].padStart(2, '0');
  if (Number(mo) > 12 || Number(d) > 31) return null;
  return `${y}-${mo}-${d}`;
}

const col = (row: string[], i: number | null | undefined) =>
  i == null ? undefined : row[i];

export function validateFormat(f: unknown): StatementFormat | string {
  const x = (f ?? {}) as Record<string, unknown>;
  const c = (x.columns ?? {}) as Record<string, unknown>;
  const idx = (v: unknown) =>
    Number.isInteger(v) && (v as number) >= 0 && (v as number) < 60
      ? (v as number)
      : null;
  const columns: StatementColumns = {
    date: idx(c.date) ?? -1,
    time: idx(c.time),
    gloss: idx(c.gloss) ?? -1,
    reference: idx(c.reference),
    credit: idx(c.credit),
    debit: idx(c.debit),
    amount: idx(c.amount),
  };
  const firstRow = Number(x.firstRow);
  if (!Number.isInteger(firstRow) || firstRow < 1 || firstRow > 200)
    return 'Indica en qué fila empiezan los datos.';
  if (x.decimalSeparator !== '.' && x.decimalSeparator !== ',')
    return 'Elige el separador de decimales.';
  if (columns.date < 0) return 'Elige la columna de la fecha.';
  if (columns.gloss < 0) return 'Elige la columna de la glosa.';
  if (
    columns.amount == null &&
    (columns.credit == null || columns.debit == null)
  )
    return 'Elige las columnas de ingreso y egreso, o una de monto con signo.';
  const used = Object.values(columns).filter((v) => v != null);
  if (new Set(used).size !== used.length)
    return 'Cada columna se puede usar para un solo dato.';
  return { firstRow, decimalSeparator: x.decimalSeparator, columns };
}

/** Reads the data rows of a statement; rows without a date or an amount are skipped and counted. */
export function readStatement(rows: string[][], f: StatementFormat) {
  const lines: StatementLine[] = [];
  let skipped = 0;
  rows.slice(f.firstRow - 1).forEach((row, i) => {
    const date = parseDate(col(row, f.columns.date));
    let amount: number | null;
    if (f.columns.amount != null)
      amount = parseAmount(col(row, f.columns.amount), f.decimalSeparator);
    else {
      const credit = parseAmount(
        col(row, f.columns.credit),
        f.decimalSeparator,
      );
      const debit = parseAmount(col(row, f.columns.debit), f.decimalSeparator);
      amount = credit ? Math.abs(credit) : debit ? -Math.abs(debit) : null;
    }
    if (!date || !amount) {
      skipped++;
      return;
    }
    lines.push({
      lineNo: f.firstRow + i,
      date,
      time: (col(row, f.columns.time) ?? '').slice(0, 8) || null,
      direction: amount > 0 ? 'IN' : 'OUT',
      amount: Math.abs(amount),
      gloss: (col(row, f.columns.gloss) ?? '').slice(0, 300),
      reference: (col(row, f.columns.reference) ?? '').slice(0, 100) || null,
    });
  });
  const sum = (d: 'IN' | 'OUT') =>
    Math.round(
      lines.filter((l) => l.direction === d).reduce((t, l) => t + l.amount, 0) *
        100,
    ) / 100;
  return {
    lines,
    skipped,
    incoming: {
      count: lines.filter((l) => l.direction === 'IN').length,
      amount: sum('IN'),
    },
    outgoing: {
      count: lines.filter((l) => l.direction === 'OUT').length,
      amount: sum('OUT'),
    },
  };
}

export interface RecordItem {
  /** order_payment id, payout_item id or tenant_plan_payment id. */
  id: string;
  /** PAYMENT and PLAN (a store paying its plan) come in; PAYOUT goes out. */
  kind: 'PAYMENT' | 'PAYOUT' | 'PLAN';
  amount: number;
  /** ISO timestamp, to prefer the closest line. */
  at: string;
  /** Words that may appear in the line (provider transaction id, holder name). */
  hints: string[];
}
export interface MatchLine {
  id: string;
  direction: 'IN' | 'OUT';
  amount: number;
  date: string;
  time: string | null;
  gloss: string;
  reference: string | null;
}

const cents = (n: number) => Math.round(n * 100);

/** A QR payment the bank confirmed that its order could not take (`PAYMENT_UNAPPLIED`). */
export interface UnappliedPayment {
  id: string;
  amount: number;
  /** The bank's operation number and our reference. */
  hints: string[];
  /** Day it arrived, in Bolivia. */
  date: string;
}

/**
 * Which statement line is each unapplied payment: the one that names it, else one of the same day and
 * amount (`sure: false`). It never closes the difference; it tells the operator whose money it is.
 */
export function unappliedLines<U extends UnappliedPayment>(
  lines: MatchLine[],
  unapplied: U[],
): Map<string, { payment: U; sure: boolean }> {
  const found = new Map<string, { payment: U; sure: boolean }>();
  const used = new Set<string>();
  for (const sure of [true, false])
    for (const u of unapplied) {
      if (used.has(u.id)) continue;
      const line = lines.find(
        (l) =>
          l.direction === 'IN' &&
          !found.has(l.id) &&
          cents(l.amount) === cents(u.amount) &&
          (sure
            ? u.hints.some(
                (h) => h && `${l.gloss} ${l.reference ?? ''}`.includes(h),
              )
            : l.date === u.date),
      );
      if (!line) continue;
      found.set(line.id, { payment: u, sure });
      used.add(u.id);
    }
  return found;
}

/** Money in (QR payments of orders and plans) or out (payout deposits). */
export const recordDirection = (kind: RecordItem['kind']) =>
  kind === 'PAYOUT' ? ('OUT' as const) : ('IN' as const);
const minutesOf = (l: MatchLine) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(l.time ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
/** A QR payment (order or plan) pairs on its own with a line of the same amount booked this close; else by hand. */
export const PAYMENT_WINDOW_MINUTES = 10;
const laPazMinutes = (iso: string) => {
  const d = new Date(Date.parse(iso) - 4 * 3_600_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};

/**
 * Pairs records with lines of the same direction and amount. Manual links come first; then a line
 * whose gloss or reference contains a hint; then the closest in time (payments only within
 * PAYMENT_WINDOW_MINUTES). Each line pairs at most once; the rest are linked by hand or explained.
 */
export function matchRecords<R extends RecordItem>(
  records: R[],
  lines: MatchLine[],
  links: { lineId: string; recordId: string }[],
) {
  const pairs = new Map<string, string>();
  const usedLines = new Set<string>();
  const lineIds = new Set(lines.map((l) => l.id));
  for (const k of links)
    if (lineIds.has(k.lineId) && records.some((r) => r.id === k.recordId)) {
      pairs.set(k.recordId, k.lineId);
      usedLines.add(k.lineId);
    }
  const free = (r: R) =>
    lines.filter(
      (l) =>
        !usedLines.has(l.id) &&
        l.direction === recordDirection(r.kind) &&
        cents(l.amount) === cents(r.amount),
    );
  const pending = [...records]
    .filter((r) => !pairs.has(r.id))
    .sort((a, b) => a.at.localeCompare(b.at));
  for (const pass of ['hint', 'time'] as const)
    for (const r of pending) {
      if (pairs.has(r.id)) continue;
      const cands = free(r);
      const text = (l: MatchLine) =>
        `${l.gloss} ${l.reference ?? ''}`.toUpperCase();
      const pick =
        pass === 'hint'
          ? cands.find((l) =>
              r.hints.some(
                (h) => h.length >= 4 && text(l).includes(h.toUpperCase()),
              ),
            )
          : cands
              .filter(
                (l) =>
                  r.kind === 'PAYOUT' ||
                  (minutesOf(l) != null &&
                    Math.abs(minutesOf(l)! - laPazMinutes(r.at)) <=
                      PAYMENT_WINDOW_MINUTES),
              )
              .sort(
                (a, b) =>
                  Math.abs((minutesOf(a) ?? 720) - laPazMinutes(r.at)) -
                  Math.abs((minutesOf(b) ?? 720) - laPazMinutes(r.at)),
              )[0];
      if (pick) {
        pairs.set(r.id, pick.id);
        usedLines.add(pick.id);
      }
    }
  return {
    pairs,
    unmatchedRecords: records.filter((r) => !pairs.has(r.id)),
    unmatchedLines: lines.filter((l) => !usedLines.has(l.id)),
  };
}
