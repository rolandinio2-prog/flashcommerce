import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { DatabaseService } from '../core/database/database.service';
import type { StaffSessionPrincipal } from '../core/staff/staff.types';
import { messageView } from './assistant.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ops «Mensajes» (design/chat/PLAN.md, stage C3): the chats the assistant handed to the store. */
@Injectable()
export class AssistantInboxService {
  constructor(private readonly db: DatabaseService) {}

  async list(staff: StaffSessionPrincipal) {
    const r = await this.db.query<{
      id: string;
      status: string;
      handoff_reason: string | null;
      staff_unread: boolean;
      last_message_at: string;
      order_number: string | null;
      last_body: string | null;
      last_author: string | null;
    }>(
      `select c.id::text, c.status, c.handoff_reason, c.staff_unread, c.last_message_at,
              o.order_number::text, m.body as last_body, m.author as last_author
         from public.assistant_conversations c
         left join public.orders o on o.id = c.order_id
         left join lateral (select body, author from public.assistant_messages
                             where conversation_id = c.id order by id desc limit 1) m on true
        where c.tenant_id = $1::uuid and c.branch_id = $2::uuid and c.handoff_at is not null
        order by (c.status = 'HANDOFF' and c.staff_unread) desc, (c.status = 'HANDOFF') desc, c.last_message_at desc
        limit 100`,
      [staff.tenantId, staff.branchId],
    );
    return {
      conversations: r.rows.map((c) => ({
        id: c.id,
        status: c.status,
        reason: c.handoff_reason,
        unread: c.staff_unread,
        lastMessageAt: c.last_message_at,
        orderNumber: c.order_number,
        lastMessage: c.last_body,
        lastAuthor: c.last_author,
      })),
    };
  }

  async unread(staff: StaffSessionPrincipal) {
    const r = await this.db.query<{ n: number }>(
      `select count(*)::int as n from public.assistant_conversations
        where tenant_id = $1::uuid and branch_id = $2::uuid and status = 'HANDOFF' and staff_unread`,
      [staff.tenantId, staff.branchId],
    );
    return { unread: r.rows[0].n };
  }

  private async own(staff: StaffSessionPrincipal, id: string) {
    if (!UUID.test(id))
      throw new NotFoundException('Conversación no encontrada.');
    const r = await this.db.query<{
      id: string;
      status: string;
      handoff_reason: string | null;
      order_number: string | null;
      tracking_token: string | null;
    }>(
      `select c.id::text, c.status, c.handoff_reason, o.order_number::text, o.tracking_token::text
         from public.assistant_conversations c left join public.orders o on o.id = c.order_id
        where c.id = $1::uuid and c.tenant_id = $2::uuid and c.branch_id = $3::uuid and c.handoff_at is not null`,
      [id, staff.tenantId, staff.branchId],
    );
    if (!r.rowCount) throw new NotFoundException('Conversación no encontrada.');
    return r.rows[0];
  }

  async get(staff: StaffSessionPrincipal, id: string) {
    const c = await this.own(staff, id);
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
      messages: m.rows.map(messageView),
    };
  }

  async reply(
    staff: StaffSessionPrincipal,
    id: string,
    input: { text?: unknown },
  ) {
    await this.own(staff, id);
    const text = typeof input?.text === 'string' ? input.text.trim() : '';
    if (!text || text.length > 1000)
      throw new BadRequestException(
        'Escribe un mensaje de hasta 1000 caracteres.',
      );
    const name = staff.firstName?.trim() || staff.displayName;
    await this.db.query(
      `with m as (insert into public.assistant_messages (conversation_id, author, staff_user_id, staff_name, body)
                  values ($1::uuid, 'STAFF', $2::uuid, $3, $4))
       update public.assistant_conversations
          set status = 'HANDOFF', staff_unread = false, last_message_at = now()
        where id = $1::uuid`,
      [id, staff.userId, name, text],
    );
    return this.get(staff, id);
  }

  async close(staff: StaffSessionPrincipal, id: string) {
    await this.own(staff, id);
    await this.db.query(
      `with m as (insert into public.assistant_messages (conversation_id, author, body)
                  values ($1::uuid, 'SYSTEM', 'La tienda cerró esta conversación. Si necesitas algo más, escríbenos aquí.'))
       update public.assistant_conversations set status = 'CLOSED', staff_unread = false, last_message_at = now()
        where id = $1::uuid`,
      [id],
    );
    return this.get(staff, id);
  }
}
