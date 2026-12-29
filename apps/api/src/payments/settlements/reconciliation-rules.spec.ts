import {
  matchRecords,
  recordDirection,
  parseAmount,
  parseCsv,
  parseDate,
  readStatement,
  unappliedLines,
  validateFormat,
  type StatementFormat,
} from './reconciliation-rules';

const FORMAT: StatementFormat = {
  firstRow: 3,
  decimalSeparator: '.',
  columns: { date: 0, time: 1, gloss: 2, reference: 3, debit: 4, credit: 5 },
};

const CSV = [
  'BANCO DE CREDITO DE BOLIVIA;;;;;',
  'Fecha;Hora;Descripción;Nro;Débito;Crédito;Saldo',
  '10/12/2026;08:31;PAGO QR FASTPAY 88213;88213;;55.00;12480.20',
  '10/12/2026;09:05;"TRANSF ACH BNB; BOUTIQUE LISBETH";90112;902.40;;11577.80',
  ';;Saldo final;;;;9686.20',
].join('\r\n');

describe('unappliedLines', () => {
  const line = (id: string, gloss: string, over = {}) => ({
    id,
    direction: 'IN' as const,
    amount: 60,
    date: '2026-12-29',
    time: null,
    gloss,
    reference: null,
    ...over,
  });
  const second = {
    id: 'u1',
    amount: 60,
    hints: ['OP-9'],
    date: '2026-12-29',
  };

  it('points to the line that names the payment', () => {
    const found = unappliedLines(
      [line('a', 'PAGO QR'), line('b', 'PAGO QR OP-9')],
      [second],
    );
    expect([...found.keys()]).toEqual(['b']);
    expect(found.get('b')?.sure).toBe(true);
  });

  it('without a name, only suggests one of the same day and amount', () => {
    expect(
      unappliedLines([line('a', 'PAGO QR')], [second]).get('a')?.sure,
    ).toBe(false);
    expect(
      unappliedLines(
        [
          line('a', 'PAGO QR', { amount: 61 }),
          line('b', 'PAGO QR', { date: '2026-12-28' }),
          line('c', 'PAGO QR', { direction: 'OUT' }),
        ],
        [second],
      ).size,
    ).toBe(0);
  });
});

describe('reconciliation rules', () => {
  it('parses CSV with quotes and detects the separator', () => {
    const rows = parseCsv('﻿' + CSV);
    expect(rows).toHaveLength(5);
    expect(rows[3][2]).toBe('TRANSF ACH BNB; BOUTIQUE LISBETH');
  });

  it('parses amounts and dates in the usual bank shapes', () => {
    expect(parseAmount('1.234,50', ',')).toBe(1234.5);
    expect(parseAmount('1,234.50', '.')).toBe(1234.5);
    expect(parseAmount('-55.00', '.')).toBe(-55);
    expect(parseAmount('Bs 12', '.')).toBe(12);
    expect(parseAmount('', '.')).toBeNull();
    expect(parseAmount('abc', '.')).toBeNull();
    expect(parseDate('10/12/2026')).toBe('2026-12-10');
    expect(parseDate('2026-12-10')).toBe('2026-12-10');
    expect(parseDate('1-2-26')).toBe('2026-02-01');
    expect(parseDate('Saldo')).toBeNull();
  });

  it('reads incoming and outgoing lines and skips the rest', () => {
    const r = readStatement(parseCsv(CSV), FORMAT);
    expect(r.lines).toHaveLength(2);
    expect(r.skipped).toBe(1);
    expect(r.lines[0]).toMatchObject({
      direction: 'IN',
      amount: 55,
      date: '2026-12-10',
      lineNo: 3,
    });
    expect(r.lines[1]).toMatchObject({ direction: 'OUT', amount: 902.4 });
    expect(r.incoming).toEqual({ count: 1, amount: 55 });
  });

  it('validates the format', () => {
    expect(
      validateFormat({ firstRow: 0, decimalSeparator: '.', columns: {} }),
    ).toMatch(/fila/);
    expect(
      validateFormat({
        firstRow: 2,
        decimalSeparator: '.',
        columns: { date: 0, gloss: 1, credit: 2 },
      }),
    ).toMatch(/ingreso y egreso/);
    expect(
      validateFormat({
        firstRow: 2,
        decimalSeparator: '.',
        columns: { date: 0, gloss: 0, amount: 2 },
      }),
    ).toMatch(/un solo dato/);
    expect(
      validateFormat({
        firstRow: 2,
        decimalSeparator: ',',
        columns: { date: 0, gloss: 1, amount: 2 },
      }),
    ).toMatchObject({ firstRow: 2 });
  });

  it('matches by link, then by hint, then by closest time, never twice', () => {
    const lines = [
      {
        id: 'L1',
        direction: 'IN' as const,
        amount: 48,
        date: '2026-12-10',
        time: '21:52',
        gloss: 'PAGO QR 88731',
        reference: null,
      },
      {
        id: 'L2',
        direction: 'IN' as const,
        amount: 48,
        date: '2026-12-10',
        time: '08:00',
        gloss: 'PAGO QR 11111',
        reference: null,
      },
      {
        id: 'L3',
        direction: 'OUT' as const,
        amount: 902.4,
        date: '2026-12-10',
        time: '09:05',
        gloss: 'TRANSF BOUTIQUE LISBETH',
        reference: null,
      },
      {
        id: 'L4',
        direction: 'IN' as const,
        amount: 120,
        date: '2026-12-10',
        time: '14:05',
        gloss: 'TRANSF JUAN',
        reference: null,
      },
    ];
    const recs = [
      // 21:47 in La Paz
      {
        id: 'P1',
        kind: 'PAYMENT' as const,
        amount: 48,
        at: '2026-12-11T01:47:00Z',
        hints: [],
      },
      {
        id: 'P2',
        kind: 'PAYMENT' as const,
        amount: 48,
        at: '2026-12-10T12:10:00Z',
        hints: ['11111'],
      },
      {
        id: 'P3',
        kind: 'PAYMENT' as const,
        amount: 80,
        at: '2026-12-10T12:00:00Z',
        hints: [],
      },
      {
        // 08:00 in La Paz: a Bs 120 line at 14:05 is too far to pair alone.
        id: 'P4',
        kind: 'PAYMENT' as const,
        amount: 120,
        at: '2026-12-10T12:00:00Z',
        hints: [],
      },
      {
        id: 'D1',
        kind: 'PAYOUT' as const,
        amount: 902.4,
        at: '2026-12-10T13:00:00Z',
        hints: ['BOUTIQUE LISBETH'],
      },
    ];
    const m = matchRecords(recs, lines, []);
    expect(m.pairs.get('P2')).toBe('L2');
    expect(m.pairs.get('P1')).toBe('L1');
    expect(m.pairs.get('D1')).toBe('L3');
    expect(m.unmatchedRecords.map((r) => r.id)).toEqual(['P3', 'P4']);
    expect(m.unmatchedLines.map((l) => l.id)).toEqual(['L4']);
    const linked = matchRecords(recs, lines, [
      { lineId: 'L2', recordId: 'P1' },
    ]);
    expect(linked.pairs.get('P1')).toBe('L2');
    expect(linked.pairs.get('P2')).toBeUndefined();
    const byHand = matchRecords(recs, lines, [
      { lineId: 'L4', recordId: 'P4' },
    ]);
    expect(byHand.pairs.get('P4')).toBe('L4');
  });

  it('pairs a plan payment with an incoming line, never with an outgoing one', () => {
    const lines = [
      {
        id: 'O1',
        direction: 'OUT' as const,
        amount: 250,
        date: '2026-12-13',
        time: '10:00',
        gloss: 'TRANSF',
        reference: null,
      },
      {
        id: 'I1',
        direction: 'IN' as const,
        amount: 250,
        date: '2026-12-13',
        time: '10:03',
        gloss: 'PAGO QR PLAN-AB12CD',
        reference: null,
      },
      {
        id: 'I2',
        direction: 'IN' as const,
        amount: 250,
        date: '2026-12-13',
        time: '10:01',
        gloss: 'PAGO QR',
        reference: null,
      },
    ];
    // 10:00 in La Paz, reference in the gloss.
    const plan = {
      id: 'S1',
      kind: 'PLAN' as const,
      amount: 250,
      at: '2026-12-13T14:00:00Z',
      hints: ['PLAN-AB12CD'],
    };
    const m = matchRecords([plan], lines, []);
    expect(m.pairs.get('S1')).toBe('I1');
    // Without a hint it takes the closest incoming line inside the window.
    const byTime = matchRecords([{ ...plan, hints: [] }], lines, []);
    expect(byTime.pairs.get('S1')).toBe('I2');
    expect(recordDirection('PLAN')).toBe('IN');
    expect(recordDirection('PAYOUT')).toBe('OUT');
  });
});
