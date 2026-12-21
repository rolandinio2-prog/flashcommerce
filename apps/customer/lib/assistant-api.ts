import { apiRequest } from "./flash-api";

/* Buyer chat (design/chat/PLAN.md). The conversation is reached with its id and a token kept on this phone. */

export type AssistantAuthor = "BUYER" | "ASSISTANT" | "STAFF" | "SYSTEM";
export type AssistantCard =
  | { type: "product"; productId: string; name: string; description: string | null; price: number; fromPrice: boolean; imageUrl: string | null; available: boolean }
  | { type: "order"; orderNumber: string; trackingToken: string; tenantName: string; status: string; total: number }
  | { type: "replies"; options: string[] };
export interface AssistantMessage { id: number; author: AssistantAuthor; staffName: string | null; body: string; cards: AssistantCard[]; createdAt: string }
export interface AssistantState { status: "BOT" | "HANDOFF" | "CLOSED"; assistant: boolean; messages: AssistantMessage[] }
export interface AssistantConversation { id: string; token: string }

const header = (c: AssistantConversation) => ({ "X-Chat-Token": c.token });

export const assistantAvailable = (signal?: AbortSignal) =>
  apiRequest<{ available: boolean }>("/api/v1/assistant/status", { signal });

export const openConversation = (tenant: string | null, branch: string | null) =>
  apiRequest<AssistantConversation & { status: string; assistant: boolean }>("/api/v1/assistant/conversations", {
    method: "POST",
    body: JSON.stringify(tenant && branch ? { tenant, branch } : {}),
  });

export const readConversation = (c: AssistantConversation, after: number, signal?: AbortSignal) =>
  apiRequest<AssistantState>(`/api/v1/assistant/conversations/${c.id}?after=${after}`, { headers: header(c), signal });

export const sendMessage = (c: AssistantConversation, text: string, orders: string[], after: number) =>
  apiRequest<AssistantState>(`/api/v1/assistant/conversations/${c.id}/messages`, {
    method: "POST",
    headers: header(c),
    body: JSON.stringify({ text, orders, after }),
  });

/* Ops «Mensajes». */
export interface InboxConversation {
  id: string; status: "BOT" | "HANDOFF" | "CLOSED"; reason: string | null; unread: boolean; lastMessageAt: string;
  orderNumber: string | null; lastMessage: string | null; lastAuthor: AssistantAuthor | null;
}
export interface InboxThread {
  id: string; status: "BOT" | "HANDOFF" | "CLOSED"; reason: string | null; orderNumber: string | null;
  trackingToken: string | null; messages: AssistantMessage[];
}

const OPS = "/api/v1/ops/messages";
export const messagesOps = {
  list: () => apiRequest<{ conversations: InboxConversation[] }>(OPS, { cache: "no-store" }),
  unread: (signal?: AbortSignal) => apiRequest<{ unread: number }>(`${OPS}/unread`, { cache: "no-store", signal }),
  get: (id: string) => apiRequest<InboxThread>(`${OPS}/${id}`, { cache: "no-store" }),
  reply: (id: string, text: string) => apiRequest<InboxThread>(`${OPS}/${id}/reply`, { method: "POST", body: JSON.stringify({ text }) }),
  close: (id: string) => apiRequest<InboxThread>(`${OPS}/${id}/close`, { method: "POST", body: "{}" }),
};
