import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import type { CodeChannel } from './phone-code';
import { TERMS_DRAFT } from './terms';

type Mode = 'off' | 'simulated' | 'whatsapp';

const env = (name: string) => (process.env[name] ?? '').trim();
const dailyCap = (name: string, fallback: number) => {
  const value = Number(env(name) || fallback);
  return Number.isInteger(value) && value >= 0 ? value : fallback;
};

/**
 * Sends the sign-in code (design/auth/PLAN.md, stage 3). CUSTOMER_CODE_PROVIDER decides:
 * - unset: signing in with a phone is off and the store keeps its PIN;
 * - `simulated`: nothing is sent and the screen shows the code. Local and staging only;
 * - `whatsapp`: Meta's Cloud API, with the approved authentication template.
 */
@Injectable()
export class PhoneCodeSender implements OnModuleInit {
  private readonly logger = new Logger(PhoneCodeSender.name);

  onModuleInit() {
    const mode = env('CUSTOMER_CODE_PROVIDER').toLowerCase();
    if (!['', 'simulated', 'whatsapp'].includes(mode))
      throw new Error(
        'CUSTOMER_CODE_PROVIDER must be empty, simulated or whatsapp',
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
  }

  get mode(): Mode {
    const mode = env('CUSTOMER_CODE_PROVIDER').toLowerCase();
    return mode === 'simulated' || mode === 'whatsapp' ? mode : 'off';
  }

  get secret(): string {
    return env('CUSTOMER_CODE_SECRET');
  }

  /** The SMS company is still to be chosen: until then only the simulator offers that channel. */
  channels(): CodeChannel[] {
    if (this.mode === 'off') return [];
    return this.mode === 'simulated' ? ['WHATSAPP', 'SMS'] : ['WHATSAPP'];
  }

  /** Codes per day. SMS costs more, so its cap is lower and it stops first. */
  cap(channel: CodeChannel): number {
    return channel === 'SMS'
      ? dailyCap('CUSTOMER_CODE_DAILY_SMS', 100)
      : dailyCap('CUSTOMER_CODE_DAILY_WHATSAPP', 1000);
  }

  async send(
    channel: CodeChannel,
    phone: string,
    code: string,
  ): Promise<boolean> {
    if (this.mode === 'simulated') return true;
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
}
