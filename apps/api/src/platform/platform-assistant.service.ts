import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  messageView,
  STORE_MONTHLY_CONVERSATIONS,
} from '../assistant/assistant.service';
import { DatabaseService } from '../core/database/database.service';
import type { PlatformPrincipal } from './platform-auth.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const usd = (micro: string | number) => Number(micro) / 1_000_000;

/**
 * Chat stage C4 (design/platform/fastpay-platform.pen, page «C4 Asistente»):
 * `Plataforma, asistente` (N1P0L2), usage and cost per store; `Plataforma, ayuda FastPay` (JBQTq),
 * the inbox of the FastPay help chat (conversations with no store).
 */
@Injectable()
export class PlatformAssistantService {
  constructor(private readonly db: DatabaseService) {}

  /** Bolivian month as YYYY-MM; the current one when none is given. */
  private async month(input?: string) {
    if (input && MONTH.test(input)) return input;
    const r = await this.db.query<{ m: string }>(
      `select to_char(now() at time zone 'America/La_Paz', 'YYYY-MM') as m`,
    );
    return r.rows[0].m;
  }

  async usage(monthInput?: string) {
    const month = await this.month(monthInput);
    const first = `${month}-01`;
    const stores = await this.db.query<{
      tenant_id: string;
      name: string;
      category: string;
      conversations: number;
      handoffs: number;
      cost: string;
    }>(
      `with u as (
         select substr(scope, 8)::uuid as tenant_id, conversations, cost_micro_usd
           from public.assistant_usage where month = $1::date and scope like 'tenant:%'),
       h as (
         select tenant_id, count(*)::int as n from public.assistant_conversations
          where tenant_id is not null and handoff_at is not null
            and (handoff_at at time zone 'America/La_Paz') >= $1::date
            and (handoff_at at time zone 'America/La_Paz') < ($1::date + interval '1 month')
          group by tenant_id)
       select t.id::text as tenant_id, t.name, t.business_category as category, coalesce(u.conversations, 0)::int as conversations,
              coalesce(h.n, 0)::int as handoffs, coalesce(u.cost_micro_usd, 0)::text as cost
         from public.tenants t
         left join u on u.tenant_id = t.id
         left join h on h.tenant_id = t.id
        where u.tenant_id is not null or h.tenant_id is not null
        order by conversations desc, t.name`,
      [first],
    );
    const fastpay = await this.db.query<{
      conversations: number;
      cost: string;
      handoffs: number;
    }>(
      `select coalesce((select conversations from public.assistant_usage where scope = 'fastpay' and month = $1::date), 0)::int as conversations,
              coalesce((select cost_micro_usd from public.assistant_usage where scope = 'fastpay' and month = $1::date), 0)::text as cost,
              (select count(*) from public.assistant_conversations
                where tenant_id is null and handoff_at is not null
                  and (handoff_at at time zone 'America/La_Paz') >= $1::date
                  and (handoff_at at time zone 'America/La_Paz') < ($1::date + interval '1 month'))::int as handoffs`,
      [first],
    );
    const rows = stores.rows.map((r) => ({
      tenantId: r.tenant_id,
      name: r.name,
      category: r.category,
      conversations: r.conversations,
      handoffs: r.handoffs,
      costUsd: usd(r.cost),
      quotaOut: r.conversations >= STORE_MONTHLY_CONVERSATIONS,
    }));
    const f = fastpay.rows[0];
    const conversations =
      rows.reduce((n, r) => n + r.conversations, 0) + f.conversations;
    const handoffs = rows.reduce((n, r) => n + r.handoffs, 0) + f.handoffs;
    const costUsd = rows.reduce((n, r) => n + r.costUsd, 0) + usd(f.cost);
    return {
      month,
      quota: STORE_MONTHLY_CONVERSATIONS,
      totals: {
        conversations,
        costUsd,
        handoffs,
        stores: rows.filter((r) => r.conversations > 0).length,
      },
      fastpay: {
        conversations: f.conversations,
        costUsd: usd(f.cost),
        handoffs: f.handoffs,
      },
      stores: rows,
    };
  }

  async list(state?: string) {
    const closed = state === 'closed';
    const r = await this.db.query<{
      id: string;
      status: string;
      handoff_reason: string | null;
      staff_unread: boolean;
      last_message_at: string;
      order_number: string | null;
      store_name: string | null;
      last_body: string | null;
    }>(
      `select c.id::text, c.status, c.handoff_reason, c.staff_unread, c.last_message_at,
              o.order_number::text, t.name as store_name, m.body as last_body
         from public.assistant_conversations c
         left join public.orders o on o.id = c.order_id
         left join public.tenants t on t.id = o.tenant_id
         left join lateral (select body from public.assistant_messages
                             where conversation_id = c.id order by id desc limit 1) m on true
        where c.tenant_id is null and c.handoff_at is not null
          and (c.status = 'CLOSED') = $1
        order by c.staff_unread desc, c.last_message_at desc
        limit 100`,
      [closed],
    );
    const open = await this.unread();
    return {
      open: open.open,
      conversations: r.rows.map((c) => ({
        id: c.id,
        status: c.status,
        reason: c.handoff_reason,
        unread: c.staff_unread,
        lastMessageAt: c.last_message_at,
        orderNumber: c.order_number,
        storeName: c.store_name,
        lastMessage: c.last_body,
      })),
    };
  }

  async unread() {
    const r = await this.db.query<{ open: number; unread: number }>(
      `select count(*) filter (where status <> 'CLOSED')::int as open,
              count(*) filter (where status <> 'CLOSED' and staff_unread)::int as unread
         from public.assistant_conversations where tenant_id is null and handoff_at is not null`,
    );
    return r.rows[0];
  }

  private async own(id: string) {
    if (!UUID.test(id))
      throw new NotFoundException('Conversación no encontrada.');
    const r = await this.db.query<{
      id: string;
      status: string;
      handoff_reason: string | null;
      order_number: string | null;
      tracking_token: string | null;
      store_name: string | null;
    }>(
      `select c.id::text, c.status, c.handoff_reason, o.order_number::text, o.tracking_token::text, t.name as store_name
         from public.assistant_conversations c
         left join public.orders o on o.id = c.order_id
         left join public.tenants t on t.id = o.tenant_id
        where c.id = $1::uuid and c.tenant_id is null and c.handoff_at is not null`,
      [id],
    );
    if (!r.rowCount) throw new NotFoundException('Conversación no encontrada.');
    return r.rows[0];
  }

  async get(id: string) {
    const c = await this.own(id);
    await this.db.query(
      `update public.assistant_conversations set staff_unread = false where id = $1::uuid`,
      [id],
    );
    const m = await this.db.query<Parameters<typeof messageView>[0]>(
      `select id::text, author, staff_name, body, cards, created_at from public.assistant_messages
        where conversation_id = $1::uuid order by assistant_messages.id limit 300`,
      [id],
    );
    return {
      id: c.id,
      status: c.status,
      reason: c.handoff_reason,
      orderNumber: c.order_number,
      trackingToken: c.tracking_token,
      storeName: c.store_name,
      messages: m.rows.map(messageView),
    };
  }

  async reply(op: PlatformPrincipal, id: string, input: { text?: unknown }) {
    await this.own(id);
    const text = typeof input?.text === 'string' ? input.text.trim() : '';
    if (!text || text.length > 1000)
      throw new BadRequestException(
        'Escribe un mensaje de hasta 1000 caracteres.',
      );
    const name = `${op.displayName.trim().split(/\s+/)[0] || 'Equipo'}, de FastPay`;
    await this.db.query(
      `with m as (insert into public.assistant_messages (conversation_id, author, staff_name, body)
                  values ($1::uuid, 'STAFF', $2, $3))
       update public.assistant_conversations
          set status = 'HANDOFF', staff_unread = false, last_message_at = now()
        where id = $1::uuid`,
      [id, name, text],
    );
    return this.get(id);
  }

  async close(id: string) {
    await this.own(id);
    await this.db.query(
      `with m as (insert into public.assistant_messages (conversation_id, author, body)
                  values ($1::uuid, 'SYSTEM', 'El equipo de FastPay cerró esta conversación. Si necesitas algo más, escríbenos aquí.'))
       update public.assistant_conversations set status = 'CLOSED', staff_unread = false, last_message_at = now()
        where id = $1::uuid`,
      [id],
    );
    return this.get(id);
  }
}
