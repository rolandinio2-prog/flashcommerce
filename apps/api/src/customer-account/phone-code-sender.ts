import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import type { CodeChannel } from './phone-code';
import { TERMS_DRAFT } from './terms';

type Mode = 'off' | 'simulated' | 'sms' | 'whatsapp';
const MODES = ['', 'simulated', 'sms', 'whatsapp'];

const env = (name: string) => (process.env[name] ?? '').trim();
const dailyCap = (name: string, fallback: number) => {
  const value = Number(env(name) || fallback);
  return Number.isInteger(value) && value >= 0 ? value : fallback;
};

/**
 * Sends the sign-in code (design/auth/PLAN.md, stage 3). CUSTOMER_CODE_PROVIDER decides:
 * - unset: signing in with a phone is off and the store keeps its PIN;
 * - `simulated`: nothing is sent and the screen shows the code, offered as an SMS. Local and staging only;
 * - `sms`: Twilio's Messaging API (user decision, 2026-12-16: the code goes by SMS);
 * - `whatsapp`: Meta's Cloud API, with the approved authentication template. Kept, off, for later.
 * Only one channel is offered at a time.
 */
@Injectable()
export class PhoneCodeSender implements OnModuleInit {
  private readonly logger = new Logger(PhoneCodeSender.name);

  onModuleInit() {
    const mode = env('CUSTOMER_CODE_PROVIDER').toLowerCase();
    if (!MODES.includes(mode))
      throw new Error(
        'CUSTOMER_CODE_PROVIDER must be empty, simulated, sms or whatsapp',
      );
    if (!mode) return;
    const production =
      process.env.NODE_ENV === 'production' &&
      process.env.FLASH_DEPLOYMENT !== 'staging';
    if (production && TERMS_DRAFT && mode !== 'simulated')
      throw new Error(
        'CUSTOMER_CODE_PROVIDER cannot be on in production while the terms are a draft',
      );
    if (production && mode === 'simulated')
      throw new Error(
        'CUSTOMER_CODE_PROVIDER=simulated is not allowed in production',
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
    return [mode === 'whatsapp' ? 'WHATSAPP' : 'SMS'];
  }

  /** Codes per day. SMS costs more, so its cap is lower and it stops first. */
  cap(channel: CodeChannel): number {
    return channel === 'SMS'
      ? dailyCap('CUSTOMER_CODE_DAILY_SMS', 300)
      : dailyCap('CUSTOMER_CODE_DAILY_WHATSAPP', 1000);
  }

  async send(
    channel: CodeChannel,
    phone: string,
    code: string,
  ): Promise<boolean> {
    if (this.mode === 'simulated') return true;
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
