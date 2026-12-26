import { BadRequestException } from '@nestjs/common';
import {
  amountInWords,
  receiptCustomerInput,
  receiptNumber,
  receiptSettingsInput,
} from './receipt-domain';

describe('sale receipt', () => {
  it.each([
    [0.5, 'Cero 50/100'],
    [1, 'Un 00/100'],
    [21, 'Veintiún 00/100'],
    [30, 'Treinta 00/100'],
    [100, 'Cien 00/100'],
    [101, 'Ciento un 00/100'],
    [145, 'Ciento cuarenta y cinco 00/100'],
    [252.1, 'Doscientos cincuenta y dos 10/100'],
    [1000, 'Mil 00/100'],
    [12345.5, 'Doce mil trescientos cuarenta y cinco 50/100'],
    [31031, 'Treinta y un mil treinta y un 00/100'],
    [1000000, 'Un millón 00/100'],
    [2500100.29, 'Dos millones quinientos mil cien 29/100'],
  ])('writes %p in words', (amount, text) => {
    expect(amountInWords(amount)).toBe(`${text} bolivianos`);
  });

  it('numbers with six digits', () => {
    expect(receiptNumber(1)).toBe('000001');
    expect(receiptNumber(1234567)).toBe('1234567');
  });

  const good = {
    legalName: ' Lisbeth   Rojas ',
    taxId: '102 345-6789',
    phone: '',
    footer: 'Gracias\npor tu compra.',
    paper: 'ROLL_80',
  };
  it('cleans the data of the store', () => {
    expect(receiptSettingsInput(good)).toEqual({
      legalName: 'Lisbeth Rojas',
      taxId: '1023456789',
      phone: null,
      footer: 'Gracias por tu compra.',
      paper: 'ROLL_80',
    });
  });

  it.each([
    { legalName: ' ' },
    { taxId: '' },
    { taxId: '12AB567' },
    { phone: 'llámame' },
    { paper: 'A4' },
    { footer: 'x'.repeat(121) },
  ])('refuses %p', (wrong) => {
    expect(() => receiptSettingsInput({ ...good, ...wrong })).toThrow(
      BadRequestException,
    );
  });

  it('takes the customer as optional', () => {
    expect(receiptCustomerInput(undefined)).toEqual({
      name: null,
      document: null,
    });
    expect(
      receiptCustomerInput({
        customerName: 'Ana Rojas',
        customerDocument: '6234519 SC',
      }),
    ).toEqual({ name: 'Ana Rojas', document: '6234519 SC' });
    expect(() => receiptCustomerInput({ customerDocument: '<b>' })).toThrow(
      BadRequestException,
    );
  });
});
