import {
  addDays,
  lastDigits,
  parseBankAccount,
  toCsv,
  todayLaPaz,
} from './settlement-rules';

const ok = {
  bank: 'Banco Nacional de Bolivia',
  accountType: 'SAVINGS',
  accountNumber: ' 1000-4529-4521 ',
  holderName: '  Lisbeth   Terrazas Rojas ',
  holderDocument: '4829173 lp',
};

describe('settlement rules (LQ2)', () => {
  it('normalizes a valid bank account', () => {
    expect(parseBankAccount(ok)).toEqual({
      bank: 'Banco Nacional de Bolivia',
      accountType: 'SAVINGS',
      accountNumber: '1000-4529-4521',
      holderName: 'Lisbeth Terrazas Rojas',
      holderDocument: '4829173LP',
    });
  });

  it.each([
    [{ ...ok, bank: 'Banco Inventado' }, 'Elige el banco de la lista.'],
    [{ ...ok, accountType: 'OTHER' }, 'Elige el tipo de cuenta.'],
    [
      { ...ok, accountNumber: '12-3' },
      'Escribe el número de cuenta, solo números y guiones.',
    ],
    [
      { ...ok, accountNumber: 'ABC12345' },
      'Escribe el número de cuenta, solo números y guiones.',
    ],
    [{ ...ok, holderName: 'L' }, 'Escribe el nombre del titular.'],
    [{ ...ok, holderDocument: '1' }, 'Escribe el CI o NIT del titular.'],
  ])('rejects %j', (input, message) => {
    expect(() => parseBankAccount(input)).toThrow(message);
  });

  it('shows the last four digits', () => {
    expect(lastDigits('1000-4529-4521')).toBe('4521');
  });

  it('uses La Paz dates', () => {
    // 02:00 UTC on the 11th is still the 10th in La Paz (UTC−4).
    expect(todayLaPaz(new Date('2026-12-11T02:00:00Z'))).toBe('2026-12-10');
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30');
  });

  it('writes a safe CSV', () => {
    const csv = toCsv([
      ['Negocio', 'Monto'],
      ['=HYPERLINK("x")', -11.16],
    ]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")","-11.16"`);
    expect(csv.startsWith('﻿')).toBe(true);
  });
});
