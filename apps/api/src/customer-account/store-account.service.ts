import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';

import { recoveryPhoneAliases } from '../commerce/order/recovery-access';
import { DatabaseService } from '../core/database/database.service';
import type { CustomerSession } from './customer-session.service';

/**
 * Orders, lives and auctions work with one account per store (customer_accounts). This joins those accounts
 * to the FastPay customer and opens the store's session, so the buyer signs in once for every store.
 */
@Injectable()
export class StoreAccountService {
  constructor(private readonly database: DatabaseService) {}

  /**
   * The customer has just proven the phone: every store account with it becomes theirs. Whoever created one
   * with a PIN may not have owned the number, so the PIN and all its sessions end here.
   */
  async claim(client: PoolClient, customerId: string, tenantId?: string) {
    const customer = await client.query<{
      phone: string;
      name: string;
      verified: boolean;
    }>(
      `select phone_normalized as phone, first_name || ' ' || last_name as name,
              phone_verified_at is not null as verified
         from public.fastpay_customers where id=$1::uuid and status='ACTIVE'`,
      [customerId],
    );
    const { phone, name, verified } = customer.rows[0];
    // Signed up with an emailed code, nobody proved the phone: it must not take over that number's PIN
    // accounts and their orders. Those keep their PIN.
    if (!verified) return;
    const found = await client.query<{ id: string; tenant_id: string }>(
      `select id::text, tenant_id::text from public.customer_accounts
        where phone_normalized=any($1::text[]) and status='ACTIVE'
          and fastpay_customer_id is distinct from $2::uuid and ($3::uuid is null or tenant_id=$3::uuid)
        order by tenant_id, length(phone_normalized), id for update`,
      [recoveryPhoneAliases(phone), customerId, tenantId ?? null],
    );
    if (!found.rows.length) return;
    const ids = found.rows.map((row) => row.id);
    await client.query(
      'update public.customer_sessions set revoked_at=now() where customer_account_id=any($1::uuid[]) and revoked_at is null',
      [ids],
    );
    await client.query(
      `update public.customer_accounts set pin_hash=null, failed_attempts=0, locked_until=null, fastpay_customer_id=null
        where id=any($1::uuid[])`,
      [ids],
    );
    // An old store can hold the same number written in two ways: one account per store is linked.
    const first = found.rows.filter(
      (row, index) => found.rows[index - 1]?.tenant_id !== row.tenant_id,
    );
    await client.query(
      `update public.customer_accounts a set fastpay_customer_id=$2::uuid, full_name=$3
        where a.id=any($1::uuid[]) and not exists (
          select 1 from public.customer_accounts o where o.tenant_id=a.tenant_id and o.fastpay_customer_id=$2::uuid)`,
      [first.map((row) => row.id), customerId, name],
    );
  }

  /** Opens the store's session for a signed-in customer; null when that store blocked the account. */
  async open(
    { customerId, sessionId }: CustomerSession,
    tenantCode: string,
  ): Promise<string | null> {
    return this.database.withTransaction(async (client) => {
      const tenant = await client.query<{ id: string }>(
        "select id::text from public.tenants where code=$1 and status='ACTIVE'",
        [tenantCode],
      );
      const tenantId = tenant.rows[0]?.id;
      if (!tenantId) return null;
      // Two requests of the same page must not create the account twice.
      await client.query(
        'select pg_advisory_xact_lock(hashtextextended($1, 0))',
        [`store-account:${tenantId}:${customerId}`],
      );
      // While the account is being deleted, wait: nothing of it may be written again.
      const active = await client.query(
        "select 1 from public.fastpay_customers where id=$1::uuid and status='ACTIVE' for share",
        [customerId],
      );
      if (!active.rows.length) return null;
      await this.claim(client, customerId, tenantId);
      await client.query(
        `insert into public.customer_accounts (tenant_id, phone_normalized, full_name, fastpay_customer_id)
         select $1::uuid, c.phone_normalized, c.first_name || ' ' || c.last_name, c.id
           from public.fastpay_customers c where c.id=$2::uuid and c.status='ACTIVE' and not exists (
             select 1 from public.customer_accounts a where a.tenant_id=$1::uuid
              and (a.fastpay_customer_id=c.id
                or a.phone_normalized in (c.phone_normalized, '591' || c.phone_normalized, '00591' || c.phone_normalized)))
         on conflict (tenant_id, phone_normalized) do nothing`,
        [tenantId, customerId],
      );
      const token = randomBytes(32).toString('base64url');
      const opened = await client.query(
        `insert into public.customer_sessions (tenant_id, customer_account_id, token_hash, expires_at, fastpay_session_id)
         select a.tenant_id, a.id, $3, s.expires_at, s.id
           from public.customer_accounts a
           join public.fastpay_customer_sessions s on s.id=$4::uuid and s.customer_id=a.fastpay_customer_id
            and s.revoked_at is null and s.expires_at>now()
          where a.tenant_id=$1::uuid and a.fastpay_customer_id=$2::uuid and a.status='ACTIVE'
            -- If that session is being closed right now, wait: this one must not outlive it.
            for share of s
         returning id`,
        [
          tenantId,
          customerId,
          createHash('sha256').update(token, 'utf8').digest('hex'),
          sessionId,
        ],
      );
      return opened.rows.length ? token : null;
    });
  }
}
