import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  contactPhone,
  contactTags,
  phoneSearch,
  StaffContactsService,
} from './staff-contacts.service';
import type { StaffSessionPrincipal } from './staff.types';

const principal = (
  role: StaffSessionPrincipal['role'],
  passwordChangeRequired = false,
) =>
  ({
    role,
    passwordChangeRequired,
    tenantId: '00000000-0000-0000-0000-000000000001',
  }) as StaffSessionPrincipal;

describe('store contacts', () => {
  it('keeps only Bolivian mobiles', () => {
    expect(contactPhone('+591 7 123 4567')).toBe('71234567');
    expect(contactPhone('0059161234567')).toBe('61234567');
    expect(contactPhone('21234567')).toBeNull();
    expect(contactPhone('00000000')).toBeNull();
    expect(contactPhone(71234567)).toBeNull();
  });

  it('cleans tags and refuses too many', () => {
    expect(contactTags([' Frecuente ', 'frecuente', 'Delivery'])).toEqual([
      'Frecuente',
      'Delivery',
    ]);
    expect(() => contactTags('Frecuente')).toThrow(BadRequestException);
    expect(() => contactTags(['x'.repeat(31)])).toThrow(BadRequestException);
    expect(() =>
      contactTags(Array.from({ length: 11 }, (_, i) => `t${i}`)),
    ).toThrow(BadRequestException);
  });

  it('searches phones only when the text is written like one', () => {
    expect(phoneSearch('7123 45')).toBe('712345');
    expect(phoneSearch('+591 71234567')).toBe('71234567');
    expect(phoneSearch('0059171234567')).toBe('71234567');
    expect(phoneSearch('Talla 7')).toBe('');
    expect(phoneSearch('Pruebamy7xfpep')).toBe('');
    expect(phoneSearch('')).toBe('');
  });

  it('is only for the owner and the manager', async () => {
    const query = jest.fn();
    const service = new StaffContactsService({ query } as never);
    await expect(service.list(principal('CASHIER'), 'ALL', '')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      service.list(principal('ADMIN', true), 'ALL', ''),
    ).rejects.toThrow(ForbiddenException);
    expect(query).not.toHaveBeenCalled();
  });

  it('scopes every query to the staff tenant', async () => {
    const query = jest
      .fn<Promise<{ rows: never[] }>, [string, unknown[]]>()
      .mockResolvedValue({ rows: [] });
    const service = new StaffContactsService({ query } as never);
    await service.list(principal('MANAGER'), 'INACTIVE_60', '50% off');
    expect(query.mock.calls[0][1][0]).toBe(
      '00000000-0000-0000-0000-000000000001',
    );
    // LIKE wildcards typed by the store are matched literally.
    expect(query.mock.calls[0][1][1]).toBe('50\\% off');
  });

  it('asks for a valid phone before writing', async () => {
    const query = jest.fn();
    const service = new StaffContactsService({ query } as never);
    await expect(
      service.create(principal('ADMIN'), {
        firstName: 'Ana',
        lastName: 'Gutiérrez',
        phone: '2123',
      }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.create(principal('ADMIN'), {
        lastName: 'Gutiérrez',
        phone: '71234567',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(query).not.toHaveBeenCalled();
  });
});
