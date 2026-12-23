import { useEffect, useSyncExternalStore } from "react";

import { FlashApiError, apiRequest, getCustomerRecoveryProfile } from "./flash-api";
import { LEGAL } from "./legal";

/* The buyer's FastPay account (design/auth/PLAN.md, stage 3): one sign-in for every store. */

/** `AUTO`: «Ingresar» does not say where the code went, so it does not tell whether the phone has an account. */
export type CodeChannel = "WHATSAPP" | "SMS" | "EMAIL" | "AUTO";
export type OauthProvider = "APPLE" | "GOOGLE";
export interface AccountStatus { phoneSignIn: boolean; sms: boolean; signedIn: boolean; /** The phone's channel: the first code proves the phone. */ channel?: CodeChannel | null; /** Later codes, and the sign-up's address, go by email. */ emailCodes?: boolean; /** Google and Apple, where they can be used. */ providers?: OauthProvider[] }
/** The channel of the code; an API without `channel` sent it by WhatsApp unless it offered SMS. */
export const codeChannel = (status: AccountStatus | null): CodeChannel => status?.channel ?? (status?.sms ? "SMS" : "WHATSAPP");
export const CHANNEL_NAME: Record<CodeChannel, string> = { SMS: "SMS", WHATSAPP: "WhatsApp", EMAIL: "correo", AUTO: "" };
/** Where a code went: «a tu correo», or «por SMS al número terminado en 4567». */
export const sentTo = (channel: CodeChannel, phone: string) =>
  channel === "AUTO" ? "" : channel === "EMAIL" ? "a tu correo" : `por ${CHANNEL_NAME[channel]} al número terminado en ${phone.slice(-4)}`;
/** What Google or Apple told us about someone who has no account yet. */
export interface OauthDraft { provider: OauthProvider; firstName: string; lastName: string; email: string | null }
export interface ProfileForm { firstName: string; lastName: string; email: string; marketing: boolean; acceptTerms: boolean }
export type OauthVerified = { status: "SIGNED_IN" } | { status: "LINK_REQUIRED"; account: { name: string; phone: string } };
export interface SentCode {
  channel: CodeChannel;
  resendInSeconds: number;
  expiresInSeconds: number;
  /** Local and staging only. */
  testCode?: string;
}
export interface Account { firstName: string; lastName: string; phone: string; email: string | null; marketing: boolean; methods: string[]; identities?: { provider: OauthProvider; email: string | null }[] }
export interface AccountSession { id: string; device: string; lastSeenAt: string; current: boolean }

/** What has to end before the account can be deleted. */
export interface DeletionBlocker { kind: "ORDER" | "REFUND" | "AUCTION" | "RESERVATION"; store: string; orderNumber: string | null; trackingToken: string | null }

const post = (body: object = {}): RequestInit => ({ method: "POST", body: JSON.stringify(body) });
const path = (rest: string) => `/api/v1/account${rest}`;

export interface StorePromotion { id: string; store: string; color: string | null; source: "CHECKOUT" | "ACCOUNT"; since: string }

export const accountApi = {
  /** CRM stage 2: the stores this phone allowed to send promotions, and FastPay's own. */
  promotions: () => apiRequest<{ stores: StorePromotion[]; fastpay: boolean }>("/api/v1/promotions/account", { cache: "no-store" }),
  removePromotion: (id: string) => apiRequest<{ removed: boolean }>(`/api/v1/promotions/account/${encodeURIComponent(id)}`, { method: "DELETE" }),
  me: () => apiRequest<Account>(path(""), { cache: "no-store" }),
  sessions: () => apiRequest<{ sessions: AccountSession[] }>(path("/sessions"), { cache: "no-store" }),
  closeSession: (id: string) => apiRequest<{ closed: number }>(path(`/sessions/${id}/close`), post()),
  closeOthers: () => apiRequest<{ closed: number }>(path("/sessions/close-others"), post()),
  /** Without `channel`, the API chooses: the account's email, or the phone's channel the first time. With it: «Enviar por SMS». */
  sendCode: (phone: string, channel?: CodeChannel) => apiRequest<SentCode>(path("/code"), post({ phone, channel })),
  /** «Confirma tu correo»: the address typed in «Completa tus datos» gets a code. */
  signupEmailCode: (email: string) => apiRequest<SentCode>(path("/signup/email-code"), post({ email })),
  verifyCode: async (phone: string, code: string) => {
    const result = await apiRequest<{ status: "SIGNED_IN" | "PROFILE_REQUIRED" }>(path("/code/verify"), post({ phone, code }));
    if (result.status === "SIGNED_IN") refreshAccountStatus();
    return result;
  },
  signUp: async (input: ProfileForm, emailCode?: string) => {
    await apiRequest(path("/signup"), post({ ...input, emailCode, termsVersion: LEGAL.version }));
    refreshAccountStatus();
  },
  /** The provider's page; it comes back to `next`, or to «Completa tus datos» the first time. */
  oauthStart: (provider: OauthProvider, next = "/tiendas") => path(`/oauth/${provider.toLowerCase()}/start?next=${encodeURIComponent(next)}`),
  oauthDraft: () => apiRequest<OauthDraft>(path("/oauth/draft"), { cache: "no-store" }),
  oauthCode: (input: ProfileForm & { phone: string }) => apiRequest<SentCode>(path("/oauth/code"), post({ ...input, termsVersion: LEGAL.version })),
  oauthVerify: async (code: string) => {
    const result = await apiRequest<OauthVerified>(path("/oauth/verify"), post({ code }));
    if (result.status === "SIGNED_IN") void refreshAccountStatus();
    return result;
  },
  oauthLink: async () => {
    await apiRequest(path("/oauth/link"), post());
    void refreshAccountStatus();
  },
  deletion: () => apiRequest<{ blockers: DeletionBlocker[] }>(path("/deletion"), { cache: "no-store" }),
  /** To the account's verified email, or else to its phone. */
  deletionCode: () => apiRequest<SentCode>(path("/deletion/code"), post()),
  deleteAccount: (code: string) => apiRequest<{ deleted: true }>(path("/deletion"), post({ code })),
  logout: async () => {
    await apiRequest(path("/logout"), post());
    refreshAccountStatus();
  },
};

// One answer shared by the whole page; signing in or out asks again.
const OFF: AccountStatus = { phoneSignIn: false, sms: false, signedIn: false };
let status: AccountStatus | null = null;
let pending: Promise<AccountStatus> | null = null;
const listeners = new Set<() => void>();

function accountStatus(): Promise<AccountStatus> {
  if (pending) return pending;
  const request: Promise<AccountStatus> = apiRequest<AccountStatus>(path("/status"), { cache: "no-store" })
    .catch(() => OFF) // An older API or no connection: the store works as before, without accounts.
    .then((answer) => {
      if (pending !== request) return pending ?? answer;
      status = answer;
      listeners.forEach((listener) => listener());
      return answer;
    });
  pending = request;
  return request;
}

/** The last answer stays on screen until the new one arrives. */
export function refreshAccountStatus(): Promise<AccountStatus> {
  pending = null;
  return accountStatus();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** null until the API answers. */
export function useAccountStatus(): AccountStatus | null {
  useEffect(() => { void accountStatus(); }, []);
  return useSyncExternalStore(subscribe, () => status, () => null);
}

/**
 * Orders, lives and auctions use a session of that store. When it is missing (401) or belongs to another
 * store (404) and the buyer has a FastPay account open, this opens it and tries once more.
 */
export async function withStoreSession<T>(tenantCode: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (!(error instanceof FlashApiError) || (error.status !== 401 && error.status !== 404)) throw error;
    if (!(await accountStatus()).signedIn) throw error;
    const { opened } = await apiRequest<{ opened: boolean }>(path("/store-session"), post({ tenantCode })).catch(() => ({ opened: false }));
    if (!opened) throw error;
    return request();
  }
}

/**
 * Google refuses its sign-in inside an app's own browser (FastPay's app, Instagram, TikTok…), and Apple must be offered
 * together with it: there only the phone is shown. The FastPay app gets both in stage 5.
 */
export function providersHere(answer: AccountStatus): OauthProvider[] {
  const app = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
  const embedded = /; wv\)|FBAN|FBAV|Instagram|TikTok|musical_ly|Line\//i.test(navigator.userAgent);
  return app || embedded ? [] : answer.providers ?? [];
}

// Leaving for Google or Apple closes the checkout: the store opens it again when the buyer comes back to that page.
const RESUME_KEY = "fp-resume-checkout";
export const resumeCheckout = {
  remember() { try { window.sessionStorage.setItem(RESUME_KEY, window.location.pathname); } catch { /* Private mode: they open it by hand. */ } },
  take(): boolean {
    try {
      if (window.sessionStorage.getItem(RESUME_KEY) !== window.location.pathname) return false;
      window.sessionStorage.removeItem(RESUME_KEY);
      return true;
    } catch { return false; }
  },
};

/** Name and phone of the buyer in this store. */
export const storeProfile = (tenantCode: string) => withStoreSession(tenantCode, () => getCustomerRecoveryProfile(tenantCode));

/** A path of this same site, or the marketplace. Never another address. */
export function safeNext(value: string | null | undefined): string {
  if (!value || !value.startsWith("/")) return "/tiendas";
  try {
    const url = new URL(value, "https://fastpay.invalid");
    if (url.origin === "https://fastpay.invalid" && !url.pathname.startsWith("//") && url.pathname !== "/ingresar")
      return `${url.pathname}${url.search}${url.hash}`;
  } catch { /* Not an address: go to the marketplace. */ }
  return "/tiendas";
}

/** «7 123 4567» */
export const showPhone = (digits: string) => [digits.slice(0, 1), digits.slice(1, 4), digits.slice(4, 8)].filter(Boolean).join(" ");
