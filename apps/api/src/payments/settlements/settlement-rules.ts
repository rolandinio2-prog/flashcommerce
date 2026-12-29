import { BadRequestException } from '@nestjs/common';

/** LQ2: banks a business can receive its deposits in (Bolivia). */
export const BANKS = [
  'Banco Nacional de Bolivia',
  'Banco Mercantil Santa Cruz',
  'Banco de Crédito de Bolivia',
  'Banco Unión',
  'Banco BISA',
  'Banco Económico',
  'Banco Ganadero',
  'BancoSol',
  'Banco FIE',
  'Banco Fortaleza',
  'Banco Prodem',
  'Banco PyME Ecofuturo',
  'Banco PyME de la Comunidad',
] as const;

export const ACCOUNT_TYPES = ['SAVINGS', 'CHECKING'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export interface BankAccountInput {
  bank: string;
  accountType: AccountType;
  accountNumber: string;
  holderName: string;
  holderDocument: string;
}

const text = (v: unknown) =>
  typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';

/** Validates the bank account form; messages are shown as they are. */
export function parseBankAccount(input: unknown): BankAccountInput {
  const b = (input ?? {}) as Record<string, unknown>;
  const bank = text(b.bank);
  if (!(BANKS as readonly string[]).includes(bank))
    throw new BadRequestException('Elige el banco de la lista.');
  const accountType = text(b.accountType) as AccountType;
  if (!ACCOUNT_TYPES.includes(accountType))
    throw new BadRequestException('Elige el tipo de cuenta.');
  const accountNumber = text(b.accountNumber).replace(/\s/g, '');
  if (
    !/^[0-9-]{5,30}$/.test(accountNumber) ||
    (accountNumber.match(/[0-9]/g)?.length ?? 0) < 5
  )
    throw new BadRequestException(
      'Escribe el número de cuenta, solo números y guiones.',
    );
  const holderName = text(b.holderName);
  if (holderName.length < 3 || holderName.length > 120)
    throw new BadRequestException('Escribe el nombre del titular.');
  const holderDocument = text(b.holderDocument)
    .replace(/\s/g, '')
    .toUpperCase();
  if (!/^[0-9A-Z-]{4,20}$/.test(holderDocument))
    throw new BadRequestException('Escribe el CI o NIT del titular.');
  return { bank, accountType, accountNumber, holderName, holderDocument };
}

/** «…terminada en 4521». */
export const lastDigits = (accountNumber: string) =>
  accountNumber.replace(/\D/g, '').slice(-4);

/** Today's date in La Paz, as YYYY-MM-DD. */
export function todayLaPaz(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/La_Paz',
  }).format(now);
}

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const csvCell = (v: string | number) => {
  const s = String(v);
  // Quote everything and neutralize spreadsheet formulas in text (numbers stay as they are).
  const safe = typeof v === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

export function toCsv(rows: (string | number)[][]) {
  return '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

/** Whether the ledger entries taken into a deposit add up to the amount that will be deposited. */
export function entriesMatch(
  entries: { amount: string | number }[],
  amount: number,
): boolean {
  const cents = (v: string | number) => Math.round(Number(v) * 100);
  return entries.reduce((t, e) => t + cents(e.amount), 0) === cents(amount);
}

export const BALANCES_CHANGED =
  'Los saldos cambiaron mientras se aprobaba el corte. Vuelve a aprobarlo.';
