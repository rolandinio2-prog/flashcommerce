import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import type { StaffSessionPrincipal } from '../staff/staff.types';
import {
  BranchOperationsService,
  objectInput,
} from './branch-operations.service';

export const STOCK_MAX = 99_999;
export type StockAdjustKind = 'RECEIVED' | 'COUNT' | 'LOSS' | 'UNTRACK';

export interface StockAdjustment {
  kind: StockAdjustKind;
  quantity: number;
  note: string | null;
}

/** Validates the «Ajustar stock» body. UNTRACK takes no quantity. */
export function stockAdjustmentInput(input: unknown): StockAdjustment {
  const v = objectInput(input, ['kind', 'quantity', 'note']);
  const kind = v.kind;
  if (
    kind !== 'RECEIVED' &&
    kind !== 'COUNT' &&
    kind !== 'LOSS' &&
    kind !== 'UNTRACK'
  )
    throw new BadRequestException('Elige qué pasó con el stock.');
  let quantity = 0;
  if (kind !== 'UNTRACK') {
    const q = v.quantity;
    const min = kind === 'COUNT' ? 0 : 1;
    if (
      typeof q !== 'number' ||
      !Number.isInteger(q) ||
      q < min ||
      q > STOCK_MAX
    )
      throw new BadRequestException(
        kind === 'COUNT'
          ? 'Escribe cuántas unidades contaste, de 0 a 99999.'
          : 'Escribe un número entero de unidades, de 1 a 99999.',
      );
    quantity = q;
  }
  let note: string | null = null;
  if (v.note !== undefined && v.note !== null) {
    if (
      typeof v.note !== 'string' ||
      v.note.trim().length > 200 ||
      // eslint-disable-next-line no-control-regex -- rejects control characters in user input
      /[\u0000-\u001f\u007f]/.test(v.note)
    )
      throw new BadRequestException(
        'La nota puede tener hasta 200 caracteres.',
      );
    note = v.note.trim() || null;
  }
  return { kind, quantity, note };
}

/** New stock after an adjustment; null means the product stops tracking stock. */
export function adjustedStock(
  current: number | null,
  a: StockAdjustment,
): number | null {
  switch (a.kind) {
    case 'UNTRACK':
      return null;
    case 'COUNT':
      return a.quantity;
    case 'RECEIVED': {
      const next = (current ?? 0) + a.quantity;
      if (next > STOCK_MAX)
        throw new BadRequestException(
          'El stock no puede pasar de 99999 unidades.',
        );
      return next;
    }
    case 'LOSS':
      if (current === null)
        throw new ConflictException(
          'Este producto no controla stock. Usa «Corregir conteo» para empezar.',
        );
      if (a.quantity > current)
        throw new ConflictException(
          `No puedes restar más de las ${current} unidades que tienes.`,
        );
      return current - a.quantity;
  }
}

const MOVEMENT_KINDS = {
  RECEIVED: 'RECEIVED',
  COUNT: 'COUNT',
  LOSS: 'LOSS',
  UNTRACK: 'UNTRACKED',
} as const;

type MovementRow = {
  id: string;
  at: string;
  kind: string;
  delta: number;
  balance: number | null;
  note: string | null;
  order_number: string | null;
  pos: boolean;
  actor: string | null;
  cashier: string | null;
  variant: string | null;
};

const shortName = (first?: string | null, last?: string | null) =>
  first ? `${first} ${last ? last.charAt(0) + '.' : ''}`.trim() : null;

@Injectable()
export class ProductStockService {
  constructor(
    private readonly db: DatabaseService,
    private readonly operations: BranchOperationsService,
  ) {}

  private async product(
    c: PoolClient,
    p: StaffSessionPrincipal,
    id: string,
    lock: boolean,
  ) {
    const r = await c.query<{
      name: string;
      stock: number | null;
      children: number;
    }>(
      `select p.name, bp.available_quantity as stock,
              (select count(*)::int from public.products x
                 join public.branch_products xb on xb.tenant_id=x.tenant_id and xb.product_id=x.id
                  and xb.branch_id=bp.branch_id and xb.removed_at is null
                where x.tenant_id=p.tenant_id and x.presentation_parent_id=p.id and x.active) as children
         from public.branch_products bp
         join public.products p on p.tenant_id=bp.tenant_id and p.id=bp.product_id
        where bp.tenant_id=$1::uuid and bp.branch_id=$2::uuid and bp.product_id=$3::uuid and p.active
        ${lock ? 'for update of bp' : ''}`,
      [p.tenantId, p.branchId, id],
    );
    const row = r.rows[0];
    if (!row)
      throw new NotFoundException('Producto no disponible en esta sucursal.');
    return row;
  }

  async adjust(p: StaffSessionPrincipal, id: string, input: unknown) {
    const a = stockAdjustmentInput(input);
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p, true);
      const row = await this.product(c, p, id, true);
      if (row.children > 0)
        throw new ConflictException(
          'El stock de este producto va en cada talla, color o presentación. Cámbialo en «Tallas y colores».',
        );
      const next = adjustedStock(row.stock, a);
      if (next === row.stock && a.kind === 'UNTRACK')
        return { stock: null, changed: false };
      await c.query(
        'update public.branch_products set available_quantity=$4 where tenant_id=$1::uuid and branch_id=$2::uuid and product_id=$3::uuid',
        [p.tenantId, p.branchId, id, next],
      );
      await c.query(
        `insert into public.stock_movements(tenant_id,branch_id,product_id,kind,delta,balance,actor_id,note)
         values($1::uuid,$2::uuid,$3::uuid,$4,$5,$6,$7::uuid,$8)`,
        [
          p.tenantId,
          p.branchId,
          id,
          MOVEMENT_KINDS[a.kind],
          (next ?? 0) - (row.stock ?? 0),
          next,
          p.userId,
          a.note,
        ],
      );
      await this.operations.audit(
        c,
        p,
        'STOCK_ADJUSTED',
        id,
        a.note ?? 'Ajuste de stock',
        { stock: row.stock },
        { stock: next, kind: a.kind, quantity: a.quantity },
      );
      return { stock: next, changed: true };
    });
  }

  async movements(p: StaffSessionPrincipal, id: string) {
    return this.db.withTransaction(async (c) => {
      await this.operations.authorize(c, p);
      const row = await this.product(c, p, id, false);
      const ids =
        row.children > 0
          ? (
              await c.query<{ id: string }>(
                'select id::text from public.products where tenant_id=$1::uuid and presentation_parent_id=$2::uuid and active',
                [p.tenantId, id],
              )
            ).rows.map((x) => x.id)
          : [id];
      const stock = await c.query<{ stock: number | null }>(
        'select case when count(available_quantity)=0 then null else sum(available_quantity)::int end as stock from public.branch_products where tenant_id=$1::uuid and branch_id=$2::uuid and product_id=any($3::uuid[]) and removed_at is null',
        [p.tenantId, p.branchId, ids],
      );
      const r = await c.query<MovementRow>(
        `select m.id::text, m.created_at::text as at, m.kind, m.delta, m.balance, m.note,
                o.order_number::text,
                d.order_id is not null as pos,
                su.first_name || coalesce('|' || su.last_name, '') as actor,
                cs.first_name || coalesce('|' || cs.last_name, '') as cashier,
                case when x.id <> $4::uuid then nullif(concat_ws(', ', 'talla ' || x.variant_size, x.variant_color, x.presentation_label), '') end as variant
           from public.stock_movements m
           join public.products x on x.tenant_id=m.tenant_id and x.id=m.product_id
           left join public.orders o on o.tenant_id=m.tenant_id and o.id=m.order_id
           left join public.pos_drafts d on d.tenant_id=m.tenant_id and d.order_id=m.order_id
           left join public.staff_users su on su.id=m.actor_id
           left join public.staff_users cs on cs.id=d.staff_user_id
          where m.tenant_id=$1::uuid and m.branch_id=$2::uuid and m.product_id=any($3::uuid[])
          order by m.id desc
          limit 100`,
        [p.tenantId, p.branchId, ids, id],
      );
      const person = (v: string | null) => {
        if (!v) return null;
        const [first, last] = v.split('|');
        return shortName(first, last);
      };
      return {
        name: row.name,
        stock: stock.rows[0]?.stock ?? null,
        variants: row.children > 0,
        movements: r.rows.map((m) => ({
          id: m.id,
          at: m.at,
          kind: m.kind,
          delta: m.delta,
          balance: m.balance,
          note: m.note,
          orderNumber: m.order_number ? Number(m.order_number) : null,
          channel: m.order_number ? (m.pos ? 'POS' : 'ONLINE') : null,
          person: person(m.actor) ?? (m.pos ? person(m.cashier) : null),
          variant: m.variant,
        })),
      };
    });
  }
}
