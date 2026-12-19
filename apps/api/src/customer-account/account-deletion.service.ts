import {
  HttpStatus,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  UnauthorizedException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';

import { DatabaseService } from '../core/database/database.service';
import { Mailer } from '../signup/mailer';
import { BLOCKERS, CLEAN_ORDERS, CLEAN_REST } from './account-deletion.sql';
import type { CustomerSession } from './customer-session.service';
import { OauthProviders } from './oauth-providers';
import { accountError, PhoneCodeService } from './phone-code.service';

export type DeletionBlockerKind =
  'ORDER' | 'REFUND' | 'AUCTION' | 'RESERVATION';
interface BlockerRow {
  kind: DeletionBlockerKind;
  store: string;
  order_number: string | null;
  tracking_token: string | null;
}
type Db = Pick<PoolClient, 'query'> | DatabaseService;

const HOUR_MS = 60 * 60_000;
/** After this Apple is not asked again: the person can still remove FastPay in their Apple account. */
const REVOKE_DAYS = 30;

/** «Eliminar mi cuenta» (design/auth/PLAN.md, stage 6; Pencil fmau0, ifMWG, IVN3y, zt7BZ). */
@Injectable()
export class AccountDeletionService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(AccountDeletionService.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<void> | undefined;

  constructor(
    private readonly database: DatabaseService,
    private readonly codes: PhoneCodeService,
    private readonly providers: OauthProviders,
    private readonly mailer: Mailer,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.revokePending(), HOUR_MS);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  /** What has to end before the account can be deleted; an empty list means it can go. */
  async check({ customerId }: CustomerSession) {
    return { blockers: await this.blockers(this.database, customerId) };
  }

  /** The code goes to the account's own phone: the browser never chooses the number. */
  async sendCode({ customerId }: CustomerSession, ipKey: string) {
    if ((await this.blockers(this.database, customerId)).length)
      throw this.busy();
    const { phone } = await this.customer(this.database, customerId);
    return this.codes.send(phone, 'DELETE_ACCOUNT', ipKey);
  }

  async remove({ customerId }: CustomerSession, code: unknown) {
    const { phone } = await this.customer(this.database, customerId);
    const gone = await this.codes.verify(
      phone,
      'DELETE_ACCOUNT',
      code,
      (client) => this.erase(client, customerId, phone),
    );
    this.logger.log(`ACCOUNT_DELETED orders=${gone.orders}`);
    void this.revokePending();
    if (gone.email) void this.notify(gone.email);
    return { deleted: true };
  }

  private async erase(client: PoolClient, customerId: string, phone: string) {
    // From here nobody signs in, opens a store's session or joins a Google or Apple account to this customer.
    const customer = await this.customer(client, customerId, true);
    if (customer.phone !== phone) throw this.expired();
    // Waits for an order being placed with one of these accounts, so that the check below sees it.
    await client.query(
      'select id from public.customer_accounts where fastpay_customer_id=$1::uuid order by id for update',
      [customerId],
    );
    // Throwing undoes everything, also the use of the code.
    if ((await this.blockers(client, customerId)).length) throw this.busy();
    const orders = await client.query<{ orders: number }>(CLEAN_ORDERS, [
      customerId,
    ]);
    await client.query(
      `insert into public.fastpay_apple_revocations (client_id, refresh_token_enc)
       select $2::varchar, refresh_token_enc from public.fastpay_customer_identities
        where customer_id=$1::uuid and provider='APPLE' and refresh_token_enc is not null and $2::varchar<>''`,
      [customerId, this.providers.appleClientId],
    );
    for (const sql of CLEAN_REST) await client.query(sql, [customerId]);
    return { email: customer.email, orders: orders.rows[0]?.orders ?? 0 };
  }

  private async customer(db: Db, customerId: string, lock = false) {
    const found = await (db as DatabaseService).query<{
      phone: string;
      email: string | null;
    }>(
      `select phone_normalized as phone, email from public.fastpay_customers
        where id=$1::uuid and status='ACTIVE' ${lock ? 'for update' : ''}`,
      [customerId],
    );
    if (!found.rows[0]) throw this.expired();
    return found.rows[0];
  }

  private async blockers(db: Db, customerId: string) {
    const found = await (db as DatabaseService).query<BlockerRow>(BLOCKERS, [
      customerId,
    ]);
    return found.rows.map((row) => ({
      kind: row.kind,
      store: row.store,
      orderNumber: row.order_number,
      trackingToken: row.tracking_token,
    }));
  }

  /** Asks Apple to forget the permissions of deleted accounts; what fails waits longer each time. */
  revokePending(): Promise<void> {
    this.running ??= this.revokeDue()
      .catch((error: unknown) =>
        this.logger.error(
          `APPLE_REVOKE_FAILED: ${error instanceof Error ? error.message : 'unknown'}`,
        ),
      )
      .finally(() => {
        this.running = undefined;
      });
    return this.running;
  }

  private async revokeDue() {
    const old = await this.database.query(
      `delete from public.fastpay_apple_revocations where created_at<now()-$1*interval '1 day' returning id`,
      [REVOKE_DAYS],
    );
    if (old.rows.length)
      this.logger.error(`APPLE_REVOKE_GIVEN_UP count=${old.rows.length}`);
    // Counted before asking: two API instances do not send the same one, and a crash does not repeat it at once.
    const due = await this.database.query<{
      id: string;
      client_id: string;
      token: string;
    }>(
      `update public.fastpay_apple_revocations set attempts=attempts+1,
              next_attempt_at=now()+least(24, power(2, least(attempts, 5)))*interval '1 hour'
        where id in (select id from public.fastpay_apple_revocations where next_attempt_at<=now()
                      order by next_attempt_at limit 20 for update skip locked)
       returning id::text, client_id, refresh_token_enc as token`,
    );
    for (const row of due.rows) {
      const done = await this.providers
        .revokeApple(row.token, row.client_id)
        .catch(() => false);
      if (done)
        await this.database.query(
          'delete from public.fastpay_apple_revocations where id=$1::uuid',
          [row.id],
        );
      else this.logger.warn('APPLE_REVOKE_RETRY');
    }
  }

  private async notify(to: string) {
    const text =
      'Eliminamos tu cuenta de FastPay, como pediste. Si no fuiste tú, escríbenos a privacidad@fastpay.com.bo.';
    await this.mailer
      .send({
        to,
        subject: 'Eliminamos tu cuenta de FastPay',
        text,
        html: `<p>${text}</p>`,
      })
      .catch(() => this.logger.error('deletion notice not sent'));
  }

  private busy() {
    return accountError(
      HttpStatus.CONFLICT,
      'ACCOUNT_BUSY',
      'Todavía tienes algo en curso. Cuando termine, podrás eliminar tu cuenta.',
    );
  }

  private expired() {
    return new UnauthorizedException('Ingresa a tu cuenta para continuar.');
  }
}
