import { apiRequest, getApiUrl, type OfferedService } from "../../../lib/flash-api";

export type PlatformProduct = "COMMERCE" | "DELIVERY" | "LIVE";
export type TenantStatus = "ACTIVE" | "SUSPENDED" | "INACTIVE";

export interface PlatformOperator {
  userId: string;
  email: string;
  displayName: string;
  passwordChangeRequired: boolean;
}
export interface TenantSummary {
  id: string;
  code: string;
  name: string;
  status: TenantStatus;
  createdAt: string;
  branchCount: number;
  products: PlatformProduct[];
  staffCount: number;
  paidUntil: string | null;
  storeSubdomain: string | null;
  businessCategory?: string;
  /** Override or the sum of the active products' prices. */
  monthlyAmount: number;
  /** An active user with the ADMIN role exists. */
  hasAdmin: boolean;
  /** Closed commission months still to collect. */
  commissionDue: number;
  subscription: { state: SubscriptionState; daysLeft: number; suspendsOn: string } | null;
}
export interface TenantDetail {
  id: string;
  code: string;
  name: string;
  status: TenantStatus;
  createdAt: string;
  storeSubdomain: string | null;
  businessCategory?: string;
  /** P5: services the business offers; missing on an older API. */
  services?: OfferedService[];
  products: Record<PlatformProduct, boolean>;
  branches: { id: string; code: string; name: string; status: string; timezone: string; staffCount: number }[];
  audit: { action: string; details: Record<string, unknown>; at: string; actor: string | null }[];
}
export interface InitialAdmin {
  tenantCode: string;
  branchCode: string;
  userCode: string;
  temporaryPassword: string;
  displayName: string;
}
export interface AdminPerson {
  firstName: string;
  lastName: string;
  identityDocument?: string;
  phone?: string;
  email?: string;
}

export type CorrectionField = "DOCUMENT" | "FRONT_PHOTO" | "BACK_PHOTO" | "BANK_ACCOUNT" | "HOLDER";
export interface VerificationItem { tenantId: string; name: string; holderKind: "PERSON" | "COMPANY"; holderName: string; submittedAt: string }
export interface VerificationDetail {
  tenantId: string; name: string; subdomain: string | null; status: string; planName: string | null; paidUntil: string | null; emailConfirmed: boolean;
  holderKind: "PERSON" | "COMPANY"; holderName: string; documentNumber: string; documentIssuedIn: string | null; legalRepName: string | null;
  frontDocumentId: string; backDocumentId: string; submittedAt: string;
  account: { bank: string; accountType: "SAVINGS" | "CHECKING"; accountNumber: string; holderName: string; holderDocument: string; updatedAt: string } | null;
  holderMatches: boolean;
}

export interface AssistantUsage {
  month: string; quota: number;
  totals: { conversations: number; costUsd: number; handoffs: number; stores: number };
  fastpay: { conversations: number; costUsd: number; handoffs: number };
  stores: { tenantId: string; name: string; category: string; conversations: number; handoffs: number; costUsd: number; quotaOut: boolean }[];
}
export interface HelpConversation { id: string; status: "BOT" | "HANDOFF" | "CLOSED"; reason: string | null; unread: boolean; lastMessageAt: string; orderNumber: string | null; storeName: string | null; lastMessage: string | null }
export interface HelpMessage { id: string; author: "BUYER" | "ASSISTANT" | "STAFF" | "SYSTEM"; staffName: string | null; body: string; createdAt: string }
export interface HelpThread { id: string; status: HelpConversation["status"]; reason: string | null; orderNumber: string | null; trackingToken: string | null; storeName: string | null; messages: HelpMessage[] }

const BASE = "/api/v1/platform";
const json = (method: string, body?: unknown, headers?: Record<string, string>): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
  headers,
});

export const platformApi = {
  getAssistantUsage: (month?: string) => apiRequest<AssistantUsage>(`${BASE}/assistant/usage${month ? `?month=${month}` : ""}`),
  getHelpList: (closed: boolean) => apiRequest<{ open: number; conversations: HelpConversation[] }>(`${BASE}/assistant/help${closed ? "?state=closed" : ""}`),
  getHelpUnread: () => apiRequest<{ open: number; unread: number }>(`${BASE}/assistant/help/unread`),
  getHelp: (id: string) => apiRequest<HelpThread>(`${BASE}/assistant/help/${id}`),
  replyHelp: (id: string, text: string) => apiRequest<HelpThread>(`${BASE}/assistant/help/${id}/reply`, json("POST", { text })),
  closeHelp: (id: string) => apiRequest<HelpThread>(`${BASE}/assistant/help/${id}/close`, json("POST")),
  me: () => apiRequest<{ operator: PlatformOperator }>(`${BASE}/auth/me`),
  login: (email: string, password: string) =>
    apiRequest<{ operator: PlatformOperator }>(`${BASE}/auth/login`, json("POST", { email, password })),
  logout: () => apiRequest<{ ok: true }>(`${BASE}/auth/logout`, json("POST", {})),
  bootstrap: (opsKey: string, email: string, displayName: string) =>
    apiRequest<{ email: string; temporaryPassword: string }>(
      `${BASE}/auth/bootstrap`,
      json("POST", { email, displayName }, { "x-ops-key": opsKey }),
    ),
  changePassword: (currentPassword: string, newPassword: string) =>
    apiRequest<{ ok: true }>(`${BASE}/auth/change-password`, json("POST", { currentPassword, newPassword })),
  listTenants: () => apiRequest<{ tenants: TenantSummary[] }>(`${BASE}/tenants`),
  getTenant: (id: string) => apiRequest<TenantDetail>(`${BASE}/tenants/${id}`),
  createTenant: (body: {
    code: string;
    name: string;
    branchCode: string;
    branchName: string;
    timezone: string;
    products: PlatformProduct[];
    /** Every store has its address. */
    subdomain: string;
    admin: AdminPerson;
  }) => apiRequest<TenantDetail & { initialAdmin: InitialAdmin | null; adminError: string | null }>(`${BASE}/tenants`, json("POST", body)),
  createInitialAdmin: (id: string, admin: AdminPerson) =>
    apiRequest<InitialAdmin>(`${BASE}/tenants/${id}/initial-admin`, json("POST", admin)),
  setStatus: (id: string, status: TenantStatus, reason: string) =>
    apiRequest<TenantDetail>(`${BASE}/tenants/${id}/status`, json("PATCH", { status, reason })),
  setCategory: (id: string, category: string) =>
    apiRequest<TenantDetail>(`${BASE}/tenants/${id}/category`, json("PATCH", { category })),
  setServices: (id: string, services: OfferedService[]) =>
    apiRequest<TenantDetail>(`${BASE}/tenants/${id}/services`, json("PATCH", { services })),
  setSubdomain: (id: string, subdomain: string) =>
    apiRequest<TenantDetail>(`${BASE}/tenants/${id}/subdomain`, json("PATCH", { subdomain })),
  setProducts: (id: string, products: PlatformProduct[]) =>
    apiRequest<TenantDetail>(`${BASE}/tenants/${id}/products`, json("PUT", { products })),

  // LQ1/LQ2 settlements and deposits
  getTenantSettlements: (id: string) => apiRequest<TenantSettlements>(`${BASE}/tenants/${id}/settlements`),
  getPayouts: (cutDate?: string) => apiRequest<PayoutOverview>(`${BASE}/payouts${cutDate ? `?cutDate=${cutDate}` : ""}`),
  approvePayout: (cutDate: string) => apiRequest<PayoutOverview>(`${BASE}/payouts/approve`, json("POST", { cutDate })),
  markPayoutPaid: (cutDate: string) => apiRequest<PayoutOverview>(`${BASE}/payouts/paid`, json("POST", { cutDate })),
  payoutFileUrl: (cutDate: string) => `${getApiUrl()}${BASE}/payouts/${cutDate}/file`,
  /** `updatedAt` is the version on screen: if the store changed the account meanwhile, the API refuses. */
  reviewBankAccount: (id: string, updatedAt: string, decision: "CONFIRM" | "REJECT", reason?: string) =>
    apiRequest<{ ok: true }>(`${BASE}/tenants/${id}/bank-account/review`, json("POST", { updatedAt, decision, reason })),

  // LQ3 reconciliation with the BCP statement
  getReconciliation: (date?: string) => apiRequest<ReconciliationDay>(`${BASE}/reconciliation${date ? `?date=${date}` : ""}`),
  previewStatement: (text: string, format?: StatementFormatInput) =>
    apiRequest<StatementPreview>(`${BASE}/reconciliation/preview`, json("POST", { text, format })),
  saveStatementFormat: (format: StatementFormatInput & { name: string }) =>
    apiRequest<StatementFormat>(`${BASE}/reconciliation/formats`, json("POST", format)),
  loadStatement: (date: string, fileName: string, text: string, formatId: string) =>
    apiRequest<ReconciliationDay>(`${BASE}/reconciliation/statements`, json("POST", { date, fileName, text, formatId })),
  linkDifference: (date: string, kind: Difference["kind"], id: string, candidateId: string) =>
    apiRequest<ReconciliationDay>(`${BASE}/reconciliation/link`, json("POST", { date, kind, id, candidateId })),
  explainDifference: (date: string, kind: Difference["kind"], id: string, reason: ExplainReason, detail: string) =>
    apiRequest<ReconciliationDay>(`${BASE}/reconciliation/explain`, json("POST", { date, kind, id, reason, detail })),

  // A3 «Por verificar»
  getVerifications: () => apiRequest<{ items: VerificationItem[] }>(`${BASE}/verifications`),
  getVerification: (tenantId: string) => apiRequest<VerificationDetail>(`${BASE}/verifications/${tenantId}`),
  reviewDriverAccount: (driverId: string, submittedAt: string, decision: "CONFIRM" | "CORRECTION", field?: string, reason?: string) =>
    apiRequest<{ ok: true }>(`${BASE}/drivers/${driverId}/bank-account/review`, json("POST", { submittedAt, decision, field, reason })),
  driverDocumentUrl: (driverId: string, id: string) => `${getApiUrl()}${BASE}/drivers/${driverId}/documents/${id}`,
  verificationDocumentUrl: (tenantId: string, id: string) => `${getApiUrl()}${BASE}/verifications/${tenantId}/documents/${id}`,
  approveVerification: (tenantId: string, accountUpdatedAt: string | null) =>
    apiRequest<{ ok: true }>(`${BASE}/verifications/${tenantId}/approve`, json("POST", { accountUpdatedAt })),
  requestCorrection: (tenantId: string, field: CorrectionField, reason: string) =>
    apiRequest<{ ok: true }>(`${BASE}/verifications/${tenantId}/correction`, json("POST", { field, reason })),
  // R4b billing
  getPrices: () => apiRequest<PriceList>(`${BASE}/billing/prices`),
  getPlans: () => apiRequest<SignupPlanList>(`${BASE}/plans`),
  setPlans: (prices: Record<string, number>, trialDays: number) =>
    apiRequest<SignupPlanList>(`${BASE}/plans`, json("PUT", { prices, trialDays })),
  setPrices: (prices: Partial<Record<PlatformProduct, number>>, commissionRates?: Partial<Record<PlatformProduct, number>>) =>
    apiRequest<PriceList>(`${BASE}/billing/prices`, json("PUT", { prices, commissionRates })),
  // Custom domains
  getDomains: (id: string) => apiRequest<DomainList>(`${BASE}/tenants/${id}/domains`),
  addDomain: (id: string, hostname: string) => apiRequest<DomainList>(`${BASE}/tenants/${id}/domains`, json("POST", { hostname })),
  checkDomain: (id: string, domainId: string) => apiRequest<DomainList>(`${BASE}/tenants/${id}/domains/${domainId}/check`, json("POST", {})),
  removeDomain: (id: string, domainId: string) => apiRequest<DomainList>(`${BASE}/tenants/${id}/domains/${domainId}`, json("DELETE")),
  // R5c product videos
  getVideoSettings: (id: string) => apiRequest<VideoSettings>(`${BASE}/tenants/${id}/videos`),
  setVideoSettings: (id: string, body: { enabled?: boolean; limit?: number }) =>
    apiRequest<VideoSettings>(`${BASE}/tenants/${id}/videos`, json("PUT", body)),
  // R4e commissions
  getCommissions: (id: string) => apiRequest<CommissionOverview>(`${BASE}/tenants/${id}/commissions`),
  setCommissionOverrides: (id: string, body: { commerce: number | null; live: number | null }) =>
    apiRequest<CommissionOverview>(`${BASE}/tenants/${id}/commissions/overrides`, json("PUT", body)),
  resolveCommission: (id: string, statementId: string, body: { action: "PAY" | "WAIVE"; method?: PaymentMethod; reference?: string; reason?: string }) =>
    apiRequest<CommissionOverview>(`${BASE}/tenants/${id}/commissions/${statementId}/resolve`, json("POST", body)),
  getSubscription: (id: string) => apiRequest<Subscription>(`${BASE}/tenants/${id}/subscription`),
  assignSubscription: (id: string, body: { paidUntil: string; monthlyPriceOverride: number | null; notes?: string }) =>
    apiRequest<Subscription>(`${BASE}/tenants/${id}/subscription`, json("PUT", body)),
  exemptSubscription: (id: string) => apiRequest<Subscription>(`${BASE}/tenants/${id}/subscription`, json("DELETE")),
  recordPayment: (id: string, body: { months: number; amount: number; method: PaymentMethod; reference?: string; /** The same in every retry, so the payment is saved once. */ requestId: string }) =>
    apiRequest<Subscription>(`${BASE}/tenants/${id}/subscription/payments`, json("POST", body)),
  voidPayment: (id: string, paymentId: string, reason: string) =>
    apiRequest<Subscription>(`${BASE}/tenants/${id}/subscription/payments/${paymentId}/void`, json("POST", { reason })),
};

export type SubscriptionState = "ACTIVE" | "DUE_SOON" | "GRACE" | "OVERDUE";
export type PaymentMethod = "CASH" | "TRANSFER" | "QR" | "OTHER";
export interface PriceList {
  currency: string;
  prices: Record<PlatformProduct, number>;
  commissionRates: Record<PlatformProduct, number>;
}
export interface CommissionStatement {
  id: string | null;
  period: string;
  orderCount: number;
  storeSales: number;
  liveSales: number;
  storeRate: number;
  liveRate: number;
  storeCommission: number;
  liveCommission: number;
  totalCommission: number;
  status: "OPEN" | "DUE" | "PAID" | "WAIVED";
  dueDate: string | null;
  paidAt: string | null;
  method: PaymentMethod | null;
  reference: string | null;
  waiveReason: string | null;
}
export interface CustomDomain {
  id: string;
  hostname: string;
  status: "PENDING" | "ACTIVE" | "FAILED";
  sslStatus: string | null;
  dnsRecords: { type: "CNAME" | "TXT"; name: string; value: string; purpose: "routing" | "ownership" | "certificate" }[];
  error: string | null;
  lastCheckedAt: string | null;
  activatedAt: string | null;
  /** Since when it does not open the store; missing on an older API. */
  unreachableSince?: string | null;
  url: string;
}
export interface DomainList {
  provider: "SIMULATED" | "CLOUDFLARE" | null;
  cnameTarget: string | null;
  max: number;
  domains: CustomDomain[];
}
export interface VideoSettings {
  provider: "SIMULATED" | "CLOUDFLARE" | null;
  enabled: boolean;
  limit: number;
  used: number;
  storedMinutes: number;
  views: number;
  adds: number;
}
export interface CommissionOverview {
  currency: string;
  billed: boolean;
  overrides: { commerce: number | null; live: number | null };
  current: CommissionStatement;
  statements: CommissionStatement[];
}
export interface SubscriptionPayment {
  id: string;
  amount: number;
  months: number;
  method: PaymentMethod;
  reference: string | null;
  paidUntilBefore: string;
  paidUntilAfter: string;
  createdAt: string;
  voidedAt: string | null;
  voidReason: string | null;
  operator: string | null;
}
export interface Subscription {
  currency: string;
  monthlyAmount: number;
  monthlyPriceOverride: number | null;
  graceDays: number;
  warnDays: number;
  exempt: boolean;
  paidUntil: string | null;
  suspendsOn?: string;
  state: SubscriptionState | null;
  daysLeft: number | null;
  notes: string | null;
  payments: SubscriptionPayment[];
}

/* LQ1/LQ2 */
export type TenantSettlements = import("../../../lib/flash-api").Settlements;
export interface PayoutRow {
  tenantId: string;
  tenantName: string;
  sales: number;
  commission: number;
  amount: number;
  account: string | null;
  state: "READY" | "ACCOUNT_PENDING" | "ACCOUNT_REJECTED" | "NO_ACCOUNT" | "IN_BATCH";
}
/** LQ4b: one driver in a cut (earnings, cash taken from them and what is deposited). */
/** LQ5: a return FastPay transfers to a customer in the cut. */
export interface RefundCutRow {
  refundId: string;
  customerName: string;
  orderNumber: string;
  tenantId: string;
  tenantName: string;
  amount: number;
  account: string;
  state: "READY" | "IN_BATCH";
}

export interface DriverCutRow {
  driverId: string;
  driverName: string;
  tenantId: string;
  tenantName: string;
  earnings: number;
  cash: number;
  amount: number;
  owed: number;
  account: string | null;
  state: "READY" | "ACCOUNT_PENDING" | "NO_ACCOUNT" | "CASH_OWED" | "IN_BATCH";
}
export interface DriverAccountToReview {
  driverId: string;
  driverName: string;
  tenantName: string;
  bank: string;
  accountType: string;
  accountNumber: string;
  holderName: string;
  holderDocument: string;
  documentIssuedIn: string;
  frontDocumentId: string;
  backDocumentId: string;
  submittedAt: string;
}
export interface PayoutOverview {
  today: string;
  cutDate: string;
  accountsToReview: { tenantId: string; tenantName: string; bank: string; accountType: string; accountNumber: string; holderName: string; holderDocument: string; updatedAt: string }[];
  /** LQ4a: accounts drivers sent from the driver app. */
  driverAccountsToReview?: DriverAccountToReview[];
  batch: null | {
    id: string;
    cutDate: string;
    status: "APPROVING" | "APPROVED" | "PAID";
    firstApproval: { by: string; byId: string; at: string };
    secondApproval: { by: string; at: string } | null;
    downloadedAt: string | null;
    paidAt: string | null;
    items: PayoutRow[];
    drivers?: DriverCutRow[];
    refunds?: RefundCutRow[];
  };
  open: PayoutRow[];
  drivers?: DriverCutRow[];
  refunds?: RefundCutRow[];
  recent: { cutDate: string; status: string; amount: number; businesses: number }[];
}

export interface StatementColumns {
  date: number;
  time?: number | null;
  gloss: number;
  reference?: number | null;
  credit?: number | null;
  debit?: number | null;
  amount?: number | null;
}
export interface StatementFormatInput {
  firstRow: number;
  decimalSeparator: "." | ",";
  columns: StatementColumns;
}
export interface StatementFormat extends StatementFormatInput {
  id: string;
  name: string;
}
export interface StatementPreview {
  rows: string[][];
  columnCount: number;
  formatError: string | null;
  read: { lines: number; skipped: number; incoming: { count: number; amount: number }; outgoing: { count: number; amount: number }; dates: string[] } | null;
}
export type ExplainReason = "NOT_FASTPAY" | "OTHER_DAY" | "OTHER";
export interface Difference {
  kind: "PAYMENT" | "PAYOUT" | "PLAN" | "LINE";
  id: string;
  title: string;
  detail: string;
  amount: number;
  state: "MISSING_IN_STATEMENT" | "ONLY_IN_STATEMENT" | "EXPLAINED";
  explanation: { reason: ExplainReason; detail: string; by: string; at: string } | null;
  /** The line is, or may be, a payment to give back to a buyer. */
  refund?: boolean;
  candidates: { id: string; title: string; detail: string; amount: number }[];
}
interface Tally {
  count: number;
  amount: number;
}
export interface ReconciliationDay {
  today: string;
  date: string;
  formats: StatementFormat[];
  statement: { fileName: string; formatName: string; lineCount: number; uploadedBy: string; uploadedAt: string } | null;
  payments: { all: Tally; matched: Tally };
  payouts: { all: Tally; matched: Tally };
  unresolved: number;
  blockReason: "NO_STATEMENT" | "DIFFERENCES" | null;
  differences: Difference[];
}

/** V5 «Planes»: what a seller chooses in «Crear mi tienda». */
export interface SignupPlanList {
  currency: string;
  trialDays: number;
  plans: { code: string; name: string; description: string; products: string[]; monthlyPrice: number; stores: number }[];
}
