import { randomUUID } from 'crypto';

import { OrderRefundService } from '../../src/commerce/order/order-refund.service';
import type { DatabaseService } from '../../src/core/database/database.service';
import type { StaffSessionPrincipal } from '../../src/core/staff/staff.types';
import { ReservationsService } from '../../src/dine-in/reservations/reservations.service';
import { TablesService } from '../../src/dine-in/tables/tables.service';
import type { StaffService } from '../../src/core/staff/staff.service';
import type { PlatformPrincipal } from '../../src/platform/platform-auth.service';
import { PlatformTenantsService } from '../../src/platform/platform-tenants.service';
import { createStore, testDatabase, type Store } from './store';

const MINUTE = 60_000;

let db: DatabaseService;
let reservations: ReservationsService;
let tables: TablesService;
let store: Store;
let tableId: string;

beforeAll(() => {
  db = testDatabase();
  reservations = new ReservationsService(db);
  tables = new TablesService(db);
});
beforeEach(async () => {
  store = await createStore(db);
  await db.query(
    `update public.tenants set business_category = 'COMIDA',
            offered_services = array['TAKEAWAY','DELIVERY','DINE_IN','RESERVATIONS'] where id = $1::uuid`,
    [store.tenantId],
  );
  tableId = await store.table('M1');
});
afterEach(() => store.remove());
afterAll(() => db.onModuleDestroy());

/** Minutes from now, on a whole minute so that windows can touch exactly. */
const at = (minutes: number) =>
  new Date(
    Math.ceil(Date.now() / MINUTE) * MINUTE + minutes * MINUTE,
  ).toISOString();

const book = async (reservedFor: string, more: object = {}) =>
  (
    await reservations.createReservation({
      tenantCode: store.code,
      branchCode: 'B1',
      tableId,
      reservedFor,
      durationMinutes: 60,
      partySize: 2,
      customerName: 'Eva Roca',
      customerPhone: '70000001',
      ...more,
    })
  ).reservation;
const change = (id: string, status: string, branch = 'B1', code = store.code) =>
  reservations.updateReservationStatus(id, status, code, branch);
const checkIn = (id: string, branch = 'B1', code = store.code) =>
  reservations.checkInReservation(id, code, branch);
const occupy = (id = tableId) => tables.occupyTable(id, store.code, 'B1');
const close = (sessionId: string) =>
  tables.closeTableSession(sessionId, store.code, 'B1');

const dineIn = async (
  input: { reservationId?: string; paid?: boolean; status?: string } = {},
) => {
  const id = (
    await db.query<{ id: string }>(
      `insert into public.orders (tenant_id, branch_id, order_type, subtotal, total, reservation_id, status)
       values ($1::uuid, $2::uuid, 'DINE_IN', 50, 50, $3::uuid, $4) returning id::text`,
      [
        store.tenantId,
        store.staff.branchId,
        input.reservationId ?? null,
        input.status ?? 'PENDING',
      ],
    )
  ).rows[0].id;
  if (input.paid) {
    await db.query(
      `insert into public.order_payments
         (tenant_id, branch_id, order_id, attempt_number, method, provider, status, amount, paid_at, verified_at)
       values ($1::uuid, $2::uuid, $3::uuid, 1, 'QR', 'BCP_QR', 'PAID', 50, now(), now())`,
      [store.tenantId, store.staff.branchId, id],
    );
    await db.query(
      `update public.orders set payment_status = 'PAID' where id = $1::uuid`,
      [id],
    );
  }
  return id;
};
const orderRow = async (id: string) =>
  (
    await db.query<{
      status: string;
      payment_status: string;
      table_session_id: string | null;
    }>(
      'select status, payment_status, table_session_id::text from public.orders where id = $1::uuid',
      [id],
    )
  ).rows[0];
const reservationStatus = async (id: string) =>
  (
    await db.query<{ status: string }>(
      'select status from public.table_reservations where id = $1::uuid',
      [id],
    )
  ).rows[0].status;
const openSessions = async () =>
  (
    await db.query(
      `select 1 from public.table_sessions where tenant_id = $1::uuid and status = 'OPEN'`,
      [store.tenantId],
    )
  ).rowCount;

/** One of the two gets it; the other is told so, never a server error. */
const expectOneWins = (results: PromiseSettledResult<unknown>[]) => {
  expect(results.map((r) => r.status).sort()).toEqual([
    'fulfilled',
    'rejected',
  ]);
  expect(results.find((r) => r.status === 'rejected')).toMatchObject({
    reason: { status: 409 },
  });
};

describe('booking a table', () => {
  it('gives the table to one of two customers who ask at the same time', async () => {
    const both = await Promise.allSettled([
      book(at(120)),
      book(at(150), { customerName: 'Luis Paz' }),
    ]);
    expectOneWins(both);
  });

  it('lets one start when the other ends, and frees the hour when it is cancelled', async () => {
    const first = await book(at(120));
    await book(at(180));
    await expect(book(at(120))).rejects.toThrow('already has a reservation');
    await change(first.id, 'CANCELLED');
    await expect(book(at(120))).resolves.toMatchObject({ status: 'PENDING' });
  });

  it('shows the hour as taken only for that table and that window', async () => {
    await store.table('M2');
    await store.table('M3', 1);
    await book(at(120));
    const look = async (minutes: number) =>
      (
        await reservations.getAvailability(
          store.code,
          'B1',
          at(minutes),
          '60',
          '2',
        )
      ).tables.map((t) => t.slotAvailability);
    expect(await look(150)).toEqual(['RESERVED', 'AVAILABLE', 'CAPACITY']);
    expect(await look(180)).toEqual(['AVAILABLE', 'AVAILABLE', 'CAPACITY']);
  });

  it('is refused for too many people, a table out of use, another branch or a paused service', async () => {
    await expect(book(at(120), { partySize: 5 })).rejects.toThrow('capacity');
    await expect(book(at(1))).rejects.toThrow('5 minutes');
    await store.branch('B2');
    await expect(book(at(120), { branchCode: 'B2' })).rejects.toThrow(
      'not found',
    );
    await db.query(
      'update public.dining_tables set is_active = false where id = $1::uuid',
      [tableId],
    );
    await expect(book(at(120))).rejects.toThrow('not active');
    await db.query(
      'update public.dining_tables set is_active = true where id = $1::uuid',
      [tableId],
    );
    await db.query(
      `update public.tenants set offered_services = array['TAKEAWAY','DINE_IN'] where id = $1::uuid`,
      [store.tenantId],
    );
    await expect(book(at(120))).rejects.toThrow('no acepta nuevas solicitudes');
  });
});

describe('the reservation and its advance order', () => {
  it('confirms the paid order, and cancelling leaves its money to be returned', async () => {
    const r = await book(at(120));
    const orderId = await dineIn({ reservationId: r.id, paid: true });
    await change(r.id, 'CONFIRMED');
    expect(await orderRow(orderId)).toMatchObject({ status: 'CONFIRMED' });
    await expect(change(r.id, 'CONFIRMED')).resolves.toMatchObject({
      changed: false,
    });
    await change(r.id, 'CANCELLED');
    expect(await orderRow(orderId)).toMatchObject({
      status: 'CANCELLED',
      payment_status: 'PAID',
    });
    const list = await new OrderRefundService(db).list(
      store.staff as unknown as StaffSessionPrincipal,
    );
    expect(JSON.stringify(list)).toContain(orderId);
  });

  it('does not confirm an order nobody paid', async () => {
    const r = await book(at(30));
    const orderId = await dineIn({ reservationId: r.id });
    await change(r.id, 'CONFIRMED');
    expect(await orderRow(orderId)).toMatchObject({ status: 'PENDING' });
    await checkIn(r.id);
    expect(await orderRow(orderId)).toMatchObject({ status: 'PENDING' });
  });

  it('is not cancelled while its QR can be paid or its order is being cooked', async () => {
    const r = await book(at(120));
    const orderId = await dineIn({ reservationId: r.id });
    await db.query(
      `insert into public.order_payments
         (tenant_id, branch_id, order_id, attempt_number, method, provider, status, amount, expires_at)
       values ($1::uuid, $2::uuid, $3::uuid, 1, 'QR', 'BCP_QR', 'AWAITING_CONFIRMATION', 50, now() + interval '10 minutes')`,
      [store.tenantId, store.staff.branchId, orderId],
    );
    await expect(change(r.id, 'CANCELLED')).rejects.toThrow('QR abierto');
    const other = await book(at(300));
    const cooking = await dineIn({
      reservationId: other.id,
      paid: true,
      status: 'PREPARING',
    });
    await expect(change(other.id, 'CANCELLED')).rejects.toThrow('PREPARING');
    expect(await reservationStatus(r.id)).toBe('PENDING');
    expect(await reservationStatus(other.id)).toBe('PENDING');
    expect(await orderRow(cooking)).toMatchObject({ status: 'PREPARING' });
  });

  it('goes to its table only at check-in', async () => {
    const elsewhere = await store.table('M2');
    const r = await book(at(30));
    const orderId = await dineIn({ reservationId: r.id, paid: true });
    await expect(
      tables.assignOrderToTable(orderId, elsewhere, store.code, 'B1'),
    ).rejects.toThrow('reserva');
    expect(await openSessions()).toBe(0);
    const { tableSession } = await checkIn(r.id);
    expect(await orderRow(orderId)).toEqual({
      status: 'CONFIRMED',
      payment_status: 'PAID',
      table_session_id: tableSession.id,
    });
  });
});

describe('check-in', () => {
  it('opens the table once, and leaving completes the reservation and frees the hour', async () => {
    const r = await book(at(30));
    const both = await Promise.allSettled([checkIn(r.id), checkIn(r.id)]);
    expectOneWins(both);
    expect(await openSessions()).toBe(1);
    expect(await reservationStatus(r.id)).toBe('SEATED');
    await expect(change(r.id, 'CANCELLED')).rejects.toThrow('SEATED');
    const done = both.find((x) => x.status === 'fulfilled');
    await close(done!.value.tableSession.id);
    expect(await reservationStatus(r.id)).toBe('COMPLETED');
    await expect(book(at(30))).resolves.toMatchObject({ status: 'PENDING' });
  });

  it('is not before the last hour, after a cancellation or on a taken table', async () => {
    await expect(checkIn((await book(at(90))).id)).rejects.toThrow('60 min');
    const cancelled = await book(at(20));
    await change(cancelled.id, 'CANCELLED');
    await expect(checkIn(cancelled.id)).rejects.toThrow('CANCELLED');
    const r = await book(at(20));
    const both = await Promise.allSettled([checkIn(r.id), occupy()]);
    expectOneWins(both);
    expect(await openSessions()).toBe(1);
  });

  it('waits for a table that is being freed instead of failing', async () => {
    const r = await book(at(30));
    const { tableSession } = await checkIn(r.id);
    let late: Promise<PromiseSettledResult<unknown>[]> | undefined;
    // Freeing the table takes the table first and its reservation at the end.
    await db.withTransaction(async (client) => {
      await client.query(
        'select 1 from public.dining_tables where id = $1::uuid for update',
        [tableId],
      );
      late = Promise.allSettled([checkIn(r.id), change(r.id, 'CANCELLED')]);
      await new Promise((resolve) => setTimeout(resolve, 200));
      await client.query(
        `update public.table_sessions set status = 'CLOSED', closed_at = now() where id = $1::uuid`,
        [tableSession.id],
      );
    });
    for (const result of await late!)
      expect(result).toMatchObject({
        status: 'rejected',
        reason: { status: 409 },
      });
    expect(await reservationStatus(r.id)).toBe('COMPLETED');
  });

  it('is only for the staff of that branch and business', async () => {
    const r = await book(at(30));
    await store.branch('B2');
    const other = await createStore(db);
    try {
      for (const [branch, code] of [
        ['B2', store.code],
        ['B1', other.code],
      ]) {
        await expect(checkIn(r.id, branch, code)).rejects.toThrow('not found');
        await expect(change(r.id, 'CANCELLED', branch, code)).rejects.toThrow(
          'not found',
        );
        const list = await reservations.getOperationalReservations(
          code,
          branch,
          undefined,
          undefined,
          undefined,
        );
        expect(list.total).toBe(0);
        await expect(tables.occupyTable(tableId, code, branch)).rejects.toThrow(
          'not found',
        );
      }
    } finally {
      await other.remove();
    }
  });
});

describe('the tables of the room', () => {
  it('seats one of two waiters, and frees once', async () => {
    const both = await Promise.allSettled([occupy(), occupy()]);
    expectOneWins(both);
    const done = both.find((x) => x.status === 'fulfilled');
    const id = done!.value.tableSession.id;
    const freed = await Promise.allSettled([close(id), close(id)]);
    expectOneWins(freed);
    expect(await openSessions()).toBe(0);
  });

  it('puts several orders in the same visit and each order in one table', async () => {
    const other = await store.table('M2');
    const [a, b] = [await dineIn(), await dineIn()];
    const seated = await Promise.all(
      [a, b].map((id) =>
        tables.assignOrderToTable(id, tableId, store.code, 'B1'),
      ),
    );
    expect(seated.map((s) => s.tableSession.created).sort()).toEqual([
      false,
      true,
    ]);
    await expect(
      tables.assignOrderToTable(a, other, store.code, 'B1'),
    ).rejects.toThrow('already has');
    const c = await dineIn();
    const twice = await Promise.allSettled([
      tables.assignOrderToTable(c, tableId, store.code, 'B1'),
      tables.assignOrderToTable(c, other, store.code, 'B1'),
    ]);
    expectOneWins(twice);
  });

  it('refuses orders that do not eat there, cancelled ones and tables of another branch', async () => {
    const delivery = await store.order({ total: 20 });
    await expect(
      tables.assignOrderToTable(delivery.id, tableId, store.code, 'B1'),
    ).rejects.toThrow('Only DINE_IN');
    await expect(
      tables.assignOrderToTable(
        await dineIn({ status: 'CANCELLED' }),
        tableId,
        store.code,
        'B1',
      ),
    ).rejects.toThrow('cancelled');
    const far = await store.table('M9', 4, await store.branch('B2'));
    await expect(
      tables.assignOrderToTable(await dineIn(), far, store.code, 'B1'),
    ).rejects.toThrow('not found');
    expect(await openSessions()).toBe(0);
  });

  it('shows a QR link of a past visit as closed, while the printed one keeps working', async () => {
    const first = await occupy();
    const qr = await tables.getOperationalTableQrContext(
      tableId,
      store.code,
      'B1',
    );
    await expect(
      tables.resolveTableContext(qr.contextToken),
    ).resolves.toMatchObject({ sessionBound: true });
    await close(first.tableSession.id);
    await occupy();
    await expect(tables.resolveTableContext(qr.contextToken)).rejects.toThrow(
      'no longer open',
    );
    const printed = qr.permanentUrl.split('/').pop()!;
    const { menuUrl } = await tables.resolvePermanentTableQr(printed);
    const customerUrl = process.env.FLASH_CUSTOMER_URL;
    process.env.FLASH_CUSTOMER_URL = 'https://app.fastpay.com.bo';
    try {
      const own = await tables.resolvePermanentTableQr(printed);
      expect(new URL(own.menuUrl).origin).toBe(
        `https://${store.code.toLowerCase()}.fastpay.com.bo`,
      );
    } finally {
      if (customerUrl === undefined) delete process.env.FLASH_CUSTOMER_URL;
      else process.env.FLASH_CUSTOMER_URL = customerUrl;
    }
    await expect(
      tables.resolveTableContext(
        new URL(menuUrl).searchParams.get('tableContext')!,
      ),
    ).resolves.toMatchObject({ sessionBound: false, table: { id: tableId } });
    await expect(tables.resolvePermanentTableQr(randomUUID())).rejects.toThrow(
      'does not reference',
    );
  });
});

describe('taking tables or reservations away from the console', () => {
  let tenants: PlatformTenantsService;
  let actor: PlatformPrincipal;
  beforeAll(async () => {
    tenants = new PlatformTenantsService(db, {} as StaffService);
    const r = await db.query<{ id: string }>(
      `insert into public.platform_users (email, display_name, password_hash)
       values ($1, 'Operador', 'x') returning id::text`,
      [`${randomUUID()}@example.test`],
    );
    actor = { userId: r.rows[0].id } as PlatformPrincipal;
  });
  afterEach(() =>
    db.query(
      'delete from public.platform_audit_events where actor_user_id = $1::uuid',
      [actor.userId],
    ),
  );
  afterAll(() =>
    db.query('delete from public.platform_users where id = $1::uuid', [
      actor.userId,
    ]),
  );

  const offer = (...services: string[]) =>
    tenants.setServices(actor, store.tenantId, { services });
  const become = (category: string) =>
    tenants.setCategory(actor, store.tenantId, { category });
  const refused = (text: string) => ({
    status: 409,
    message: expect.stringContaining(text) as string,
  });

  it('waits for the open table, and leaves everything as it was', async () => {
    const { tableSession } = await occupy();
    await expect(offer('TAKEAWAY')).rejects.toMatchObject(
      refused('1 mesa abierta'),
    );
    await expect(become('ROPA')).rejects.toMatchObject(
      refused('1 mesa abierta'),
    );
    expect(await tenants.get(store.tenantId)).toMatchObject({
      businessCategory: 'COMIDA',
      services: ['TAKEAWAY', 'DELIVERY', 'DINE_IN', 'RESERVATIONS'],
      audit: [],
    });
    // An open table is not a reason to keep anything else.
    await expect(offer('DINE_IN')).resolves.toMatchObject({
      services: ['DINE_IN'],
    });
    await close(tableSession.id);
    await expect(become('ROPA')).resolves.toMatchObject({ services: [] });
  });

  it('waits for the reservations, also in another branch', async () => {
    const other = await store.branch('B2');
    const { id } = await book(at(600), {
      branchCode: 'B2',
      tableId: await store.table('M2', 4, other),
    });
    for (const services of [['DINE_IN'], ['RESERVATIONS'], ['TAKEAWAY']])
      await expect(offer(...services)).rejects.toMatchObject(
        refused('1 reserva pendiente'),
      );
    await change(id, 'CANCELLED', 'B2');
    await expect(offer('TAKEAWAY')).resolves.toMatchObject({
      services: ['TAKEAWAY'],
    });
  });

  it('waits for an order that has no table yet', async () => {
    const id = await dineIn();
    await expect(offer('TAKEAWAY')).rejects.toMatchObject(
      refused('1 pedido en el local sin terminar'),
    );
    await db.query(
      `update public.orders set status = 'CANCELLED' where id = $1::uuid`,
      [id],
    );
    await expect(offer('TAKEAWAY')).resolves.toBeDefined();
  });

  it('ignores what a neighbour has pending', async () => {
    const neighbour = await createStore(db);
    try {
      await db.query(
        `insert into public.table_reservations (tenant_id, branch_id, table_id, reservation_code, reserved_for, reserved_until,
                                                duration_minutes, party_size, customer_name, customer_phone, source)
         values ($1::uuid, $2::uuid, $3::uuid, 'RES-1', now(), now() + interval '1 hour', 60, 2, 'Eva Roca', '70000001', 'OPS')`,
        [
          neighbour.tenantId,
          neighbour.staff.branchId,
          await neighbour.table('M1'),
        ],
      );
      await expect(offer('TAKEAWAY')).resolves.toBeDefined();
    } finally {
      await neighbour.remove();
    }
  });

  it('never leaves a table open behind when both happen at once', async () => {
    for (let i = 0; i < 5; i++) {
      await db.query(
        `update public.tenants set offered_services = null where id = $1::uuid`,
        [store.tenantId],
      );
      const [seated, removed] = await Promise.allSettled([
        occupy(),
        offer('TAKEAWAY'),
      ]);
      expect([seated.status, removed.status].sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      if (seated.status === 'fulfilled')
        await close(seated.value.tableSession.id);
    }
  });
});
