import { BadRequestException } from '@nestjs/common';

export const RECEIPT_PAPERS = ['ROLL_80', 'LETTER'] as const;
export type ReceiptPaper = (typeof RECEIPT_PAPERS)[number];
export const DEFAULT_RECEIPT_FOOTER = 'Gracias por tu compra.';

export interface ReceiptSettings {
  legalName: string;
  taxId: string;
  phone: string | null;
  footer: string | null;
  paper: ReceiptPaper;
}

function clean(value: unknown, max: number, label: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string')
    throw new BadRequestException(`${label} no es válido.`);
  // eslint-disable-next-line no-control-regex -- line breaks and control characters become one space
  const text = value.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim();
  if (text.length > max)
    throw new BadRequestException(`${label}: hasta ${max} letras.`);
  return text || null;
}

export function legalNameInput(value: unknown): string {
  const name = clean(value, 150, 'La razón social');
  if (!name || name.length < 2)
    throw new BadRequestException('Escribe la razón social.');
  return name;
}

export function taxIdInput(value: unknown): string {
  const id = typeof value === 'string' ? value.replace(/[\s.-]/g, '') : '';
  if (!id) throw new BadRequestException('Escribe el NIT.');
  if (!/^\d{5,15}$/.test(id))
    throw new BadRequestException('El NIT lleva solo números, de 5 a 15.');
  return id;
}

export function receiptSettingsInput(
  input: Record<string, unknown> | undefined,
): ReceiptSettings {
  const phone = clean(input?.phone, 30, 'El teléfono');
  if (phone && !/^[\d+() -]{6,30}$/.test(phone))
    throw new BadRequestException('Escribe un teléfono válido.');
  const paper = RECEIPT_PAPERS.find((p) => p === input?.paper);
  if (!paper) throw new BadRequestException('Elige el formato para imprimir.');
  return {
    legalName: legalNameInput(input?.legalName),
    taxId: taxIdInput(input?.taxId),
    phone,
    footer: clean(input?.footer, 120, 'El mensaje al pie'),
    paper,
  };
}

export function receiptCustomerInput(
  input: Record<string, unknown> | undefined,
) {
  const document = clean(input?.customerDocument, 20, 'El CI o NIT');
  if (document && !/^[0-9A-Za-z -]{4,20}$/.test(document))
    throw new BadRequestException('Escribe un CI o NIT válido.');
  return {
    name: clean(input?.customerName, 120, 'El nombre'),
    document,
  };
}

const UNITS =
  'cero un dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiún veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho veintinueve'.split(
    ' ',
  );
const TENS =
  '. . . treinta cuarenta cincuenta sesenta setenta ochenta noventa'.split(' ');
const HUNDREDS =
  '. ciento doscientos trescientos cuatrocientos quinientos seiscientos setecientos ochocientos novecientos'.split(
    ' ',
  );

function belowThousand(n: number): string {
  if (n === 100) return 'cien';
  const rest = n % 100;
  const tens =
    rest < 30
      ? UNITS[rest]
      : TENS[Math.floor(rest / 10)] +
        (rest % 10 ? ` y ${UNITS[rest % 10]}` : '');
  if (n < 100) return tens;
  return HUNDREDS[Math.floor(n / 100)] + (rest ? ` ${tens}` : '');
}

function words(n: number): string {
  if (n < 1000) return belowThousand(n);
  if (n < 1_000_000) {
    const thousands = Math.floor(n / 1000);
    const rest = n % 1000;
    return (
      (thousands === 1 ? 'mil' : `${belowThousand(thousands)} mil`) +
      (rest ? ` ${belowThousand(rest)}` : '')
    );
  }
  const millions = Math.floor(n / 1_000_000);
  const rest = n % 1_000_000;
  return (
    (millions === 1 ? 'un millón' : `${words(millions)} millones`) +
    (rest ? ` ${words(rest)}` : '')
  );
}

/** «Ciento cuarenta y cinco 50/100 bolivianos». */
export function amountInWords(amount: number): string {
  const cents = Math.round(amount * 100);
  const text = words(Math.floor(cents / 100));
  return `${text[0].toUpperCase()}${text.slice(1)} ${String(cents % 100).padStart(2, '0')}/100 bolivianos`;
}

export const receiptNumber = (n: number) => String(n).padStart(6, '0');
