import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';

import { DatabaseService } from '../core/database/database.service';
import { Mailer } from '../signup/mailer';
import {
  bolivianMobile,
  emailAddress,
  CODE_LOCK_SECONDS,
  CODE_MAX_ATTEMPTS,
  CODE_RESEND_SECONDS,
  CODE_TTL_SECONDS,
  codeHash,
  maskPhone,
  newCode,
  sameHash,
  sendWait,
  type CodeChannel,
  type CodePurpose,
} from './phone-code';
import { PhoneCodeSender } from './phone-code-sender';

/** Every error says what happened and what to do; `code` tells the screen which state to show. */
export function accountError(
  status: HttpStatus,
  code: string,
  message: string,
  extra: Record<string, number> = {},
) {
  return new HttpException(
    { statusCode: status, code, message, ...extra },
    status,
  );
}

type Check<T> =
  | { kind: 'OK'; value: T }
  | { kind: 'EXPIRED' }
  | { kind: 'LOCKED'; seconds: number }
  | { kind: 'WRONG'; left: number };

@Injectable()
export class PhoneCodeService {
  private readonly logger = new Logger(PhoneCodeService.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly sender: PhoneCodeSender,
    private readonly mailer: Mailer,
  ) {}

  phone(value: unknown): string {
    const phone = bolivianMobile(value);
    if (!phone)
      throw accountError(
        HttpStatus.BAD_REQUEST,
        'PHONE_INVALID',
        'Escribe un celular de Bolivia: 8 dígitos que empiezan en 6 o 7.',
      );
    return phone;
  }

  /**
   * The answer is the same whether or not the phone has an account. By email, the code goes to the account's
   * own address when the phone has an account; `typedEmail` is only used for a phone without one.
   */
  async send(
    phone: string,
    purpose: CodePurpose,
    ipKey: string,
    asked?: CodeChannel,
    typedEmail?: unknown,
  ) {
    // The channel on offer; one asked for that is not on offer is refused.
    const channel = asked ?? this.sender.channels()[0];
    if (!channel || !this.sender.channels().includes(channel))
      throw accountError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'CHANNEL_OFF',
        'El ingreso con celular no está disponible por ahora. Puedes seguir como invitado.',
      );
    const answer = {
      channel,
      resendInSeconds: CODE_RESEND_SECONDS,
      expiresInSeconds: CODE_TTL_SECONDS,
    };
    const email =
      channel === 'EMAIL'
        ? await this.emailFor(phone, purpose, typedEmail)
        : null;
    // An account without an address cannot get an emailed code; the answer does not tell.
    if (channel === 'EMAIL' && !email) {
      this.logger.warn(`no email for the code to ${maskPhone(phone)}`);
      return answer;
    }
    const id = randomUUID();
    const code = newCode();
    await this.database.withTransaction((client) =>
      this.reserve(client, { id, phone, purpose, channel, ipKey, code, email }),
    );
    // Outside the transaction: a slow provider must not hold the lock.
    if (!(await this.sender.send(channel, phone, code, email))) {
      await this.database.query(
        'update public.fastpay_phone_codes set failed_at=now(), closed_at=now() where id=$1::uuid',
        [id],
      );
      throw accountError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'SEND_FAILED',
        'No pudimos enviar el código. Revisa tu conexión e inténtalo otra vez.',
      );
    }
    // Only the last code sent is valid.
    await this.database.query(
      `update public.fastpay_phone_codes
          set sent_at=case when id=$1::uuid then now() else sent_at end,
              closed_at=case when id=$1::uuid then closed_at else now() end
        where phone_normalized=$2 and purpose=$3 and closed_at is null
          and created_at<=(select created_at from public.fastpay_phone_codes where id=$1::uuid)`,
      [id, phone, purpose],
    );
    return { ...answer, ...(this.sender.simulated ? { testCode: code } : {}) };
  }

  /**
   * Where an emailed code goes: a phone with an account gets it at that account's address (the browser never
   * chooses it); a phone without one, at the address typed with it, which the code then proves.
   */
  private async emailFor(
    phone: string,
    purpose: CodePurpose,
    typed: unknown,
  ): Promise<string | null> {
    const asks = purpose === 'LOGIN' || purpose === 'VERIFY_PHONE';
    const given = asks ? emailAddress(typed) : null;
    // Checked before looking the phone up, so the answer is the same with or without an account.
    if (asks && !given)
      throw accountError(
        HttpStatus.BAD_REQUEST,
        'EMAIL',
        'Revisa el correo: debe ser como nombre@correo.com.',
      );
    const owner = await this.database.query<{ email: string | null }>(
      "select email from public.fastpay_customers where phone_normalized=$1 and status='ACTIVE'",
      [phone],
    );
    return owner.rows.length ? owner.rows[0].email : given;
  }

  /**
   * Checks the code and, in the same transaction that uses it up, runs `work` (opens the session). Wrong
   * attempts are committed before the error is thrown, so they always count.
   */
  async verify<T>(
    phone: string,
    purpose: CodePurpose,
    code: unknown,
    /** `email`: where the code went, when it went by email; that address is now proven. */
    work: (client: PoolClient, sent: { email: string | null }) => Promise<T>,
  ): Promise<T> {
    if (typeof code !== 'string' || !/^\d{6}$/.test(code))
      throw accountError(
        HttpStatus.BAD_REQUEST,
        'CODE_INVALID',
        'Escribe los 6 dígitos del código.',
      );
    const result = await this.database.withTransaction(
      async (client): Promise<Check<T>> => {
        const lock = await this.lockPhone(client, phone);
        if (lock.seconds) return { kind: 'LOCKED', seconds: lock.seconds };
        const found = await client.query<{
          id: string;
          code_hash: string;
          email: string | null;
        }>(
          `select id::text, code_hash, email from public.fastpay_phone_codes
            where phone_normalized=$1 and purpose=$2 and sent_at is not null and closed_at is null
              and expires_at>now() order by created_at desc limit 1`,
          [phone, purpose],
        );
        const current = found.rows[0];
        // Without a live code nothing counts as an attempt: nobody can lock a number just by knowing it.
        if (!current) return { kind: 'EXPIRED' };
        const hash = codeHash(this.sender.secret, {
          id: current.id,
          phone,
          purpose,
          code,
          email: current.email,
        });
        if (!sameHash(hash, current.code_hash)) {
          const attempts = lock.attempts + 1;
          const locked = attempts >= CODE_MAX_ATTEMPTS;
          await client.query(
            `update public.fastpay_phone_locks set failed_attempts=$2, updated_at=now(),
                    locked_until=case when $3 then now()+$4*interval '1 second' end
              where phone_normalized=$1`,
            [phone, locked ? 0 : attempts, locked, CODE_LOCK_SECONDS],
          );
          if (!locked)
            return { kind: 'WRONG', left: CODE_MAX_ATTEMPTS - attempts };
          await client.query(
            'update public.fastpay_phone_codes set closed_at=now() where phone_normalized=$1 and closed_at is null',
            [phone],
          );
          return { kind: 'LOCKED', seconds: CODE_LOCK_SECONDS };
        }
        await client.query(
          'update public.fastpay_phone_codes set closed_at=now() where id=$1::uuid',
          [current.id],
        );
        await client.query(
          'update public.fastpay_phone_locks set failed_attempts=0, locked_until=null, updated_at=now() where phone_normalized=$1',
          [phone],
        );
        return {
          kind: 'OK',
          value: await work(client, { email: current.email }),
        };
      },
    );
    if (result.kind === 'OK') return result.value;
    if (result.kind === 'LOCKED') throw this.locked(result.seconds);
    if (result.kind === 'EXPIRED')
      throw accountError(
        HttpStatus.BAD_REQUEST,
        'CODE_EXPIRED',
        'Este código ya venció. Pide uno nuevo.',
      );
    throw accountError(
      HttpStatus.BAD_REQUEST,
      'CODE_WRONG',
      `El código no coincide. ${result.left === 1 ? 'Te queda 1 intento.' : `Te quedan ${result.left} intentos.`}`,
      { attemptsLeft: result.left },
    );
  }

  private async reserve(
    client: PoolClient,
    input: {
      id: string;
      phone: string;
      purpose: CodePurpose;
      channel: CodeChannel;
      ipKey: string;
      code: string;
      email: string | null;
    },
  ) {
    // One request at a time, so that parallel ones cannot pass the limits together.
    await client.query(
      "select pg_advisory_xact_lock(hashtext('fastpay_phone_codes'))",
    );
    await client.query(
      "delete from public.fastpay_phone_codes where created_at<now()-interval '2 days'",
    );
    await client.query(
      "delete from public.fastpay_signup_tickets where created_at<now()-interval '2 days'",
    );
    await client.query(
      "delete from public.fastpay_phone_locks where updated_at<now()-interval '2 days'",
    );
    const lock = await client.query<{ seconds: string }>(
      `select ceil(extract(epoch from locked_until-now()))::text as seconds
         from public.fastpay_phone_locks where phone_normalized=$1 and locked_until>now()`,
      [input.phone],
    );
    if (lock.rows[0]) throw this.locked(Number(lock.rows[0].seconds));
    const history = await client.query<{
      phone: number[] | null;
      ip: number[] | null;
      live: number | null;
      today: string;
    }>(
      `select array_agg(age) filter (where (phone_normalized=$1 or email=$4) and failed_at is null) as phone,
              array_agg(age) filter (where ip_key=$2) as ip,
              min(age) filter (where phone_normalized=$1 and closed_at is null) as live,
              count(*) filter (where channel=$3 and failed_at is null)::text as today
         from (select *, extract(epoch from now()-created_at)::float8 as age
                 from public.fastpay_phone_codes where created_at>now()-interval '1 day') c`,
      [input.phone, input.ipKey, input.channel, input.email],
    );
    const { phone, ip, live, today } = history.rows[0];
    const wait = sendWait({ phone: phone ?? [], ip: ip ?? [], live });
    if (wait.reason) {
      if (wait.reason === 'LIMIT')
        this.logger.warn(`code limit reached for ${maskPhone(input.phone)}`);
      throw accountError(
        HttpStatus.TOO_MANY_REQUESTS,
        wait.reason === 'LIMIT' ? 'SEND_LIMIT' : 'SEND_COOLDOWN',
        wait.reason === 'LIMIT'
          ? 'Pediste varios códigos. Espera antes de pedir otro.'
          : `Puedes pedir otro código en ${wait.seconds} segundos.`,
        { retryAfterSeconds: wait.seconds },
      );
    }
    this.checkBudget(input.channel, Number(today));
    await client.query(
      `insert into public.fastpay_phone_codes (id, phone_normalized, purpose, channel, code_hash, ip_key, expires_at, email)
       values ($1::uuid,$2,$3,$4,$5,$6,now()+$7*interval '1 second',$8)`,
      [
        input.id,
        input.phone,
        input.purpose,
        input.channel,
        codeHash(this.sender.secret, input),
        input.ipKey.slice(0, 64),
        CODE_TTL_SECONDS,
        input.email,
      ],
    );
  }

  /** The daily spending cap. The operator is told at 80 % and when it is reached. */
  private checkBudget(channel: CodeChannel, today: number) {
    const cap = this.sender.cap(channel);
    if (today >= cap)
      throw accountError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'CHANNEL_OFF',
        'Por ahora no podemos enviar códigos. Puedes seguir como invitado.',
      );
    if (today + 1 !== cap && today + 1 !== Math.ceil(cap * 0.8)) return;
    const text = `Códigos de ingreso por ${channel}: ${today + 1} de ${cap} en las últimas 24 horas.${today + 1 === cap ? ' Se detuvo el envío por este canal.' : ''}`;
    this.logger.error(text);
    const to = process.env.CUSTOMER_CODE_ALERT_EMAIL?.trim();
    if (to)
      void this.mailer
        .send({
          to,
          subject: 'FastPay: límite de códigos de ingreso',
          text,
          html: `<p>${text}</p>`,
        })
        .catch(() => this.logger.error('code budget alert not sent'));
  }

  private async lockPhone(client: PoolClient, phone: string) {
    await client.query(
      'insert into public.fastpay_phone_locks (phone_normalized) values ($1) on conflict do nothing',
      [phone],
    );
    const row = await client.query<{
      failed_attempts: number;
      seconds: string;
    }>(
      `select failed_attempts, greatest(0, ceil(extract(epoch from coalesce(locked_until, now())-now())))::text as seconds
         from public.fastpay_phone_locks where phone_normalized=$1 for update`,
      [phone],
    );
    return {
      attempts: row.rows[0]?.failed_attempts ?? 0,
      seconds: Number(row.rows[0]?.seconds ?? 0),
    };
  }

  private locked(seconds: number) {
    return accountError(
      HttpStatus.TOO_MANY_REQUESTS,
      'PHONE_LOCKED',
      'Hubo demasiados intentos. Espera antes de pedir otro código.',
      { retryAfterSeconds: seconds },
    );
  }
}
