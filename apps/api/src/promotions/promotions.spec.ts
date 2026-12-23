import { createHmac } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PromoSender, promoText } from './promo-sender';
import {
  consentText,
  isBaja,
  promoBody,
  PromotionsService,
} from './promotions.service';
import type { StaffSessionPrincipal } from '../core/staff/staff.types';

const withEnv = async (
  vars: Record<string, string | undefined>,
  run: () => unknown,
) => {
  const before = Object.fromEntries(
    Object.keys(vars).map((k) => [k, process.env[k]]),
  );
  Object.assign(process.env, vars);
  for (const [k, v] of Object.entries(vars))
    if (v === undefined) delete process.env[k];
  try {
    await run();
  } finally {
    for (const [k, v] of Object.entries(before))
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
  }
};

describe('store promotions', () => {
  it('keeps the store text inside the template', () => {
    expect(promoBody('  2x1 en pollo entero   los martes. ')).toBe(
      '2x1 en pollo entero los martes',
    );
    expect(() => promoBody('')).toThrow(BadRequestException);
    expect(() => promoBody('x'.repeat(121))).toThrow(BadRequestException);
    expect(() => promoBody('Mira www.otra-tienda.com')).toThrow(/enlace/);
    expect(() => promoBody('Visita https://x.bo')).toThrow(/enlace/);
    expect(() => promoBody('Llama al 71234567')).toThrow(/teléfono/);
    expect(promoBody('Combo a Bs 89 hasta el 31')).toBe(
      'Combo a Bs 89 hasta el 31',
    );
  });

  it('reads BAJA only as a whole reply', () => {
    expect(isBaja('BAJA')).toBe(true);
    expect(isBaja(' baja. ')).toBe(true);
    expect(isBaja('no me des de baja')).toBe(false);
    expect(isBaja(undefined)).toBe(false);
  });

  it('writes the approved texts', () => {
    expect(consentText('Mr. Pollo')).toBe(
      'Quiero recibir promociones de Mr. Pollo por WhatsApp.',
    );
    const text = promoText({
      template: 'TEXT_PROMO',
      store: 'Mr. Pollo',
      value: '2x1 los martes',
      link: 'fastpay.com.bo/menu/mrpollo',
    });
    expect(text).toBe(
      'Mr. Pollo tiene una promoción para ti: 2x1 los martes. Míralo aquí: fastpay.com.bo/menu/mrpollo. Responde BAJA para no recibir más.',
    );
    expect(
      promoText({
        template: 'COME_BACK',
        store: 'Moda Lucía',
        value: 'Ana',
        link: 'x',
      }),
    ).toMatch(
      /^Hola Ana, en Moda Lucía .*Responde BAJA para no recibir más\.$/,
    );
  });

  it('refuses a simulated sender in production and needs every Meta key', async () => {
    await withEnv(
      {
        PROMO_WHATSAPP_PROVIDER: 'simulated',
        NODE_ENV: 'production',
        FLASH_DEPLOYMENT: undefined,
      },
      () => {
        expect(() => new PromoSender().onModuleInit()).toThrow(
          /not allowed in production/,
        );
      },
    );
    await withEnv(
      {
        PROMO_WHATSAPP_PROVIDER: 'meta',
        NODE_ENV: 'test',
        PROMO_WHATSAPP_ACCESS_TOKEN: undefined,
      },
      () => {
        expect(() => new PromoSender().onModuleInit()).toThrow(/is required/);
      },
    );
    await withEnv({ PROMO_WHATSAPP_PROVIDER: 'sms' }, () => {
      expect(() => new PromoSender().onModuleInit()).toThrow(/must be empty/);
    });
  });

  it('simulates failures for numbers ending in 0000', async () => {
    await withEnv({ PROMO_WHATSAPP_PROVIDER: 'simulated' }, async () => {
      const sender = new PromoSender();
      const msg = {
        template: 'TEXT_PROMO' as const,
        store: 'S',
        value: 'v',
        link: 'l',
      };
      expect(await sender.send({ ...msg, phone: '71230000' })).toEqual({
        ok: false,
        error: 'NOT_ON_WHATSAPP',
      });
      expect(await sender.send({ ...msg, phone: '71234567' })).toMatchObject({
        ok: true,
      });
    });
  });

  it('checks the webhook signature and verify token in constant time', async () => {
    await withEnv(
      {
        PROMO_WHATSAPP_PROVIDER: 'meta',
        PROMO_WHATSAPP_APP_SECRET: 'secret',
        PROMO_WHATSAPP_VERIFY_TOKEN: 'verify-me',
      },
      () => {
        const sender = new PromoSender();
        const body = Buffer.from('{"entry":[]}');
        const good = `sha256=${createHmac('sha256', 'secret').update(body).digest('hex')}`;
        expect(sender.validSignature(body, good)).toBe(true);
        expect(sender.validSignature(body, 'sha256=00')).toBe(false);
        expect(sender.validSignature(undefined, good)).toBe(false);
        expect(sender.verifyToken('verify-me')).toBe(true);
        expect(sender.verifyToken('nope')).toBe(false);
      },
    );
  });

  it('is off, and only for the owner and manager', async () => {
    const query = jest.fn();
    const principal = (role: StaffSessionPrincipal['role']) =>
      ({
        role,
        passwordChangeRequired: false,
        tenantId: 't',
      }) as StaffSessionPrincipal;
    await withEnv({ PROMO_WHATSAPP_PROVIDER: undefined }, async () => {
      const service = new PromotionsService(
        { query } as never,
        new PromoSender(),
      );
      await expect(service.overview(principal('ADMIN'))).rejects.toThrow(
        NotFoundException,
      );
      await service.consentFromOrder('00000000-0000-0000-0000-000000000000');
    });
    await withEnv({ PROMO_WHATSAPP_PROVIDER: 'simulated' }, async () => {
      const service = new PromotionsService(
        { query } as never,
        new PromoSender(),
      );
      await expect(service.overview(principal('CASHIER'))).rejects.toThrow(
        ForbiddenException,
      );
    });
    expect(query).not.toHaveBeenCalled();
  });
});
