import { withStoreSession } from "./account-api";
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
  /** V3: sizes and colours of a garment. */
  variants?: LiveVariant[];
}
export interface LiveVariant {
  id: string;
  size: string | null;
  color: string | null;
  colorHex: string | null;
  price: number | null;
  available: boolean;
  /** Units left; null when the store does not count them. */
  left: number | null;
}
/** V3 «Lo quiero»: one pending order per customer and live. */
export type HoldStatus = "HELD" | "PAID" | "CONFIRMED" | "EXPIRED";
export interface LiveHold {
  orderId: string;
  customerName: string;
  customerPhone?: string;
  status: HoldStatus;
  deadline: string;
  serverNow: string;
  total: number;
  orderNumber: number;
  items: { productId: string; name: string; price: number }[];
  trackingToken?: string;
}
export interface LiveSession {
  id: string;
  title: string;
  status: LiveStatus;
  videoProvider: LiveProvider;
  videoUrl: string;
  embedUrl: string | null;
  thumbnailUrl?: string | null;
  viewers?: number;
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
  tenant: { code: string; name: string; logoUrl: string | null; brandColor?: string | null };
  branch: { code: string; name: string };
  session: {
    id: string;
    title: string;
    status: LiveStatus;
    videoProvider: LiveProvider;
    embedUrl: string | null;
    externalUrl: string;
    thumbnailUrl?: string | null;
    viewers?: number;
    scheduledFor: string | null;
    startedAt: string | null;
    endedAt?: string | null;
    pinnedProductId: string | null;
    chatEnabled: boolean;
  } | null;
  products: LiveProduct[];
  /** Scheduled lives with a date, next first. */
  upcoming?: { id: string; title: string; scheduledFor: string }[];
}

/** «128 mirando»; nothing until someone is counted. */
export const watching = (n?: number) => (n && n > 0 ? `${n} mirando` : "");

/** «Sábado 14 de diciembre, 19:00». */
export function liveDay(iso: string) {
  const d = new Date(iso);
  const day = d.toLocaleDateString("es-BO", { weekday: "long", day: "numeric", month: "long" }).replace(",", "");
  return `${day.charAt(0).toUpperCase()}${day.slice(1)}, ${d.toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit", hour12: false })}`;
}

export const liveDate = (iso: string) =>
  new Date(iso).toLocaleString("es-BO", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

// R5b auctions
export type AuctionStatus = "DRAFT" | "RUNNING" | "CLOSED" | "CANCELLED";
export type AuctionOutcome = "NO_BIDS" | "PENDING_PAYMENT" | "PAID" | "UNPAID" | null;
export interface LiveAuction {
  id: string;
  sessionId: string;
  product: { id: string; name: string; imageUrl: string | null };
  startPrice: number;
  minIncrement: number;
  durationSeconds: number;
  paymentMinutes: number;
  status: AuctionStatus;
  currentPrice: number | null;
  nextMinimumBid: number;
  bidCount: number;
  startedAt: string | null;
  endsAt: string | null;
  serverNow: string;
  closedAt: string | null;
  outcome: AuctionOutcome;
  paymentDeadline: string | null;
  winnerName: string | null;
  orderNumber: number | null;
}
export interface AuctionBid {
  id: string;
  bidder: string;
  amount: number;
  at: string;
}
export interface MyAuctionResult {
  won: boolean;
  outcome?: AuctionOutcome;
  amount?: number;
  trackingToken?: string;
  orderNumber?: number;
  paymentDeadline?: string;
}

const OPS = "/api/v1/ops/live";
const post = (body?: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body ?? {}) });

export const liveOps = {
  list: () => apiRequest<{ sessions: LiveSession[]; followers?: number }>(`${OPS}/sessions`, { cache: "no-store" }),
  get: (id: string) => apiRequest<LiveSession>(`${OPS}/sessions/${id}`, { cache: "no-store" }),
  create: (body: { title: string; videoUrl: string; scheduledFor?: string }) =>
    apiRequest<LiveSession>(`${OPS}/sessions`, post(body)),
  update: (id: string, body: { title?: string; videoUrl?: string; productIds?: string[]; pinnedProductId?: string | null; chatEnabled?: boolean; scheduledFor?: string | null }) =>
    apiRequest<LiveSession>(`${OPS}/sessions/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  start: (id: string) => apiRequest<LiveSession>(`${OPS}/sessions/${id}/start`, post()),
  end: (id: string) => apiRequest<LiveSession>(`${OPS}/sessions/${id}/end`, post()),
  chat: (id: string, after = "0") => apiRequest<{ messages: LiveChatMessage[] }>(`${OPS}/sessions/${id}/chat?after=${after}`, { cache: "no-store" }),
  hide: (id: string, messageId: string) => apiRequest<{ hidden: true }>(`${OPS}/sessions/${id}/chat/${messageId}/hide`, post()),
  block: (id: string, customerId: string) => apiRequest<{ blocked: true }>(`${OPS}/sessions/${id}/chat/block`, post({ customerId })),
  auctions: (sessionId: string) => apiRequest<{ auctions: LiveAuction[] }>(`${OPS}/sessions/${sessionId}/auctions`, { cache: "no-store" }),
  createAuction: (sessionId: string, body: { productId: string; startPrice: number; minIncrement: number; durationSeconds: number; paymentMinutes: number }) =>
    apiRequest<LiveAuction>(`${OPS}/sessions/${sessionId}/auctions`, post(body)),
  startAuction: (id: string) => apiRequest<LiveAuction>(`${OPS}/auctions/${id}/start`, post()),
  cancelAuction: (id: string) => apiRequest<LiveAuction>(`${OPS}/auctions/${id}/cancel`, post()),
  holds: (sessionId: string) => apiRequest<{ holdMinutes: number; holds: LiveHold[] }>(`${OPS}/sessions/${sessionId}/holds`, { cache: "no-store" }),
  holdMinutes: (sessionId: string, minutes: number) =>
    apiRequest<{ holdMinutes: number }>(`${OPS}/sessions/${sessionId}/hold-minutes`, { method: "PATCH", body: JSON.stringify({ minutes }) }),
  extendHold: (orderId: string) => apiRequest<{ extended: true }>(`${OPS}/holds/${orderId}/extend`, post()),
  confirmHold: (orderId: string) => apiRequest<{ confirmed: true }>(`${OPS}/holds/${orderId}/confirm`, post()),
  youtube: () => apiRequest<YoutubeStatus>(`${OPS}/youtube`, { cache: "no-store" }),
  youtubeConnect: () => apiRequest<{ url: string }>(`${OPS}/youtube/connect`, post()),
  youtubeDisconnect: () => apiRequest<{ disconnected: true }>(`${OPS}/youtube`, { method: "DELETE", body: "{}" }),
};

/** V4: the branch's YouTube channel, connected with read-only permission. */
export interface YoutubeStatus {
  available: boolean;
  connection: {
    status: "CONNECTED" | "NEEDS_RECONNECT";
    channelTitle: string;
    channelHandle: string | null;
    thumbnailUrl: string | null;
    connectedAt: string;
    lastCheckedAt: string | null;
    problem?: "LIVE_NOT_ENABLED" | "CHECK_FAILED" | null;
    live: { sessionId: string; videoId: string | null; title: string | null; startedAt: string | null } | null;
  } | null;
}

export const livePublic = {
  current: (tenant: string, branch: string) =>
    apiRequest<PublicLive>(`/api/v1/live/current?tenant=${encodeURIComponent(tenant)}&branch=${encodeURIComponent(branch)}`, { cache: "no-store" }),
  messages: (sessionId: string, after = "0") =>
    apiRequest<{ messages: LiveChatMessage[] }>(`/api/v1/live/sessions/${sessionId}/chat?after=${after}`, { cache: "no-store" }),
  send: (tenant: string, sessionId: string, body: string) =>
    withStoreSession(tenant, () => apiRequest<LiveChatMessage>(`/api/v1/live/sessions/${sessionId}/chat`, post({ body }))),
  auction: (sessionId: string) =>
    apiRequest<{ auction: LiveAuction | null; bids: AuctionBid[] }>(`/api/v1/live/sessions/${sessionId}/auction`, { cache: "no-store" }),
  bid: (tenant: string, auctionId: string, amount: number) =>
    withStoreSession(tenant, () => apiRequest<AuctionBid>(`/api/v1/live/auctions/${auctionId}/bids`, post({ amount }))),
  /** L4: pass to listen to the live's private realtime topic. */
  realtime: (sessionId: string) =>
    apiRequest<{ topic: string; accessToken: string; expiresAt: string }>(`/api/v1/live/sessions/${sessionId}/realtime`, post({})),
  watch: (sessionId: string, viewer: string) => apiRequest<{ viewers: number }>(`/api/v1/live/sessions/${sessionId}/watch`, post({ viewer })),
  hold: (sessionId: string, body: { productId: string; name: string; phone: string; holder: string }) =>
    apiRequest<{ holdMinutes: number; hold: LiveHold | null }>(`/api/v1/live/sessions/${sessionId}/holds`, post(body)),
  myHold: (sessionId: string, holder: string) =>
    apiRequest<{ holdMinutes: number; hold: LiveHold | null }>(`/api/v1/live/sessions/${sessionId}/holds/mine`, post({ holder })),
  me: (tenant: string, auctionId: string) =>
    withStoreSession(tenant, () => apiRequest<MyAuctionResult>(`/api/v1/live/auctions/${auctionId}/me`, { cache: "no-store" })),
};

/** L3: follow a store's lives or ask for one live (FastPay app only: the phone is the follower). */
type Phone = { token: string; platform: "IOS" | "ANDROID" };
export const liveFollows = {
  state: (tenant: string, phone: Phone, sessionId?: string) =>
    apiRequest<{ following: boolean; reminding: boolean }>(`/api/v1/live/follows/state`, post({ tenant, ...phone, sessionId })),
  follow: (tenant: string, phone: Phone, follow: boolean, source: "STORE" | "ORDER" | "LIVE" = "STORE") =>
    apiRequest<{ following: boolean }>(`/api/v1/live/follows`, post({ tenant, ...phone, follow, source })),
  remind: (sessionId: string, phone: Phone, on: boolean) =>
    apiRequest<{ reminding: boolean }>(`/api/v1/live/sessions/${sessionId}/remind`, post({ ...phone, on })),
};
