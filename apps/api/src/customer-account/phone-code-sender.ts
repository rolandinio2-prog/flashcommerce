import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { Mailer } from '../signup/mailer';
import type { CodeChannel } from './phone-code';
import { TERMS_DRAFT } from './terms';

type Mode =
  'off' | 'simulated' | 'simulated-email' | 'sms' | 'whatsapp' | 'email';
const MODES = ['', 'simulated', 'simulated-email', 'sms', 'whatsapp', 'email'];

const env = (name: string) => (process.env[name] ?? '').trim();
const dailyCap = (name: string, fallback: number) => {
  const value = Number(env(name) || fallback);
  return Number.isInteger(value) && value >= 0 ? value : fallback;
};

/**
 * Sends the sign-in code (design/auth/PLAN.md, stage 3). CUSTOMER_CODE_PROVIDER decides:
 * - unset: signing in with a phone is off and the store keeps its PIN;
 * - `simulated` / `simulated-email`: nothing is sent and the screen shows the code, offered as an SMS or as an
 *   email. Local and staging only;
 * - `sms`: Twilio's Messaging API (user decision, 2026-12-16). Kept as the fallback: it costs about US$0.22;
 * - `whatsapp`: Meta's Cloud API, with the approved authentication template. Kept, off, for later;
 * - `email`: the Mailer sends it (user decision, 2026-12-22). It proves the email, not the phone.
 * Only one channel is offered at a time.
 */
@Injectable()
export class PhoneCodeSender implements OnModuleInit {
  private readonly logger = new Logger(PhoneCodeSender.name);

  constructor(private readonly mailer: Mailer) {}

  onModuleInit() {
    const mode = env('CUSTOMER_CODE_PROVIDER').toLowerCase();
    if (!MODES.includes(mode))
      throw new Error(
        'CUSTOMER_CODE_PROVIDER must be empty, simulated, simulated-email, sms, whatsapp or email',
      );
    if (!mode) return;
    const production =
      process.env.NODE_ENV === 'production' &&
      process.env.FLASH_DEPLOYMENT !== 'staging';
    const simulated = mode.startsWith('simulated');
    if (production && TERMS_DRAFT && !simulated)
      throw new Error(
        'CUSTOMER_CODE_PROVIDER cannot be on in production while the terms are a draft',
      );
    if (production && simulated)
      throw new Error(
        'A simulated CUSTOMER_CODE_PROVIDER is not allowed in production',
      );
    if (mode === 'email' && !this.mailer.configured)
      throw new Error(
        'CUSTOMER_CODE_PROVIDER=email needs MAIL_RESEND_API_KEY and MAIL_FROM',
      );
    if (env('CUSTOMER_CODE_SECRET').length < 32)
      throw new Error('CUSTOMER_CODE_SECRET needs at least 32 characters');
    if (mode === 'whatsapp')
      for (const name of [
        'WHATSAPP_PHONE_NUMBER_ID',
        'WHATSAPP_ACCESS_TOKEN',
        'WHATSAPP_CODE_TEMPLATE',
      ])
        if (!env(name)) throw new Error(`${name} is required`);
    if (mode === 'sms') {
      if (!/^AC[0-9a-f]{32}$/.test(env('TWILIO_ACCOUNT_SID')))
        throw new Error('TWILIO_ACCOUNT_SID is required (AC…)');
      if (!env('TWILIO_AUTH_TOKEN'))
        throw new Error('TWILIO_AUTH_TOKEN is required');
      if (!env('TWILIO_MESSAGING_SERVICE_SID') && !env('TWILIO_FROM'))
        throw new Error(
          'TWILIO_MESSAGING_SERVICE_SID or TWILIO_FROM is required',
        );
    }
  }

  get mode(): Mode {
    const mode = env('CUSTOMER_CODE_PROVIDER').toLowerCase();
    return MODES.includes(mode) && mode ? (mode as Mode) : 'off';
  }

  get secret(): string {
    return env('CUSTOMER_CODE_SECRET');
  }

  /** The one channel on offer, or none when signing in with a phone is off. */
  channels(): CodeChannel[] {
    const mode = this.mode;
    if (mode === 'off') return [];
    if (mode === 'email' || mode === 'simulated-email') return ['EMAIL'];
    return [mode === 'whatsapp' ? 'WHATSAPP' : 'SMS'];
  }

  get simulated(): boolean {
    return this.mode.startsWith('simulated');
  }

  /** Codes per day. SMS costs more, so its cap is lower and it stops first. */
  cap(channel: CodeChannel): number {
    if (channel === 'EMAIL') return dailyCap('CUSTOMER_CODE_DAILY_EMAIL', 2000);
    return channel === 'SMS'
      ? dailyCap('CUSTOMER_CODE_DAILY_SMS', 300)
      : dailyCap('CUSTOMER_CODE_DAILY_WHATSAPP', 1000);
  }

  async send(
    channel: CodeChannel,
    phone: string,
    code: string,
    /** Where an emailed code goes. */
    email?: string | null,
  ): Promise<boolean> {
    if (this.simulated) return true;
    if (this.mode === 'email' && channel === 'EMAIL')
      return email ? this.sendEmail(email, code) : false;
    if (this.mode === 'sms' && channel === 'SMS')
      return this.sendSms(phone, code);
    if (this.mode !== 'whatsapp' || channel !== 'WHATSAPP') return false;
    const parameters = [{ type: 'text', text: code }];
    try {
      const response = await fetch(
        `https://graph.facebook.com/${env('WHATSAPP_API_VERSION') || 'v27.0'}/${encodeURIComponent(env('WHATSAPP_PHONE_NUMBER_ID'))}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env('WHATSAPP_ACCESS_TOKEN')}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: `591${phone}`,
            type: 'template',
            template: {
              name: env('WHATSAPP_CODE_TEMPLATE'),
              language: { code: env('WHATSAPP_TEMPLATE_LANGUAGE') || 'es' },
              components: [
                { type: 'body', parameters },
                { type: 'button', sub_type: 'url', index: '0', parameters },
              ],
            },
          }),
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (response.ok) return true;
      // Only the status: Meta's error text can repeat the phone number.
      this.logger.error(`WhatsApp code not sent: HTTP ${response.status}`);
    } catch (error) {
      this.logger.error(
        `WhatsApp code not sent: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
    }
    return false;
  }

  /** The code in the subject too, so it shows in the notification without opening the email. */
  private async sendEmail(email: string, code: string): Promise<boolean> {
    const lines = [
      `Tu código de FastPay es ${code}.`,
      'Vence en 5 minutos.',
      'No lo compartas con nadie: FastPay nunca te lo pide por llamada ni por chat.',
      'Si no pediste este código, ignora este correo.',
    ];
    try {
      if (
        await this.mailer.send({
          to: email,
          subject: `${code} es tu código de FastPay`,
          text: lines.join('\n\n'),
          html: `<p>Tu código de FastPay es</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p>${lines
            .slice(1)
            .map((line) => `<p>${line}</p>`)
            .join('')}`,
        })
      )
        return true;
    } catch (error) {
      // Only the kind of error: its text could repeat the address.
      this.logger.error(
        `Email code not sent: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
    }
    return false;
  }

  /** Twilio. The text names FastPay first: in Bolivia some carriers replace the sender name with a number. Plain GSM-7 (no accents) keeps it in one segment: one accent switches to UCS-2 and doubles the cost. */
  private async sendSms(phone: string, code: string): Promise<boolean> {
    const account = env('TWILIO_ACCOUNT_SID');
    const service = env('TWILIO_MESSAGING_SERVICE_SID');
    const form = new URLSearchParams({
      To: `+591${phone}`,
      Body: `Tu codigo de FastPay es ${code}. Vence en 5 minutos. No lo compartas con nadie.`,
      ...(service
        ? { MessagingServiceSid: service }
        : { From: env('TWILIO_FROM') }),
    });
    try {
      const response = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(account)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${Buffer.from(`${account}:${env('TWILIO_AUTH_TOKEN')}`).toString('base64')}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form,
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (response.ok) return true;
      // Only the status and Twilio's numeric code: its message can repeat the phone number.
      const answer = (await response.json().catch(() => null)) as {
        code?: unknown;
      } | null;
      const twilio =
        typeof answer?.code === 'number' ? ` (Twilio ${answer.code})` : '';
      this.logger.error(`SMS code not sent: HTTP ${response.status}${twilio}`);
    } catch (error) {
      this.logger.error(
        `SMS code not sent: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
    }
    return false;
  }
}
