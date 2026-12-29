import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  bolivianMobile,
  codeHash,
  emailAddress,
  maskPhone,
  newCode,
  sameHash,
  sendWait,
} from './phone-code';
import { PhoneCodeSender } from './phone-code-sender';
import { Mailer } from '../signup/mailer';
import { signupProfile } from './signup-profile';
import { TERMS_DRAFT, TERMS_VERSION } from './terms';

const KEY = 'k'.repeat(32);

describe('phone code', () => {
  it('accepts only Bolivian mobiles, in their usual forms', () => {
    for (const value of [
      '71234567',
      '7 123 4567',
      '+591 71234567',
      '0059171234567',
      '59171234567',
    ])
      expect(bolivianMobile(value)).toBe('71234567');
    for (const value of [
      '41234567',
      '7123456',
      '712345678',
      '+5491171234567',
      'abc',
      '',
      null,
      71234567,
      '٧1234567',
    ])
      expect(bolivianMobile(value)).toBeNull();
  });

  it('is six digits and is never shown whole with its phone', () => {
    for (let i = 0; i < 200; i++) expect(newCode()).toMatch(/^\d{6}$/);
    expect(maskPhone('71234567')).toBe('•••• 4567');
  });

  it('ties the hash to the key, the code, the phone and the purpose', () => {
    const input = {
      id: randomUUID(),
      phone: '71234567',
      purpose: 'LOGIN' as const,
      code: '123456',
    };
    const hash = codeHash(KEY, input);
    expect(sameHash(hash, codeHash(KEY, input))).toBe(true);
    for (const other of [
      codeHash('x'.repeat(32), input),
      codeHash(KEY, { ...input, code: '123457' }),
      codeHash(KEY, { ...input, phone: '71234568' }),
      codeHash(KEY, { ...input, purpose: 'DELETE_ACCOUNT' }),
      codeHash(KEY, { ...input, id: randomUUID() }),
      codeHash(KEY, { ...input, email: 'ana@correo.com' }),
      '',
    ])
      expect(sameHash(hash, other)).toBe(false);
    // An emailed code only works for the address it went to.
    const emailed = codeHash(KEY, { ...input, email: 'ana@correo.com' });
    expect(
      sameHash(emailed, codeHash(KEY, { ...input, email: 'otra@correo.com' })),
    ).toBe(false);
  });

  it('reads an email address in lower case, or nothing', () => {
    expect(emailAddress('  Ana.Perez@Correo.COM ')).toBe(
      'ana.perez@correo.com',
    );
    for (const bad of [
      '',
      'ana',
      'ana@correo',
      'a b@correo.com',
      '<a>@x.com',
      7,
      null,
    ])
      expect(emailAddress(bad)).toBeNull();
    expect(emailAddress(`${'a'.repeat(250)}@x.com`)).toBeNull();
  });

  it('waits 60 seconds between codes and stops at the hourly and daily limits', () => {
    const wait = (phone: number[], live: number | null, ip: number[] = []) =>
      sendWait({ phone, ip, live });
    expect(wait([], null)).toEqual({ seconds: 0, reason: null });
    expect(wait([22], 22)).toEqual({ seconds: 38, reason: 'COOLDOWN' });
    expect(wait([60], 60).reason).toBeNull();
    // The last code was used: the buyer may ask for another one at once.
    expect(wait([22], null).reason).toBeNull();
    expect(wait([100, 600, 1200, 1800, 2400], null)).toEqual({
      seconds: 1200,
      reason: 'LIMIT',
    });
    const ten = Array.from({ length: 10 }, (_, i) => 4000 + i * 1000);
    expect(wait(ten, null)).toEqual({
      seconds: 86400 - 13000,
      reason: 'LIMIT',
    });
    expect(
      wait(
        [],
        null,
        Array.from({ length: 30 }, () => 10),
      ).reason,
    ).toBe('LIMIT');
  });
});

describe('terms', () => {
  it('are the same version and state as on the web', () => {
    const legal = readFileSync(
      join(__dirname, '../../../customer/lib/legal.ts'),
      'utf8',
    );
    expect(/version: "([^"]+)"/.exec(legal)?.[1]).toBe(TERMS_VERSION);
    expect(/draft: (true|false)/.exec(legal)?.[1]).toBe(String(TERMS_DRAFT));
  });
});

describe('code provider', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });
  const start = (vars: Record<string, string>) => {
    process.env = {
      ...saved,
      NODE_ENV: 'test',
      FLASH_DEPLOYMENT: '',
      CUSTOMER_CODE_SECRET: KEY,
      ...vars,
    };
    new PhoneCodeSender(new Mailer()).onModuleInit();
  };

  it('never starts production with the simulator', () => {
    expect(() =>
      start({ CUSTOMER_CODE_PROVIDER: 'simulated', NODE_ENV: 'production' }),
    ).toThrow(/production/);
    expect(() =>
      start({
        CUSTOMER_CODE_PROVIDER: 'simulated',
        NODE_ENV: 'production',
        FLASH_DEPLOYMENT: 'staging',
      }),
    ).not.toThrow();
  });

  it('never asks real buyers to accept draft terms', () => {
    const whatsapp = {
      CUSTOMER_CODE_PROVIDER: 'whatsapp',
      WHATSAPP_PHONE_NUMBER_ID: '1',
      WHATSAPP_ACCESS_TOKEN: 't',
      WHATSAPP_CODE_TEMPLATE: 'codigo',
      NODE_ENV: 'production',
    };
    if (TERMS_DRAFT) expect(() => start(whatsapp)).toThrow(/draft/);
    else expect(() => start(whatsapp)).not.toThrow();
    expect(() =>
      start({ ...whatsapp, FLASH_DEPLOYMENT: 'staging' }),
    ).not.toThrow();
  });

  it('is off by default and needs its key and credentials when on', () => {
    expect(() =>
      start({ CUSTOMER_CODE_PROVIDER: '', CUSTOMER_CODE_SECRET: '' }),
    ).not.toThrow();
    expect(new PhoneCodeSender(new Mailer()).channels()).toEqual([]);
    expect(() =>
      start({
        CUSTOMER_CODE_PROVIDER: 'simulated',
        CUSTOMER_CODE_SECRET: 'short',
      }),
    ).toThrow(/CUSTOMER_CODE_SECRET/);
    expect(() => start({ CUSTOMER_CODE_PROVIDER: 'whatsapp' })).toThrow(
      /WHATSAPP_PHONE_NUMBER_ID/,
    );
    expect(() => start({ CUSTOMER_CODE_PROVIDER: 'other' })).toThrow(/must be/);
  });

  it('sends the code twice in the template and hides a failure behind false', async () => {
    start({
      CUSTOMER_CODE_PROVIDER: 'whatsapp',
      WHATSAPP_PHONE_NUMBER_ID: '1',
      WHATSAPP_ACCESS_TOKEN: 't',
      WHATSAPP_CODE_TEMPLATE: 'codigo',
    });
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('{}'))
      .mockResolvedValueOnce(new Response('71234567', { status: 400 }));
    const sender = new PhoneCodeSender(new Mailer());
    expect(await sender.send('WHATSAPP', '71234567', '004211')).toBe(true);
    const body = JSON.parse(fetchMock.mock.calls[0][1]?.body as string) as {
      to: string;
    };
    expect(body.to).toBe('59171234567');
    expect(JSON.stringify(body).match(/004211/g)).toHaveLength(2);
    expect(await sender.send('WHATSAPP', '71234567', '004211')).toBe(false);
    expect(await sender.send('SMS', '71234567', '004211')).toBe(false);
    fetchMock.mockRestore();
  });

  const twilio = {
    CUSTOMER_CODE_PROVIDER: 'sms',
    TWILIO_ACCOUNT_SID: `AC${'0'.repeat(32)}`,
    TWILIO_AUTH_TOKEN: 'token',
    TWILIO_MESSAGING_SERVICE_SID: `MG${'1'.repeat(32)}`,
  };

  it('offers one channel: SMS with Twilio or the simulator, WhatsApp only when chosen', () => {
    start({ CUSTOMER_CODE_PROVIDER: 'simulated' });
    expect(new PhoneCodeSender(new Mailer()).channels()).toEqual(['SMS']);
    start(twilio);
    expect(new PhoneCodeSender(new Mailer()).channels()).toEqual(['SMS']);
    start({
      CUSTOMER_CODE_PROVIDER: 'whatsapp',
      WHATSAPP_PHONE_NUMBER_ID: '1',
      WHATSAPP_ACCESS_TOKEN: 't',
      WHATSAPP_CODE_TEMPLATE: 'codigo',
    });
    expect(new PhoneCodeSender(new Mailer()).channels()).toEqual(['WHATSAPP']);
  });

  it('needs the Twilio account, token and a sender', () => {
    expect(() => start({ ...twilio, TWILIO_ACCOUNT_SID: 'x' })).toThrow(
      /TWILIO_ACCOUNT_SID/,
    );
    expect(() => start({ ...twilio, TWILIO_AUTH_TOKEN: '' })).toThrow(
      /TWILIO_AUTH_TOKEN/,
    );
    expect(() =>
      start({ ...twilio, TWILIO_MESSAGING_SERVICE_SID: '' }),
    ).toThrow(/TWILIO_FROM/);
    expect(() =>
      start({
        ...twilio,
        TWILIO_MESSAGING_SERVICE_SID: '',
        TWILIO_FROM: '+15550001111',
      }),
    ).not.toThrow();
  });

  it('sends the SMS to +591 with FastPay named and logs no phone number', async () => {
    start(twilio);
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('{}', { status: 201 }))
      .mockResolvedValueOnce(
        new Response('{"code":21211,"message":"+59171234567 is invalid"}', {
          status: 400,
        }),
      );
    const logged = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const sender = new PhoneCodeSender(new Mailer());
    expect(await sender.send('SMS', '71234567', '004211')).toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url as string).toContain(
      `/Accounts/AC${'0'.repeat(32)}/Messages.json`,
    );
    const form = new URLSearchParams(init?.body as string);
    expect(form.get('To')).toBe('+59171234567');
    expect(form.get('MessagingServiceSid')).toBe(
      twilio.TWILIO_MESSAGING_SERVICE_SID,
    );
    const body = form.get('Body') ?? '';
    expect(body).toMatch(/^Tu codigo de FastPay es 004211\./);
    // One SMS segment: GSM-7 basic characters only, at most 160.
    expect(body).toMatch(/^[A-Za-z0-9 .,:!?()-]+$/);
    expect(body.length).toBeLessThanOrEqual(160);
    expect(await sender.send('SMS', '71234567', '004211')).toBe(false);
    expect(await sender.send('WHATSAPP', '71234567', '004211')).toBe(false);
    expect(JSON.stringify(logged.mock.calls)).toContain('21211');
    expect(JSON.stringify(logged.mock.calls)).not.toContain('71234567');
    expect(await sender.send('WHATSAPP', '71234567', '004211')).toBe(false);
    fetchMock.mockRestore();
    logged.mockRestore();
  });

  const mail = {
    CUSTOMER_CODE_PROVIDER: 'sms',
    TWILIO_ACCOUNT_SID: `AC${'0'.repeat(32)}`,
    TWILIO_AUTH_TOKEN: 'token',
    TWILIO_FROM: '+15550001111',
    MAIL_RESEND_API_KEY: 're_test',
    MAIL_FROM: 'FastPay <hola@fastpay.com.bo>',
  };

  it('the phone gets the first code by SMS, and later codes go by email when the mail is set up', () => {
    start(mail);
    const sender = new PhoneCodeSender(new Mailer());
    expect(sender.channels()).toEqual(['SMS']);
    expect(sender.emailCodes).toBe(true);
    start({ ...mail, MAIL_RESEND_API_KEY: '' });
    expect(new PhoneCodeSender(new Mailer()).emailCodes).toBe(false);
    start({ CUSTOMER_CODE_PROVIDER: 'simulated' });
    expect(new PhoneCodeSender(new Mailer()).emailCodes).toBe(true);
    start({ CUSTOMER_CODE_PROVIDER: '' });
    expect(new PhoneCodeSender(new Mailer()).emailCodes).toBe(false);
    // The modes of the email-only flow are gone.
    expect(() => start({ CUSTOMER_CODE_PROVIDER: 'email' })).toThrow(
      /CUSTOMER_CODE_PROVIDER/,
    );
  });

  it('emails the code to the address given and logs no address', async () => {
    start(mail);
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('{}'))
      .mockRejectedValueOnce(new TypeError('ana@correo.com unreachable'));
    const logged = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const sender = new PhoneCodeSender(new Mailer());
    expect(
      await sender.send('EMAIL', '71234567', '004211', 'ana@correo.com'),
    ).toBe(true);
    const sent = JSON.parse(fetchMock.mock.calls[0][1]?.body as string) as {
      to: string;
      subject: string;
      text: string;
    };
    expect(sent.to).toBe('ana@correo.com');
    expect(sent.subject).toContain('004211');
    expect(sent.text).toContain('nunca te lo pide');
    expect(
      await sender.send('EMAIL', '71234567', '004211', 'ana@correo.com'),
    ).toBe(false);
    expect(JSON.stringify(logged.mock.calls)).not.toContain('ana@correo.com');
    // Without an address, or by a channel that is not on, nothing goes out.
    expect(await sender.send('EMAIL', '71234567', '004211', null)).toBe(false);
    expect(await sender.send('WHATSAPP', '71234567', '004211')).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockRestore();
    logged.mockRestore();
  });
});

describe('signup profile', () => {
  const ok = {
    firstName: ' Ana  María ',
    lastName: 'Gutiérrez',
    acceptTerms: true,
    termsVersion: TERMS_VERSION,
  };
  it('cleans the names and leaves the email and promotions optional', () => {
    expect(signupProfile(ok)).toEqual({
      firstName: 'Ana María',
      lastName: 'Gutiérrez',
      email: null,
      marketing: false,
    });
    expect(
      signupProfile({ ...ok, email: ' Ana@Correo.com ', marketing: true }),
    ).toMatchObject({ email: 'ana@correo.com', marketing: true });
  });
  it('refuses missing data, a half email and terms not accepted or out of date', () => {
    for (const bad of [
      undefined,
      { ...ok, firstName: ' ' },
      { ...ok, lastName: '123' },
      { ...ok, firstName: '<b>a' },
      { ...ok, firstName: 'a'.repeat(61) },
      { ...ok, email: 'ana@gmail' },
      { ...ok, acceptTerms: 'true' },
      { ...ok, termsVersion: '2020-01-01' },
    ])
      expect(() => signupProfile(bad)).toThrow();
  });
});
