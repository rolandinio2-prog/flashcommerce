import { apiRequest } from "./flash-api";

// R5a: FlashCommerce Live (live selling). Shared by the store page and the Ops panel.
export type LiveStatus = "SCHEDULED" | "LIVE" | "ENDED";
export type LiveProvider = "YOUTUBE" | "FACEBOOK" | "TIKTOK";

export interface LiveProduct {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  price: number | null;
  currency: string;
  available: boolean;
}
export interface LiveSession {
  id: string;
  title: string;
  status: LiveStatus;
  videoProvider: LiveProvider;
  videoUrl: string;
  embedUrl: string | null;
  scheduledFor: string | null;
  startedAt: string | null;
  endedAt: string | null;
  pinnedProductId: string | null;
  chatEnabled: boolean;
  createdAt: string;
  featuredCount?: number;
  products?: LiveProduct[];
}
export interface LiveChatMessage {
  id: string;
  author: string;
  body: string;
  at: string;
  hidden?: boolean;
  customerId?: string | null;
  blocked?: boolean;
}
export interface PublicLive {
  tenant: { code: string; name: string; logoUrl: string | null };
  branch: { code: string; name: string };
  session: {
    id: string;
    title: string;
    status: LiveStatus;
    videoProvider: LiveProvider;
    embedUrl: string | null;
    externalUrl: string;
    scheduledFor: string | null;
    startedAt: string | null;
    pinnedProductId: string | null;
    chatEnabled: boolean;
  } | null;
  products: LiveProduct[];
}

const OPS = "/api/v1/ops/live";
const post = (body?: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body ?? {}) });

export const liveOps = {
  list: () => apiRequest<{ sessions: LiveSession[] }>(`${OPS}/sessions`, { cache: "no-store" }),
  get: (id: string) => apiRequest<LiveSession>(`${OPS}/sessions/${id}`, { cache: "no-store" }),
  create: (body: { title: string; videoUrl: string; scheduledFor?: string }) =>
    apiRequest<LiveSession>(`${OPS}/sessions`, post(body)),
  update: (id: string, body: { title?: string; videoUrl?: string; productIds?: string[]; pinnedProductId?: string | null; chatEnabled?: boolean }) =>
    apiRequest<LiveSession>(`${OPS}/sessions/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  start: (id: string) => apiRequest<LiveSession>(`${OPS}/sessions/${id}/start`, post()),
  end: (id: string) => apiRequest<LiveSession>(`${OPS}/sessions/${id}/end`, post()),
  chat: (id: string, after = "0") => apiRequest<{ messages: LiveChatMessage[] }>(`${OPS}/sessions/${id}/chat?after=${after}`, { cache: "no-store" }),
  hide: (id: string, messageId: string) => apiRequest<{ hidden: true }>(`${OPS}/sessions/${id}/chat/${messageId}/hide`, post()),
  block: (id: string, customerId: string) => apiRequest<{ blocked: true }>(`${OPS}/sessions/${id}/chat/block`, post({ customerId })),
};

export const livePublic = {
  current: (tenant: string, branch: string) =>
    apiRequest<PublicLive>(`/api/v1/live/current?tenant=${encodeURIComponent(tenant)}&branch=${encodeURIComponent(branch)}`, { cache: "no-store" }),
  messages: (sessionId: string, after = "0") =>
    apiRequest<{ messages: LiveChatMessage[] }>(`/api/v1/live/sessions/${sessionId}/chat?after=${after}`, { cache: "no-store" }),
  send: (sessionId: string, body: string) =>
    apiRequest<LiveChatMessage>(`/api/v1/live/sessions/${sessionId}/chat`, post({ body })),
};
