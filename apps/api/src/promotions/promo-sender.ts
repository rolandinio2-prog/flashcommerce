import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';

const env = (name: string) => (process.env[name] ?? '').trim();
const MODES = ['', 'simulated', 'meta'] as const;
type Mode = (typeof MODES)[number];

export type PromoTemplate = 'TEXT_PROMO' | 'COME_BACK';
export interface PromoMessage {
  phone: string;
  template: PromoTemplate;
  store: string;
  /** TEXT_PROMO: the store's text. COME_BACK: the buyer's first name. */
  value: string;
  link: string;
}
export type SendResult =
  { ok: true; providerId: string } | { ok: false; error: string };

/** The fixed text of each template, as approved by Meta (design/crm/PLAN.md). Used for previews and the simulator. */
export function promoText(m: Omit<PromoMessage, 'phone'>): string {
  return m.template === 'TEXT_PROMO'
    ? `${m.store} tiene una promoción para ti: ${m.value}. Míralo aquí: ${m.link}. Responde BAJA para no recibir más.`
    : `Hola ${m.value}, en ${m.store} tenemos novedades desde tu última compra. Míralas aquí: ${m.link}. Responde BAJA para no recibir más.`;
}

/**
 * Sends store promotions from FastPay's promotions number (design/crm/PLAN.md, option A).
 * PROMO_WHATSAPP_PROVIDER:
 * - empty: off. Consent, Mi cuenta → Promociones and the Promociones tab are hidden.
 * - `simulated`: nothing leaves the server; staging and local only. Numbers ending in 0000 fail.
 * - `meta`: Meta's Cloud API with the two approved marketing templates.
 * Never logs a phone number or the provider's error text.
 */
@Injectable()
export class PromoSender implements OnModuleInit {
  private readonly logger = new Logger(PromoSender.name);

  get mode(): Mode {
    const mode = env('PROMO_WHATSAPP_PROVIDER').toLowerCase();
    return (MODES as readonly string[]).includes(mode) ? (mode as Mode) : '';
  }

  get enabled(): boolean {
    return this.mode !== '';
  }

  onModuleInit() {
    const mode = env('PROMO_WHATSAPP_PROVIDER').toLowerCase();
    if (!(MODES as readonly string[]).includes(mode))
      throw new Error(
        'PROMO_WHATSAPP_PROVIDER must be empty, simulated or meta',
      );
    const production =
      process.env.NODE_ENV === 'production' &&
      process.env.FLASH_DEPLOYMENT !== 'staging';
    if (production && mode === 'simulated')
      throw new Error(
        'A simulated PROMO_WHATSAPP_PROVIDER is not allowed in production',
      );
    if (mode === 'meta')
      for (const name of [
        'PROMO_WHATSAPP_PHONE_NUMBER_ID',
        'PROMO_WHATSAPP_ACCESS_TOKEN',
        'PROMO_WHATSAPP_APP_SECRET',
        'PROMO_WHATSAPP_VERIFY_TOKEN',
        'PROMO_WHATSAPP_TEMPLATE_PROMO',
        'PROMO_WHATSAPP_TEMPLATE_COME_BACK',
      ])
        if (!env(name)) throw new Error(`${name} is required`);
  }

  async send(message: PromoMessage): Promise<SendResult> {
    if (this.mode === 'simulated')
      return message.phone.endsWith('0000')
        ? { ok: false, error: 'NOT_ON_WHATSAPP' }
        : { ok: true, providerId: `sim-${randomUUID()}` };
    if (this.mode !== 'meta') return { ok: false, error: 'OFF' };
    const template =
      message.template === 'TEXT_PROMO'
        ? env('PROMO_WHATSAPP_TEMPLATE_PROMO')
        : env('PROMO_WHATSAPP_TEMPLATE_COME_BACK');
    const parameters = [message.store, message.value, message.link].map(
      (text) => ({ type: 'text', text }),
    );
    if (message.template === 'COME_BACK')
      [parameters[0], parameters[1]] = [parameters[1], parameters[0]];
    try {
      const response = await fetch(
        `https://graph.facebook.com/${env('WHATSAPP_API_VERSION') || 'v27.0'}/${encodeURIComponent(env('PROMO_WHATSAPP_PHONE_NUMBER_ID'))}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env('PROMO_WHATSAPP_ACCESS_TOKEN')}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: `591${message.phone}`,
            type: 'template',
            template: {
              name: template,
              language: { code: env('WHATSAPP_TEMPLATE_LANGUAGE') || 'es' },
              components: [{ type: 'body', parameters }],
            },
          }),
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (response.ok) {
        const json = (await response.json()) as {
          messages?: { id?: unknown }[];
        };
        const id = json.messages?.[0]?.id;
        if (typeof id === 'string' && id) return { ok: true, providerId: id };
        return { ok: false, error: 'NO_ID' };
      }
      // Only the status: Meta's error text can repeat the phone number.
      this.logger.error(`Promotion not sent: HTTP ${response.status}`);
      return { ok: false, error: `HTTP_${response.status}` };
    } catch (error) {
      this.logger.error(
        `Promotion not sent: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
      return { ok: false, error: 'NETWORK' };
    }
  }

  /** Meta signs each webhook body with the app secret (X-Hub-Signature-256). */
  validSignature(
    rawBody: Buffer | undefined,
    header: string | undefined,
  ): boolean {
    if (this.mode !== 'meta' || !rawBody || !header?.startsWith('sha256='))
      return false;
    const expected = Buffer.from(
      createHmac('sha256', env('PROMO_WHATSAPP_APP_SECRET'))
        .update(rawBody)
        .digest('hex'),
    );
    const given = Buffer.from(header.slice(7));
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  verifyToken(token: unknown): boolean {
    const expected = env('PROMO_WHATSAPP_VERIFY_TOKEN');
    if (this.mode !== 'meta' || typeof token !== 'string' || !expected)
      return false;
    const a = Buffer.from(token);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
