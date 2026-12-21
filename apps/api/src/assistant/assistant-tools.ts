import type { BetaTool } from '@anthropic-ai/sdk/resources/beta/messages/messages';

/** What a card under an assistant message shows (design/app/fastpay-app.pen, «Asistente, …»). */
export type AssistantCard =
  | {
      type: 'product';
      productId: string;
      name: string;
      description: string | null;
      price: number;
      fromPrice: boolean;
      imageUrl: string | null;
      available: boolean;
    }
  | {
      type: 'order';
      orderNumber: string;
      trackingToken: string;
      tenantName: string;
      status: string;
      total: number;
    }
  | { type: 'replies'; options: string[] };

const object = (properties: Record<string, unknown>) => ({
  type: 'object' as const,
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

/** Tools of a store's assistant. The FastPay assistant gets the same list without the product tools. */
export const STORE_TOOLS: BetaTool[] = [
  {
    name: 'search_products',
    description:
      'Busca productos de esta tienda por nombre, ingrediente, talla o tipo. Devuelve hasta 8 con id, nombre, precio («fromPrice» indica que el precio es «desde») y si están disponibles. Úsala antes de recomendar o hablar de precios: nunca inventes productos ni precios. Para ver todo el menú, busca con query vacía.',
    input_schema: object({
      query: {
        type: 'string',
        description:
          'Lo que busca el comprador, en sus palabras. Vacío para todo.',
      },
      max_price: {
        type: ['number', 'null'],
        description: 'Precio máximo en Bs por unidad, o null.',
      },
    }),
    strict: true,
  },
  {
    name: 'show_products',
    description:
      'Muestra al comprador tarjetas de hasta 3 productos con foto, precio y el botón «Agregar». Úsala cuando recomiendes productos concretos, con ids que devolvió search_products.',
    input_schema: object({
      product_ids: {
        type: 'array',
        items: { type: 'string' },
        description: 'Ids de search_products.',
      },
    }),
    strict: true,
  },
];

export const ORDER_TOOLS: BetaTool[] = [
  {
    name: 'list_my_orders',
    description:
      'Lista los pedidos que este comprador hizo desde este teléfono (los de «Mis pedidos»), con número, tienda, estado, pago, total y fecha. Úsala cuando pregunte por un pedido. No hay forma de ver pedidos de otras personas.',
    input_schema: object({}),
    strict: true,
  },
  {
    name: 'show_order',
    description:
      'Muestra la tarjeta de un pedido con su estado y el botón «Ver seguimiento».',
    input_schema: object({
      order_number: {
        type: 'string',
        description: 'Número de pedido de list_my_orders, sin «#».',
      },
    }),
    strict: true,
  },
  {
    name: 'suggest_replies',
    description:
      'Muestra de 2 a 4 respuestas cortas que el comprador puede tocar (por ejemplo, las formas de resolver un reclamo o «Enviar a mi dirección» y «Lo recojo»). Cada una con menos de 40 caracteres.',
    input_schema: object({
      options: { type: 'array', items: { type: 'string' } },
    }),
    strict: true,
  },
  {
    name: 'hand_off',
    description:
      'Pasa la conversación a una persona. Úsala cuando el comprador lo pida, cuando haga un reclamo que la tienda debe resolver (falta algo, llegó mal, quiere una devolución o un cambio), o cuando no puedas ayudarle. La persona ve toda la conversación, así que el comprador no tiene que repetir nada. Después de usarla ya no respondes en esta conversación.',
    input_schema: object({
      kind: {
        type: 'string',
        enum: ['COMPLAINT', 'REFUND', 'QUESTION', 'OTHER'],
      },
      reason: {
        type: 'string',
        description: 'Resumen de una línea para la persona que atiende.',
      },
      order_number: {
        type: ['string', 'null'],
        description: 'El pedido del que se trata, o null.',
      },
    }),
    strict: true,
  },
];
