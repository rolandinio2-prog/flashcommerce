import type { Query } from './settlement-ledger';
import { lastDigits } from './settlement-rules';

const n = (v: unknown) => Number(v ?? 0);
const cents = (v: number) => Math.round(v * 100) / 100;

export type DriverRowState =
  'READY' | 'ACCOUNT_PENDING' | 'NO_ACCOUNT' | 'CASH_OWED' | 'IN_BATCH';

/** One driver in a cut: what they earned, the cash taken and what is deposited (or held). */
export interface DriverCutRow {
  driverId: string;
  driverName: string;
  tenantId: string;
  tenantName: string;
  earnings: number;
  cash: number;
  amount: number;
  /** Cash still owed after the cut (held deposits wait for it). */
  owed: number;
  account: string | null;
  state: DriverRowState;
}

/** Records earnings and, if the earnings cover it, the cash taken. */
async function insertEntry(
  c: Query,
  e: {
    tenantId: string;
    driverId: string;
    kind: 'EARNING' | 'CASH';
    amount: number;
    day: string;
    deliveryId?: string | null;
    collectionId?: string | null;
  },
) {
  const r = await c.query<{ id: string }>(
    `insert into public.driver_ledger_entries (tenant_id, driver_id, kind, amount, entry_date, delivery_id, cash_collection_id)
     values ($1::uuid,$2::uuid,$3,$4::numeric,$5::date,$6::uuid,$7::uuid) returning id::text`,
    [
      e.tenantId,
      e.driverId,
      e.kind,
      e.amount,
      e.day,
      e.deliveryId ?? null,
      e.collectionId ?? null,
    ],
  );
  await c.query(
    `insert into public.tenant_ledger_entries (tenant_id, kind, amount, sale_date, driver_entry_id)
     values ($1::uuid,$2,$3::numeric,$4::date,$5::uuid)`,
    [
      e.tenantId,
      e.kind === 'EARNING' ? 'DRIVER_PAY' : 'DRIVER_CASH',
      -e.amount,
      e.day,
      r.rows[0].id,
    ],
  );
}

/**
 * LQ4b: closes the drivers' side of a day. Run inside the cut's transaction (and when the platform
 * opens a closed day); it is idempotent. 1) Each delivery of a QR-paid order up to the cut becomes the
 * driver's earning (and the business's DRIVER_PAY). 2) Unremitted COD cash collected up to the cut is
 * taken from the driver's open earnings, whole collections oldest first, while they cover it; each one
 * is recorded as remitted («Descontado del depósito de FastPay») and credited to the business.
 */
export async function closeDriverDay(c: Query, cutDate: string) {
  const earnings = await c.query<Record<string, string>>(
    `select tenant_id::text, driver_id::text, delivery_id::text, entry_date::text, amount::text
       from public.driver_earnings_pending where entry_date <= $1::date and amount > 0
      order by completed_at`,
    [cutDate],
  );
  for (const e of earnings.rows)
    await insertEntry(c, {
      tenantId: e.tenant_id,
      driverId: e.driver_id,
      kind: 'EARNING',
      amount: n(e.amount),
      day: e.entry_date,
      deliveryId: e.delivery_id,
    });

  const cash = await c.query<Record<string, string>>(
    `select u.id::text, u.tenant_id::text, u.branch_id::text, u.driver_id::text, u.amount::text
       from public.driver_cash_unremitted u
      where u.collected_date <= $1::date
        and exists (select 1 from public.driver_ledger_entries e where e.driver_id=u.driver_id and e.payout_item_id is null)
      order by u.driver_id, u.collected_at`,
    [cutDate],
  );
  const available = new Map<string, number>();
  const blocked = new Set<string>();
  for (const x of cash.rows) {
    if (blocked.has(x.driver_id)) continue;
    if (!available.has(x.driver_id)) {
      const open = await c.query<{ s: string }>(
        'select coalesce(sum(amount),0)::text as s from public.driver_ledger_entries where driver_id=$1::uuid and payout_item_id is null',
        [x.driver_id],
      );
      available.set(x.driver_id, n(open.rows[0].s));
    }
    const left = available.get(x.driver_id)!;
    const amount = n(x.amount);
    if (amount > left) {
      blocked.add(x.driver_id);
      continue;
    }
    available.set(x.driver_id, cents(left - amount));
    const s = await c.query<{ id: string }>(
      `insert into public.delivery_cash_settlements (tenant_id, branch_id, driver_id, status, currency, expected_amount,
              received_amount, difference_amount, idempotency_key, settled_at, notes)
       values ($1::uuid,$2::uuid,$3::uuid,'SETTLED','BOB',$4::numeric,$4::numeric,0,$5,now(),'Descontado del depósito de FastPay')
       returning id::text`,
      [
        x.tenant_id,
        x.branch_id,
        x.driver_id,
        amount,
        `fastpay-deposit:${x.id}`,
      ],
    );
    await c.query(
      `insert into public.delivery_cash_settlement_items (tenant_id, branch_id, settlement_id, collection_id, driver_id, amount, currency)
       values ($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::numeric,'BOB')`,
      [x.tenant_id, x.branch_id, s.rows[0].id, x.id, x.driver_id, amount],
    );
    await insertEntry(c, {
      tenantId: x.tenant_id,
      driverId: x.driver_id,
      kind: 'CASH',
      amount: -amount,
      day: cutDate,
      collectionId: x.id,
    });
  }
}

/** Open driver balances up to the cut date, with the cash they still owe and their account state. */
export async function driverOpenRows(
  c: Query,
  cutDate: string,
): Promise<DriverCutRow[]> {
  const r = await c.query<Record<string, string | null>>(
    `select dr.id::text as driver_id, dr.display_name, t.id::text as tenant_id, t.name as tenant_name,
            coalesce(sum(e.amount) filter (where e.kind='EARNING'),0)::text as earnings,
            coalesce(-sum(e.amount) filter (where e.kind='CASH'),0)::text as cash,
            sum(e.amount)::text as amount,
            (select coalesce(sum(u.amount),0) from public.driver_cash_unremitted u
              where u.driver_id=dr.id and u.collected_date <= $1::date)::text as owed,
            a.bank, a.account_number, a.status as account_status
       from public.driver_ledger_entries e
       join public.delivery_drivers dr on dr.id=e.driver_id
       join public.tenants t on t.id=e.tenant_id
       left join public.driver_bank_accounts a on a.person_id=dr.person_id
      where e.payout_item_id is null and e.entry_date <= $1::date
      group by dr.id, dr.display_name, t.id, t.name, a.bank, a.account_number, a.status
      order by t.name, dr.display_name`,
    [cutDate],
  );
  return r.rows.map((x) => {
    const owed = n(x.owed);
    return {
      driverId: String(x.driver_id),
      driverName: String(x.display_name),
      tenantId: String(x.tenant_id),
      tenantName: String(x.tenant_name),
      earnings: n(x.earnings),
      cash: n(x.cash),
      amount: n(x.amount),
      owed,
      account:
        x.bank && x.account_number
          ? `${x.bank}, terminada en ${lastDigits(x.account_number)}`
          : null,
      state:
        owed > 0
          ? 'CASH_OWED'
          : x.account_status === 'CONFIRMED'
            ? 'READY'
            : x.account_status
              ? 'ACCOUNT_PENDING'
              : 'NO_ACCOUNT',
    };
  });
}

/** The driver items of a batch. */
export async function driverBatchItems(
  c: Query,
  batchId: string,
): Promise<DriverCutRow[]> {
  const r = await c.query<Record<string, string>>(
    `select i.driver_id::text, dr.display_name, t.id::text as tenant_id, t.name as tenant_name,
            i.sales::text, i.commission::text, i.amount::text, i.bank, i.account_number
       from public.payout_items i
       join public.delivery_drivers dr on dr.id=i.driver_id
       join public.tenants t on t.id=i.tenant_id
      where i.batch_id=$1::uuid and i.driver_id is not null order by t.name, dr.display_name`,
    [batchId],
  );
  return r.rows.map((x) => ({
    driverId: x.driver_id,
    driverName: x.display_name,
    tenantId: x.tenant_id,
    tenantName: x.tenant_name,
    earnings: n(x.sales),
    cash: n(x.commission),
    amount: n(x.amount),
    owed: 0,
    account: `${x.bank}, terminada en ${lastDigits(x.account_number)}`,
    state: 'IN_BATCH' as const,
  }));
}

/** Puts the ready drivers into a new batch (first approval). */
export async function addDriversToBatch(
  c: Query,
  batchId: string,
  cutDate: string,
) {
  const rows = (await driverOpenRows(c, cutDate)).filter(
    (r) => r.state === 'READY' && r.amount > 0,
  );
  for (const r of rows) {
    const it = await c.query<{ id: string }>(
      `insert into public.payout_items (batch_id, tenant_id, driver_id, sales, commission, amount, bank, account_type, account_number, holder_name, holder_document)
       select $1::uuid, $2::uuid, $3::uuid, $4::numeric, $5::numeric, $6::numeric, a.bank, a.account_type, a.account_number, a.holder_name, a.holder_document
         from public.driver_bank_accounts a
        where a.person_id=(select person_id from public.delivery_drivers where id=$3::uuid) and a.status='CONFIRMED'
       returning id::text`,
      [batchId, r.tenantId, r.driverId, r.earnings, r.cash, r.amount],
    );
    await c.query(
      'update public.driver_ledger_entries set payout_item_id=$1::uuid where driver_id=$2::uuid and payout_item_id is null and entry_date <= $3::date',
      [it.rows[0].id, r.driverId, cutDate],
    );
  }
  return rows.length;
}

/** LQ4b «Mis ganancias» of the driver app (Pencil amX0o / GoYFW). */
export async function driverEarnings(
  c: Query,
  driverId: string,
  today: string,
) {
  const open = await c.query<Record<string, string>>(
    `select coalesce(sum(amount),0)::text as amount from public.driver_ledger_entries where driver_id=$1::uuid and payout_item_id is null`,
    [driverId],
  );
  const pending = await c.query<Record<string, string>>(
    `select entry_date::text as day, count(*)::int as n, coalesce(sum(amount),0)::text as amount
       from public.driver_earnings_pending where driver_id=$1::uuid group by entry_date`,
    [driverId],
  );
  const todayDone = await c.query<Record<string, string>>(
    `select count(*)::int as n, coalesce(sum(amount),0)::text as amount from public.driver_ledger_entries
      where driver_id=$1::uuid and kind='EARNING' and entry_date=$2::date`,
    [driverId, today],
  );
  const cash = await c.query<Record<string, string>>(
    `select order_number::text, amount::text, collected_at::text from public.driver_cash_unremitted
      where driver_id=$1::uuid order by collected_at`,
    [driverId],
  );
  const rule = await c.query<Record<string, string>>(
    `select dr.pay_mode, dr.pay_value::text, t.name as store from public.delivery_drivers dr
       join public.tenants t on t.id=dr.tenant_id where dr.id=$1::uuid`,
    [driverId],
  );
  const account = await c.query<Record<string, string>>(
    'select bank, account_type, account_number, status from public.driver_bank_accounts where person_id=(select person_id from public.delivery_drivers where id=$1::uuid)',
    [driverId],
  );
  const history = await c.query<Record<string, string>>(
    `select b.cut_date::text, b.status, i.amount::text, i.commission::text,
            (select count(*)::int from public.driver_ledger_entries e where e.payout_item_id=i.id and e.kind='EARNING') as deliveries
       from public.payout_items i join public.payout_batches b on b.id=i.batch_id
      where i.driver_id=$1::uuid order by b.cut_date desc limit 10`,
    [driverId],
  );
  const pendingTotal = pending.rows.reduce((s, p) => s + n(p.amount), 0);
  const todayPending = pending.rows.find((p) => p.day === today);
  const owedCash = cents(cash.rows.reduce((s, x) => s + n(x.amount), 0));
  const earned = cents(n(open.rows[0].amount) + pendingTotal);
  const a = account.rows[0];
  return {
    today: {
      date: today,
      deliveries: n(todayDone.rows[0].n) + n(todayPending?.n),
      earnings: cents(n(todayDone.rows[0].amount) + n(todayPending?.amount)),
    },
    rule: {
      mode: rule.rows[0]?.pay_mode ?? 'NONE',
      value: n(rule.rows[0]?.pay_value),
    },
    earned,
    cash: cash.rows.map((x) => ({
      orderNumber: Number(x.order_number),
      amount: n(x.amount),
      collectedAt: x.collected_at,
    })),
    owedCash,
    /** What the next cut deposits if the cash is not handed in: negative = still owed. */
    nextDeposit: cents(earned - owedCash),
    account: a
      ? {
          bank: a.bank,
          accountType: a.account_type,
          lastDigits: lastDigits(a.account_number),
          status: a.status,
        }
      : null,
    deposits: history.rows.map((h) => ({
      cutDate: h.cut_date,
      paid: h.status === 'PAID',
      amount: n(h.amount),
      cash: n(h.commission),
      deliveries: n(h.deliveries),
    })),
  };
}

/** LQ4b «Pagos a repartidores» of a business for a day (Pencil Ek8tX). */
export async function tenantDriverPayments(
  c: Query,
  tenantId: string,
  day: string,
) {
  const r = await c.query<Record<string, string>>(
    `with x as (
       select driver_id, 1 as n, amount as earning, 0::numeric as cash from public.driver_earnings_pending
        where tenant_id=$1::uuid and entry_date=$2::date
       union all
       select driver_id, case when kind='EARNING' then 1 else 0 end, greatest(amount,0), greatest(-amount,0)
         from public.driver_ledger_entries where tenant_id=$1::uuid and entry_date=$2::date
       union all
       -- Cash not handed in yet: taken at the cut if the earnings cover it.
       select driver_id, 0, 0, amount from public.driver_cash_unremitted
        where tenant_id=$1::uuid and collected_date=$2::date)
     select dr.id::text as driver_id, dr.display_name, dr.pay_mode, dr.pay_value::text,
            sum(x.n)::int as deliveries, sum(x.earning)::text as earnings, sum(x.cash)::text as cash
       from x join public.delivery_drivers dr on dr.id=x.driver_id
      group by dr.id, dr.display_name, dr.pay_mode, dr.pay_value order by dr.display_name`,
    [tenantId, day],
  );
  const drivers = r.rows.map((x) => ({
    driverId: x.driver_id,
    name: x.display_name,
    rule: { mode: x.pay_mode, value: n(x.pay_value) },
    deliveries: n(x.deliveries),
    earnings: n(x.earnings),
    cash: n(x.cash),
    amount: cents(n(x.earnings) - n(x.cash)),
  }));
  return {
    date: day,
    drivers,
    total: cents(drivers.reduce((s, d) => s + d.amount, 0)),
  };
}
