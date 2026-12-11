import { Injectable, Logger } from '@nestjs/common';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Transactional email. Sends through Resend's HTTP API when MAIL_RESEND_API_KEY and MAIL_FROM are
 * set (for example MAIL_FROM="FastPay <hola@fastpay.com.bo>"); otherwise it sends nothing and says so.
 */
@Injectable()
export class Mailer {
  private readonly logger = new Logger(Mailer.name);

  get configured() {
    return !!process.env.MAIL_RESEND_API_KEY && !!process.env.MAIL_FROM;
  }

  async send(mail: Mail): Promise<boolean> {
    if (!this.configured) return false;
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.MAIL_RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: process.env.MAIL_FROM, ...mail }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      this.logger.error(`mail not sent: HTTP ${res.status}`);
      return false;
    }
    return true;
  }
}
