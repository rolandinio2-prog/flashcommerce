import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import type {
  BetaContentBlockParam,
  BetaMessageParam,
  BetaToolResultBlockParam,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { CatalogService } from '../commerce/catalog/catalog.service';
import { OrderTrackingService } from '../commerce/order/order-tracking.service';
import { DatabaseService } from '../core/database/database.service';
import {
  AssistantModel,
  costMicroUsd,
  type ModelTurn,
} from './assistant-model';
import {
  ORDER_TOOLS,
  STORE_TOOLS,
  type AssistantCard,
} from './assistant-tools';
import { assistantRules, storeContext } from './assistant-prompt';

/** Pilot (design/chat/PLAN.md): conversations a store gets each month for free. */
export const STORE_MONTHLY_CONVERSATIONS = 100;
const FASTPAY_MONTHLY_CONVERSATIONS = 2000;
const MAX_BUYER_MESSAGES = 60;
const MAX_TOOL_ROUNDS = 6;
const HISTORY_MESSAGES = 40;
const RETENTION_DAYS = 180;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ASSISTANT_COPY = {
  quotaOut:
    'El asistente virtual ya respondió todas las consultas de este mes. Le pasé tu mensaje a la tienda y una persona te responde aquí.',
  off: 'Le pasé tu mensaje a la tienda y una persona te responde aquí.',
  failed:
    'No pude responder ahora. Le pasé tu mensaje a la tienda y una persona te responde aquí.',
  fastpayOff:
    'Le pasé tu mensaje al equipo de FastPay y una persona te responde aquí.',
  fastpayFailed:
    'No pude responder ahora. Le pasé tu mensaje al equipo de FastPay y una persona te responde aquí.',
};

interface ConversationRow {
  id: string;
  tenant_id: string | null;
  branch_id: string | null;
  tenant_code: string | null;
  branch_code: string | null;
  access_hash: string;
  status: 'BOT' | 'HANDOFF' | 'CLOSED';
  ai_enabled: boolean;
}

interface MessageRow {
  id: string;
  author: 'BUYER' | 'ASSISTANT' | 'STAFF' | 'SYSTEM';
  staff_name: string | null;
  body: string;
  cards: AssistantCard[];
  created_at: string;
}

type Catalog = Awaited<ReturnType<CatalogService['getCatalog']>>;
type Tracking = Awaited<ReturnType<OrderTrackingService['getOrderTracking']>>;

const hash = (token: string) =>
  createHash('sha256').update(token).digest('hex');
const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export const messageView = (m: MessageRow) => ({
  id: Number(m.id),
  author: m.author,
  staffName: m.staff_name,
  body: m.body,
  cards: m.cards,
  createdAt: m.created_at,
});

/** The buyer chat (design/chat/PLAN.md, stage C1). */
@Injectable()
export class AssistantService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(AssistantService.name);
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly db: DatabaseService,
    private readonly model: AssistantModel,
    private readonly catalog: CatalogService,
    private readonly tracking: OrderTrackingService,
  ) {}

  onApplicationBootstrap() {
    // Conversations are kept 180 days (Política de privacidad).
    this.timer = setInterval(() => void this.purge(), 6 * 60 * 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async purge() {
    try {
      await this.db.query(
        `delete from public.assistant_conversations where last_message_at < now() - make_interval(days => $1)`,
        [RETENTION_DAYS],
      );
    } catch (error) {
      this.logger.error(
        `ASSISTANT_PURGE_FAILED: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

  status() {
    return { available: this.model.mode !== 'off' };
  }

  /** Opens a chat with a store branch, or with FastPay support when no store is given. */
  async open(input: { tenant?: unknown; branch?: unknown }) {
    const tenant = typeof input?.tenant === 'string' ? input.tenant.trim() : '';
    const branch = typeof input?.branch === 'string' ? input.branch.trim() : '';
    let tenantId: string | null = null;
    let branchId: string | null = null;
    if (tenant || branch) {
      const r = await this.db.query<{ tenant_id: string; branch_id: string }>(
        `select t.id::text as tenant_id, b.id::text as branch_id
           from public.tenants t join public.branches b on b.tenant_id = t.id
          where t.code = $1 and b.code = $2 and t.status = 'ACTIVE' and b.status = 'ACTIVE'`,
        [tenant, branch],
      );
      if (!r.rowCount) throw new NotFoundException('Tienda no encontrada.');
      ({ tenant_id: tenantId, branch_id: branchId } = r.rows[0]);
    }
    const token = randomBytes(32).toString('base64url');
    const r = await this.db.query<{ id: string }>(
      `insert into public.assistant_conversations (tenant_id, branch_id, access_hash)
       values ($1::uuid, $2::uuid, $3) returning id::text`,
      [tenantId, branchId, hash(token)],
    );
    return {
      id: r.rows[0].id,
      token,
      status: 'BOT',
      assistant: this.model.mode !== 'off',
    };
  }

  private async access(id: string, token: unknown) {
    if (!UUID.test(id) || typeof token !== 'string' || token.length < 20)
      throw new NotFoundException('Conversación no encontrada.');
    const r = await this.db.query<ConversationRow>(
      `select c.id::text, c.tenant_id::text, c.branch_id::text, t.code as tenant_code, b.code as branch_code,
              c.access_hash, c.status, c.ai_enabled
         from public.assistant_conversations c
         left join public.tenants t on t.id = c.tenant_id
         left join public.branches b on b.id = c.branch_id
        where c.id = $1::uuid`,
      [id],
    );
    const row = r.rows[0];
    const given = Buffer.from(hash(token));
    if (!row || !timingSafeEqual(given, Buffer.from(row.access_hash)))
      throw new NotFoundException('Conversación no encontrada.');
    return row;
  }

  private async messagesAfter(id: string, after: number) {
    const r = await this.db.query<MessageRow>(
      `select id::text, author, staff_name, body, cards, created_at from public.assistant_messages
        where conversation_id = $1::uuid and id > $2 order by assistant_messages.id limit 200`,
      [id, after],
    );
    return r.rows.map(messageView);
  }

  async read(id: string, token: unknown, afterInput: unknown) {
    const c = await this.access(id, token);
    const after = Number(afterInput);
    return {
      status: c.status,
      assistant: c.ai_enabled && this.model.mode !== 'off',
      messages: await this.messagesAfter(
        id,
        Number.isInteger(after) && after > 0 ? after : 0,
      ),
    };
  }

  async send(
    id: string,
    token: unknown,
    input: { text?: unknown; orders?: unknown; after?: unknown },
  ) {
    const c = await this.access(id, token);
    const text = typeof input?.text === 'string' ? input.text.trim() : '';
    if (!text || text.length > 1000)
      throw new BadRequestException(
        'Escribe un mensaje de hasta 1000 caracteres.',
      );
    const orders = Array.isArray(input?.orders)
      ? input.orders
          .filter((o): o is string => typeof o === 'string' && UUID.test(o))
          .slice(0, 10)
      : [];
    const after = Number(input?.after);
    const count = await this.db.query<{ n: number }>(
      `select count(*)::int as n from public.assistant_messages where conversation_id = $1::uuid and author = 'BUYER'`,
      [id],
    );
    const buyerMessages = count.rows[0].n;
    if (buyerMessages >= MAX_BUYER_MESSAGES)
      throw new HttpException(
        'Esta conversación es muy larga. Empieza una nueva.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const lock = await this.db.query(
      `update public.assistant_conversations set busy_until = now() + interval '120 seconds'
        where id = $1::uuid and (busy_until is null or busy_until < now()) returning id`,
      [id],
    );
    if (!lock.rowCount)
      throw new ConflictException('Espera la respuesta a tu mensaje anterior.');
    try {
      await this.db.query(
        `with m as (insert into public.assistant_messages (conversation_id, author, body) values ($1::uuid, 'BUYER', $2))
         update public.assistant_conversations
            set last_message_at = now(), status = case when status = 'CLOSED' then 'BOT' else status end,
                staff_unread = (status = 'HANDOFF')
          where id = $1::uuid`,
        [id, text],
      );
      const status = c.status === 'CLOSED' ? 'BOT' : c.status;
      if (status === 'BOT') await this.answer(c, buyerMessages === 0, orders);
    } finally {
      await this.db.query(
        `update public.assistant_conversations set busy_until = null where id = $1::uuid`,
        [id],
      );
    }
    const now = await this.db.query<{ status: string; ai_enabled: boolean }>(
      `select status, ai_enabled from public.assistant_conversations where id = $1::uuid`,
      [id],
    );
    return {
      status: now.rows[0].status,
      assistant: now.rows[0].ai_enabled && this.model.mode !== 'off',
      messages: await this.messagesAfter(
        id,
        Number.isInteger(after) && after > 0 ? after : 0,
      ),
    };
  }

  private async system(
    c: ConversationRow,
    body: string,
    handoffInput: boolean,
  ) {
    const handoff = handoffInput;
    await this.db.query(
      `with m as (insert into public.assistant_messages (conversation_id, author, body) values ($1::uuid, 'SYSTEM', $2))
       update public.assistant_conversations
          set last_message_at = now(),
              status = case when $3 then 'HANDOFF' else status end,
              handoff_at = case when $3 and handoff_at is null then now() else handoff_at end,
              staff_unread = staff_unread or $3
        where id = $1::uuid`,
      [c.id, body, handoff],
    );
  }

  /** Counts the conversation in the month of its store; false once the pilot quota is used up. */
  private async countConversation(c: ConversationRow) {
    const scope = c.tenant_id ? `tenant:${c.tenant_id}` : 'fastpay';
    const limit = c.tenant_id
      ? STORE_MONTHLY_CONVERSATIONS
      : FASTPAY_MONTHLY_CONVERSATIONS;
    const r = await this.db.query<{ conversations: number }>(
      `insert into public.assistant_usage (scope, month, conversations)
       values ($1, date_trunc('month', now() at time zone 'America/La_Paz')::date, 1)
       on conflict (scope, month) do update set conversations = assistant_usage.conversations + 1
         where assistant_usage.conversations < $2
       returning conversations`,
      [scope, limit],
    );
    return r.rowCount === 1;
  }

  private async addUsage(c: ConversationRow, turn: ModelTurn) {
    const scope = c.tenant_id ? `tenant:${c.tenant_id}` : 'fastpay';
    const u = turn.usage;
    await this.db.query(
      `insert into public.assistant_usage (scope, month, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_micro_usd)
       values ($1, date_trunc('month', now() at time zone 'America/La_Paz')::date, $2, $3, $4, $5, $6)
       on conflict (scope, month) do update set
         input_tokens = assistant_usage.input_tokens + excluded.input_tokens,
         output_tokens = assistant_usage.output_tokens + excluded.output_tokens,
         cache_read_tokens = assistant_usage.cache_read_tokens + excluded.cache_read_tokens,
         cache_write_tokens = assistant_usage.cache_write_tokens + excluded.cache_write_tokens,
         cost_micro_usd = assistant_usage.cost_micro_usd + excluded.cost_micro_usd`,
      [
        scope,
        u.input,
        u.output,
        u.cacheRead,
        u.cacheWrite,
        costMicroUsd(turn.model, u),
      ],
    );
  }

  private async answer(
    c: ConversationRow,
    first: boolean,
    orderTokens: string[],
  ) {
    const handTo = c.tenant_id ? ASSISTANT_COPY.off : ASSISTANT_COPY.fastpayOff;
    if (!c.ai_enabled || this.model.mode === 'off')
      return this.system(c, handTo, true);
    if (first && !(await this.countConversation(c))) {
      await this.db.query(
        `update public.assistant_conversations set ai_enabled = false where id = $1::uuid`,
        [c.id],
      );
      return this.system(
        c,
        c.tenant_id ? ASSISTANT_COPY.quotaOut : ASSISTANT_COPY.fastpayOff,
        true,
      );
    }
    try {
      await this.run(c, orderTokens);
    } catch (error) {
      this.logger.error(
        `ASSISTANT_TURN_FAILED: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      await this.system(
        c,
        c.tenant_id ? ASSISTANT_COPY.failed : ASSISTANT_COPY.fastpayFailed,
        true,
      );
    }
  }

  private async history(id: string): Promise<BetaMessageParam[]> {
    const r = await this.db.query<MessageRow>(
      `select id::text, author, staff_name, body, cards, created_at from (select * from public.assistant_messages
        where conversation_id = $1::uuid order by id desc limit $2) m order by m.id`,
      [id, HISTORY_MESSAGES],
    );
    const out: BetaMessageParam[] = [];
    for (const m of r.rows) {
      const role = m.author === 'ASSISTANT' ? 'assistant' : 'user';
      const text =
        m.author === 'STAFF'
          ? `[Mensaje de ${m.staff_name ?? 'la tienda'}, una persona de la tienda]: ${m.body}`
          : m.author === 'SYSTEM'
            ? `[Aviso del sistema]: ${m.body}`
            : m.body;
      const prev = out[out.length - 1];
      if (prev && prev.role === role && Array.isArray(prev.content))
        prev.content.push({ type: 'text', text });
      else out.push({ role, content: [{ type: 'text', text }] });
    }
    while (out.length && out[0].role !== 'user') out.shift();
    return out;
  }

  private async run(c: ConversationRow, orderTokens: string[]) {
    let catalog: Catalog | null = null;
    const loadCatalog = async () =>
      (catalog ??=
        c.tenant_code && c.branch_code
          ? await this.catalog.getCatalog(c.tenant_code, c.branch_code)
          : null);
    let orders: Tracking[] | null = null;
    const loadOrders = async () => {
      if (orders) return orders;
      const found = await Promise.all(
        orderTokens.map((t) =>
          this.tracking.getOrderTracking(t).catch(() => null),
        ),
      );
      orders = found.filter(
        (o): o is Tracking =>
          !!o && (!c.tenant_code || o.tenant.code === c.tenant_code),
      );
      return orders;
    };
    const store = c.tenant_id ? await loadCatalog() : null;
    const system = [
      {
        type: 'text' as const,
        text: assistantRules(!!c.tenant_id),
        cache_control: { type: 'ephemeral' as const },
      },
      { type: 'text' as const, text: storeContext(store) },
    ];
    // FastPay help sees no orders: each one belongs to its store.
    const tools = c.tenant_id
      ? [...STORE_TOOLS, ...ORDER_TOOLS]
      : ORDER_TOOLS.filter(
          (t) => t.name !== 'list_my_orders' && t.name !== 'show_order',
        );
    const messages = await this.history(c.id);
    const cards: AssistantCard[] = [];
    let handoff: { kind: string; reason: string; order: string | null } | null =
      null;
    const texts: string[] = [];

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const turn = await this.model.turn({ system, tools, messages });
      await this.addUsage(c, turn);
      for (const b of turn.content)
        if (b.type === 'text' && b.text.trim()) texts.push(b.text.trim());
      if (turn.stop === 'refusal') break;
      const calls = turn.content.filter((b) => b.type === 'tool_use');
      if (turn.stop !== 'tool_use' || !calls.length) break;
      messages.push({
        role: 'assistant',
        content: turn.content as BetaContentBlockParam[],
      });
      const results: BetaToolResultBlockParam[] = [];
      for (const call of calls) {
        if (call.type !== 'tool_use') continue;
        const input = (call.input ?? {}) as Record<string, unknown>;
        let result: unknown;
        try {
          result = await this.tool(call.name, input, {
            loadCatalog,
            loadOrders,
            cards,
          });
          if (call.name === 'hand_off')
            handoff = {
              kind: typeof input.kind === 'string' ? input.kind : 'OTHER',
              reason: (typeof input.reason === 'string'
                ? input.reason
                : ''
              ).slice(0, 300),
              order:
                typeof input.order_number === 'string'
                  ? input.order_number
                  : null,
            };
        } catch (error) {
          result = {
            error: error instanceof Error ? error.message : 'No se pudo.',
          };
        }
        results.push({
          type: 'tool_result',
          tool_use_id: call.id,
          content: JSON.stringify(result),
        });
      }
      messages.push({ role: 'user', content: results });
    }

    const body =
      texts.join('\n\n').slice(0, 2000) ||
      (handoff
        ? c.tenant_id
          ? ASSISTANT_COPY.off
          : ASSISTANT_COPY.fastpayOff
        : '');
    if (!body && !cards.length) {
      await this.system(
        c,
        c.tenant_id ? ASSISTANT_COPY.failed : ASSISTANT_COPY.fastpayFailed,
        true,
      );
      return;
    }
    let orderId: string | null = null;
    if (handoff?.order) {
      const o = (await loadOrders()).find(
        (x) => x.orderNumber === handoff.order,
      );
      if (o) {
        const r = await this.db.query<{ id: string }>(
          `select id::text from public.orders where tracking_token = $1::uuid`,
          [o.trackingToken],
        );
        orderId = r.rows[0]?.id ?? null;
      }
    }
    await this.db.query(
      `with m as (insert into public.assistant_messages (conversation_id, author, body, cards)
                  values ($1::uuid, 'ASSISTANT', $2, $3::jsonb))
       update public.assistant_conversations set
         last_message_at = now(),
         status = case when $4 then 'HANDOFF' else status end,
         handoff_at = case when $4 then now() else handoff_at end,
         handoff_reason = case when $4 then $5 else handoff_reason end,
         order_id = coalesce($6::uuid, order_id),
         staff_unread = staff_unread or $4
       where id = $1::uuid`,
      [
        c.id,
        body || ' ',
        JSON.stringify(cards),
        !!handoff,
        handoff ? `${handoff.kind}: ${handoff.reason}` : null,
        orderId,
      ],
    );
  }

  private async tool(
    name: string,
    input: Record<string, unknown>,
    ctx: {
      loadCatalog: () => Promise<Catalog | null>;
      loadOrders: () => Promise<Tracking[]>;
      cards: AssistantCard[];
    },
  ): Promise<unknown> {
    if (name === 'search_products' || name === 'show_products') {
      const catalog = await ctx.loadCatalog();
      if (!catalog) return [];
      const all = catalog.categories.flatMap((cat) =>
        cat.products.map((p) => ({ p, category: cat.name })),
      );
      const top = all
        .filter(({ p }) => !p.garnishParentId && !p.presentationParentId)
        .map(({ p, category }) => {
          const children = all.filter(
            ({ p: x }) => x.presentationParentId === p.id && x.available,
          );
          const prices = children.map(({ p: x }) => x.price);
          const fromPrice = p.hasPresentations && prices.length > 0;
          return {
            id: p.id,
            name: p.name,
            category,
            description: p.description ? p.description.slice(0, 140) : null,
            price: fromPrice ? Math.min(...prices) : p.price,
            fromPrice,
            available: p.available,
            imageUrl: p.imageUrl ?? p.photos?.[0]?.url ?? null,
          };
        });
      if (name === 'show_products') {
        const ids = Array.isArray(input.product_ids)
          ? input.product_ids.slice(0, 3)
          : [];
        for (const id of ids) {
          const p = top.find((x) => x.id === id);
          if (
            p &&
            !ctx.cards.some((k) => k.type === 'product' && k.productId === p.id)
          )
            ctx.cards.push({
              type: 'product',
              productId: p.id,
              name: p.name,
              description: p.description,
              price: p.price,
              fromPrice: p.fromPrice,
              imageUrl: p.imageUrl,
              available: p.available,
            });
        }
        return { shown: ctx.cards.filter((k) => k.type === 'product').length };
      }
      const words = plain(typeof input.query === 'string' ? input.query : '')
        .split(/\s+/)
        .filter((w) => w.length > 2);
      const max = typeof input.max_price === 'number' ? input.max_price : null;
      return top
        .map((p) => {
          const hay = plain(`${p.name} ${p.category} ${p.description ?? ''}`);
          return {
            p,
            score: words.length
              ? words.filter((w) => hay.includes(w)).length
              : 1,
          };
        })
        .filter(({ p, score }) => score > 0 && (max === null || p.price <= max))
        .sort(
          (a, b) =>
            Number(b.p.available) - Number(a.p.available) || b.score - a.score,
        )
        .slice(0, 8)
        .map(({ p }) => ({
          id: p.id,
          name: p.name,
          category: p.category,
          description: p.description,
          price: p.price,
          fromPrice: p.fromPrice,
          available: p.available,
        }));
    }
    if (name === 'list_my_orders') {
      return (await ctx.loadOrders()).slice(0, 10).map((o) => ({
        orderNumber: o.orderNumber,
        store: o.tenant.name,
        type: o.orderType,
        status: o.status,
        paymentStatus: o.paymentStatus,
        total: o.totals.total,
        items: o.items
          .map((i) => `${i.quantity} x ${i.product.name}`)
          .slice(0, 10),
        createdAt: o.createdAt,
        refund: o.refund
          ? { amount: o.refund.amount, paidAt: o.refund.paidAt }
          : null,
      }));
    }
    if (name === 'show_order') {
      const o = (await ctx.loadOrders()).find(
        (x) => x.orderNumber === String(input.order_number).replace('#', ''),
      );
      if (!o) return { error: 'Ese pedido no está entre los del comprador.' };
      if (!ctx.cards.some((k) => k.type === 'order'))
        ctx.cards.push({
          type: 'order',
          orderNumber: o.orderNumber,
          trackingToken: o.trackingToken,
          tenantName: o.tenant.name,
          status: o.status,
          total: o.totals.total,
        });
      return { shown: true };
    }
    if (name === 'suggest_replies') {
      const options = (Array.isArray(input.options) ? input.options : [])
        .filter((x): x is string => typeof x === 'string' && !!x.trim())
        .map((x) => x.trim().slice(0, 40))
        .slice(0, 4);
      if (options.length && !ctx.cards.some((k) => k.type === 'replies'))
        ctx.cards.push({ type: 'replies', options });
      return { shown: options.length };
    }
    if (name === 'hand_off') return { handedOff: true };
    return { error: 'Herramienta desconocida.' };
  }
}
