import type { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';

import { DatabaseService } from '../../src/core/database/database.service';

/**
 * Tests against a real Postgres with every migration applied: locks, constraints and triggers are what keep
 * this money right, and a mocked database cannot show them. Each test makes its own business and deletes it.
 */
export function testDatabase(): DatabaseService {
  const url = process.env.TEST_DATABASE_URL;
  if (!url)
    throw new Error('Set TEST_DATABASE_URL to a local database to run these.');
  // They write and delete rows: never on a shared server.
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname))
    throw new Error('TEST_DATABASE_URL must be a local database.');
  return new DatabaseService({
    getOrThrow: () => url,
  } as unknown as ConfigService);
}

export type Store = Awaited<ReturnType<typeof createStore>>;

export async function createStore(db: DatabaseService) {
  const one = async (sql: string, params: unknown[]) =>
    (await db.query<{ id: string }>(`${sql} returning id::text`, params))
      .rows[0].id;

  const code = `T${randomUUID().slice(0, 8).toUpperCase()}`;
  const tenantId = await one(
    'insert into public.tenants (code, name, slug, store_subdomain) values ($1::text, $1::text, lower($1::text), lower($1::text))',
    [code],
  );
  await db.query(
    `insert into public.tenant_products (tenant_id, product, status)
     values ($1::uuid, 'COMMERCE', 'ACTIVE'), ($1::uuid, 'DELIVERY', 'ACTIVE')
     on conflict (tenant_id, product) do update set status = 'ACTIVE'`,
    [tenantId],
  );
  const userId = await one(
    `insert into public.staff_users (tenant_id, user_code, first_name, last_name, password_hash)
     values ($1::uuid, 'ADM-ABC123', 'Ana', 'Paz', 'x')`,
    [tenantId],
  );

  const branch = async (branchCode: string) => {
    const id = await one(
      `insert into public.branches (tenant_id, code, name, slug, delivery_enabled, cash_on_delivery_enabled)
       values ($1::uuid, $2::text, $2::text, lower($2::text), true, true)`,
      [tenantId, branchCode],
    );
    const zoneId = await one(
      `insert into public.delivery_zones (tenant_id, branch_id, code, name, area, eta_min_minutes, eta_max_minutes)
       values ($1::uuid, $2::uuid, 'Z1', 'Centro',
               'SRID=4326;MULTIPOLYGON(((-64 -18,-63 -18,-63 -17,-64 -17,-64 -18)))', 20, 40)`,
      [tenantId, id],
    );
    return {
      id,
      zoneId,
      staff: { tenantId, branchId: id, userId, role: 'ADMIN' as const },
    };
  };
  const main = await branch('B1');

  let drivers = 0;
  const driver = async (payMode = 'NONE', payValue = 0) => {
    const id = await one(
      `insert into public.delivery_drivers (tenant_id, code, display_name, phone, pay_mode, pay_value)
       values ($1::uuid, $2, 'Luis Rojas', '70000000', $3, $4)`,
      [tenantId, `DRV${++drivers}`, payMode, payValue],
    );
    await db.query(
      `insert into public.delivery_driver_branches (tenant_id, branch_id, driver_id, status)
       values ($1::uuid, $2::uuid, $3::uuid, 'ENABLED')`,
      [tenantId, main.id, id],
    );
    return id;
  };

  const client = () =>
    one(
      `insert into public.courier_clients (tenant_id, code, name) values ($1::uuid, $2, 'Cliente')`,
      [tenantId, `C${randomUUID().slice(0, 6).toUpperCase()}`],
    );

  /** A delivery order nobody has paid yet. */
  const order = async (input: {
    total: number;
    fee?: number;
    clientId?: string;
    at?: typeof main;
  }) => {
    const at = input.at ?? main;
    const created = await db.query<{ id: string; tracking: string }>(
      `insert into public.orders (tenant_id, branch_id, order_type, subtotal, total)
       values ($1::uuid, $2::uuid, 'DELIVERY', $3::numeric, $3::numeric)
       returning id::text, tracking_token::text as tracking`,
      [tenantId, at.id, input.total],
    );
    const { id, tracking } = created.rows[0];
    const deliveryId = await one(
      `insert into public.deliveries (tenant_id, branch_id, order_id, zone_id, recipient_name, recipient_phone,
                                      address_text, destination, quoted_delivery_fee, courier_client_id)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'Eva Roca', '70000001', 'Calle 1',
               'SRID=4326;POINT(-63.5 -17.5)', $5::numeric, $6::uuid)`,
      [tenantId, at.id, id, at.zoneId, input.fee ?? 0, input.clientId ?? null],
    );
    return { id, tracking, deliveryId, at };
  };
  type Order = Awaited<ReturnType<typeof order>>;

  /** Paid by QR (unless the customer already chose cash) and ready to go out. */
  const ready = async (o: Order) => {
    await db.query(
      `insert into public.order_payments
         (tenant_id, branch_id, order_id, attempt_number, method, provider, status, amount, paid_at, verified_at)
       select tenant_id, branch_id, id, 1, 'QR', 'BCP_QR', 'PAID', total, now(), now()
         from public.orders where id = $1::uuid and payment_status <> 'AWAITING_CONFIRMATION'`,
      [o.id],
    );
    await db.query(
      `update public.orders set status = 'CONFIRMED',
              payment_status = case when payment_status = 'AWAITING_CONFIRMATION' then payment_status else 'PAID' end
        where id = $1::uuid`,
      [o.id],
    );
    await db.query(
      `update public.orders set status = 'READY' where id = $1::uuid`,
      [o.id],
    );
  };

  /** The driver is at the door: what `collectDriverCodCash` receives. */
  const arrive = async (o: Order, driverId: string) => {
    // Only a ready order that is paid, or that chose cash, can go out.
    await db.query(
      `update public.orders set status = 'READY',
              payment_status = case when payment_status = 'AWAITING_CONFIRMATION' then payment_status else 'PAID' end
        where id = $1::uuid`,
      [o.id],
    );
    const assignmentId = await one(
      `insert into public.delivery_assignments
         (tenant_id, branch_id, delivery_id, driver_id, assignment_number, status, assigned_at, accepted_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 1, 'ACCEPTED', '2026-01-01', '2026-01-01')`,
      [tenantId, o.at.id, o.deliveryId, driverId],
    );
    await db.query(
      `update public.deliveries set status = 'ARRIVED' where id = $1::uuid`,
      [o.deliveryId],
    );
    return {
      tenantId,
      branchId: o.at.id,
      orderId: o.id,
      deliveryId: o.deliveryId,
      assignmentId,
      driverId,
    };
  };

  const deliver = async (
    door: Awaited<ReturnType<typeof arrive>>,
    completedAt: string,
  ) => {
    await db.query(
      `update public.delivery_assignments set status = 'COMPLETED', completed_at = $2::timestamptz where id = $1::uuid`,
      [door.assignmentId, completedAt],
    );
    await db.query(
      `update public.deliveries set status = 'DELIVERED' where id = $1::uuid`,
      [door.deliveryId],
    );
  };

  /** An order paid by QR and finished: the payment trigger writes its sale and commission in the ledger. */
  const sale = async (input: {
    lines: { name: string; quantity: number; total: number }[];
    discount?: number;
    fee?: number;
    status?: 'COMPLETED' | 'CANCELLED' | 'READY';
    /** Days since it was completed or cancelled. */
    daysAgo?: number;
    at?: typeof main;
  }) => {
    const at = input.at ?? main;
    const subtotal = input.lines.reduce((sum, l) => sum + l.total, 0);
    const total = subtotal - (input.discount ?? 0) + (input.fee ?? 0);
    const id = await one(
      `insert into public.orders (tenant_id, branch_id, order_type, subtotal, discount_total, delivery_fee, total)
       values ($1::uuid, $2::uuid, 'TAKEAWAY', $3::numeric, $4::numeric, $5::numeric, $6::numeric)`,
      [tenantId, at.id, subtotal, input.discount ?? 0, input.fee ?? 0, total],
    );
    const items: string[] = [];
    for (const l of input.lines) {
      const productId = await one(
        'insert into public.products (tenant_id, name) values ($1::uuid, $2)',
        [tenantId, l.name],
      );
      items.push(
        await one(
          `insert into public.order_items (tenant_id, order_id, product_id, name_snapshot, quantity, unit_price, line_total)
           values ($1::uuid, $2::uuid, $3::uuid, $4, $5::int, $6::numeric / $5::int, $6::numeric)`,
          [tenantId, id, productId, l.name, l.quantity, l.total],
        ),
      );
    }
    await db.query(
      `insert into public.order_payments
         (tenant_id, branch_id, order_id, attempt_number, method, provider, status, amount, paid_at, verified_at)
       values ($1::uuid, $2::uuid, $3::uuid, 1, 'QR', 'BCP_QR', 'PAID', $4::numeric, now(), now())`,
      [tenantId, at.id, id, total],
    );
    const status = input.status ?? 'COMPLETED';
    await db.query(
      `update public.orders set status = $2, payment_status = 'PAID' where id = $1::uuid`,
      [id, status],
    );
    await db.query(
      `update public.order_status_history set changed_at = now() - make_interval(days => $3::int)
        where order_id = $1::uuid and status = $2`,
      [id, status, input.daysAgo ?? 0],
    );
    return { id, items };
  };

  const table = (tableCode: string, capacity = 4, at = main) =>
    one(
      `insert into public.dining_tables (tenant_id, branch_id, code, name, capacity)
       values ($1::uuid, $2::uuid, $3::text, 'Mesa ' || $3::text, $4::int)`,
      [tenantId, at.id, tableCode, capacity],
    );

  /** Cash and settlement rows do not cascade from the business on purpose: they go first. */
  const remove = async () => {
    for (const table of [
      'delivery_cash_settlement_items',
      'delivery_cash_settlements',
      'courier_client_statements',
      'courier_driver_payouts',
      'driver_ledger_entries',
      'delivery_cash_collections',
      'delivery_assignments',
      'deliveries',
      'orders',
      'carts',
      'branch_service_settings',
      'table_reservations',
      'table_sessions',
      'dining_tables',
      'tenants',
    ])
      await db.query(
        `delete from public.${table} where ${table === 'tenants' ? 'id' : 'tenant_id'} = $1::uuid`,
        [tenantId],
      );
  };

  return {
    code,
    tenantId,
    staff: main.staff,
    branch,
    driver,
    client,
    order,
    ready,
    arrive,
    deliver,
    sale,
    table,
    remove,
  };
}
