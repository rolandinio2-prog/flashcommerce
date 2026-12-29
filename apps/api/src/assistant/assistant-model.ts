import Anthropic from '@anthropic-ai/sdk';
import type {
  BetaContentBlock,
  BetaContentBlockParam,
  BetaMessageParam,
  BetaTextBlockParam,
  BetaTool,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

/**
 * Who answers the buyer chat (design/chat/PLAN.md). ASSISTANT_PROVIDER decides:
 * - unset: the assistant is off; the chat only reaches a person of the store;
 * - `simulated`: fixed answers that still use the tools. Local and staging only;
 * - `anthropic`: Claude, with ANTHROPIC_API_KEY.
 */
export type AssistantMode = 'off' | 'simulated' | 'anthropic';

export const ASSISTANT_MODEL = 'claude-opus-5-5';

export interface ModelTurn {
  content: BetaContentBlock[];
  stop: string;
  model: string;
  usage: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
  };
}

export interface ModelRequest {
  system: BetaTextBlockParam[];
  tools: BetaTool[];
  messages: BetaMessageParam[];
}

const env = (name: string) => (process.env[name] ?? '').trim();

/** USD per million tokens; a model not listed is priced as Opus 5.5 (the fallback can be another model). */
const PRICES: Record<
  string,
  { input: number; output: number; cacheRead: number; cacheWrite: number }
> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-sonnet-5-5': {
    input: 2,
    output: 10,
    cacheRead: 0.1,
    cacheWrite: 2.5,
  },
};

/** Cost in millionths of a dollar. */
export function costMicroUsd(model: string, u: ModelTurn['usage']) {
  const p = PRICES[model] ?? PRICES[ASSISTANT_MODEL];
  return Math.round(
    u.input * p.input +
      u.output * p.output +
      u.cacheRead * p.cacheRead +
      u.cacheWrite * p.cacheWrite,
  );
}

@Injectable()
export class AssistantModel implements OnModuleInit {
  private readonly logger = new Logger(AssistantModel.name);
  private client: Anthropic | undefined;
  mode: AssistantMode = 'off';

  onModuleInit() {
    const mode = env('ASSISTANT_PROVIDER').toLowerCase();
    if (!['', 'simulated', 'anthropic'].includes(mode))
      throw new Error(
        'ASSISTANT_PROVIDER must be empty, simulated or anthropic',
      );
    const production =
      process.env.NODE_ENV === 'production' &&
      process.env.FLASH_DEPLOYMENT !== 'staging';
    if (production && mode === 'simulated')
      throw new Error(
        'ASSISTANT_PROVIDER=simulated is not allowed in production',
      );
    if (mode === 'anthropic') {
      if (!env('ANTHROPIC_API_KEY'))
        throw new Error('ANTHROPIC_API_KEY is required');
      this.client = new Anthropic({ maxRetries: 2, timeout: 60_000 });
    }
    this.mode = (mode || 'off') as AssistantMode;
    if (this.mode !== 'off') this.logger.log(`Buyer assistant: ${this.mode}`);
  }

  async turn(request: ModelRequest): Promise<ModelTurn> {
    if (this.mode === 'simulated') return simulatedTurn(request);
    if (!this.client) throw new Error('The assistant is off');
    const r = await this.client.beta.messages.create({
      model: ASSISTANT_MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      thinking: { type: 'adaptive' },
      output_config: { effort: 'low' },
      system: request.system,
      tools: request.tools,
      messages: request.messages,
    });
    return {
      content: r.content,
      stop: r.stop_reason ?? 'end_turn',
      model: r.model,
      usage: {
        input: r.usage.input_tokens,
        output: r.usage.output_tokens,
        cacheRead: r.usage.cache_read_input_tokens ?? 0,
        cacheWrite: r.usage.cache_creation_input_tokens ?? 0,
      },
    };
  }
}

/**
 * Local and staging: answers like the real assistant would, through the same tools, without calling Claude.
 * «persona» hands the chat to the store, «pedido» looks at the buyer's orders, anything else searches products.
 */
function simulatedTurn(request: ModelRequest): ModelTurn {
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const last = request.messages[request.messages.length - 1];
  const blocks: BetaContentBlockParam[] =
    typeof last.content === 'string' ? [] : (last.content ?? []);
  const result = blocks.find((b) => b.type === 'tool_result');
  const say = (text: string): ModelTurn => ({
    content: [{ type: 'text', text, citations: null }],
    stop: 'end_turn',
    model: 'simulated',
    usage,
  });
  const use = (name: string, input: Record<string, unknown>): ModelTurn => ({
    content: [
      {
        type: 'tool_use',
        id: `sim_${name}_${Date.now()}`,
        name,
        input,
        caller: { type: 'direct' },
      },
    ],
    stop: 'tool_use',
    model: 'simulated',
    usage,
  });
  if (result && result.type === 'tool_result') {
    const text =
      typeof result.content === 'string'
        ? result.content
        : JSON.stringify(result.content);
    const prior = request.messages[request.messages.length - 2];
    const call = Array.isArray(prior.content)
      ? (prior.content as BetaContentBlockParam[]).find(
          (b) => b.type === 'tool_use',
        )
      : undefined;
    const name = call && call.type === 'tool_use' ? call.name : '';
    if (name === 'hand_off')
      return say(
        request.tools.some((t) => t.name === 'search_products')
          ? 'Listo. Le pasé tu conversación a la tienda; una persona te responde aquí.'
          : 'Listo. Le pasé tu conversación al equipo de FastPay; una persona te responde aquí.',
      );
    if (name === 'list_my_orders') {
      const orders = JSON.parse(text) as { orderNumber: string }[];
      if (!orders.length)
        return say(
          'No encuentro pedidos tuyos en esta tienda desde este teléfono.',
        );
      return use('show_order', { order_number: orders[0].orderNumber });
    }
    if (name === 'show_order')
      return say('Aquí tienes el estado de tu pedido.');
    if (name === 'search_products') {
      const found = JSON.parse(text) as { id: string; name: string }[];
      if (!found.length)
        return say(
          'No encontré ese producto en esta tienda. ¿Buscas algo parecido?',
        );
      return use('show_products', {
        product_ids: found.slice(0, 2).map((p) => p.id),
      });
    }
    if (name === 'show_products')
      return say('Te muestro lo que encontré. Toca «Agregar» para elegirlo.');
    return say('Listo.');
  }
  const userText = blocks
    .filter((b) => b.type === 'text')
    .map((b) => (b.type === 'text' ? b.text : ''))
    .filter((t) => !t.startsWith('['))
    .slice(-1)
    .join(' ')
    .toLowerCase();
  if (userText.includes('persona') || userText.includes('reclamo'))
    return use('hand_off', {
      kind: 'COMPLAINT',
      reason: 'El comprador pidió hablar con una persona.',
      order_number: null,
    });
  if (!request.tools.some((t) => t.name === 'search_products'))
    return say(
      userText.includes('pedido')
        ? 'Tu pedido está en la tienda donde compraste. Ábrela y entra a «Mis pedidos».'
        : 'Con FastPay pagas con QR desde la app de tu banco o en efectivo al recibir. ¿Te ayudo con algo más?',
    );
  if (userText.includes('pedido')) return use('list_my_orders', {});
  return use('search_products', {
    query: userText.includes('recomiend') ? '' : userText.slice(0, 60),
    max_price: null,
  });
}
