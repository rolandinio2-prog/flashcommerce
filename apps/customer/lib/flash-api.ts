import {announceStaffLogout} from './staff-session-lifecycle';
import {withReadDeadline} from './read-deadline';
import {NO_CONNECTION, spanishApiMessage} from './api-message';
export interface FlashCartProduct {
  id: string;
  sku: string | null;
  name: string;
}

export interface FlashCartItem {
  includedQuantity?: number;
  riceChoice?: 'WHITE' | 'CHAUFA' | '';
  product: FlashCartProduct;
  quantity: number;
  unitPrice: number;
  currency: string;
  lineTotal: number;
}

export interface FlashCart {
  revision: string;
  id: string;
  token: string;
  status: string;
  currency: string;
  expiresAt: string;

  tenant: {
    code: string;
    name: string;
  };

  branch: {
    code: string;
    name: string;
  };

  items: FlashCartItem[];

  summary: {
    sauces?: { selected: number; includedLimit: number; included: number; extra: number; extraTotal: number; missing: number; discountTotal: number };
    totalItems: number;
    total: number;
  };
}

export interface CreatedCart {
  id: string;
  token: string;
  status: string;
  currency: string;
  expiresAt: string;
  tenant: string;
  branch: string;
}

export interface CartMutationItem {
  productId?: string;

  product?: {
    id: string;
    sku: string | null;
    name: string;
  };

  quantity: number;
  unitPrice: number;
  currency: string;
  lineTotal: number;
}

export type FlashOrderType = "DINE_IN" | "TAKEAWAY" | "PICKUP" | "DELIVERY";

export type FlashOrderStatus =
  "PENDING" | "CONFIRMED" | "PREPARING" | "READY" | "COMPLETED" | "CANCELLED";

export type OrderPaymentStatus =
  | "NOT_REQUIRED"
  | "PENDING"
  | "AWAITING_CONFIRMATION"
  | "PAID"
  | "FAILED"
  | "EXPIRED"
  | "CANCELLED"
  | "REFUND_PENDING"
  | "REFUNDED"
  | "REVIEW_REQUIRED";

export type StaffRole =
  | "ADMIN"
  | "MANAGER"
  | "CASHIER"
  | "KITCHEN"
  | "WAITER";

export interface StaffSessionUser {
  sessionId: string;
  userId: string;
  tenantId: string;
  tenantCode: string;
  branchId: string;
  branchCode: string;
  userCode: string;
  firstName: string;
  lastName: string;
  displayName: string;
  role: StaffRole;
  passwordChangeRequired: boolean;
  expiresAt: string;
  /** A4: the store is suspended for not paying; this session only opens «Mi plan». */
  billingOnly?: boolean;
}

export interface StaffUserSummary {
  id: string;
  userCode: string;
  firstName: string;
  lastName: string;
  displayName: string;
  identityDocument: string | null;
  phone: string | null;
  email: string | null;
  role: StaffRole;
  status: "ACTIVE" | "INACTIVE";
  createdAt: string;
  lastLoginAt: string | null;
  passwordChangeRequired: boolean;
}

export interface DeliveryAdminDriverSummary {
  id: string;
  code: string;
  displayName: string;
  firstName: string | null;
  lastName: string | null;
  identityDocument: string | null;
  phone: string;
  email: string | null;
  vehiclePlate: string | null;
  status: "ACTIVE" | "INACTIVE";
  activeAssignments: number;
  passwordConfigured: boolean;
  passwordChangeRequired: boolean;
  sessionActive: boolean;
  /** LQ4b: pay rule and deposit account (sent since the driver payouts). */
  payMode?: "NONE" | "FIXED_PER_DELIVERY" | "PERCENT_OF_FEE" | "SALARY";
  payValue?: number;
  depositAccount?: "PENDING" | "CONFIRMED" | "CORRECTION" | null;
  createdAt: string;
}

export interface CreatedDeliveryDriverCredentials {
  driver: DeliveryAdminDriverSummary;
  credentials: {
    driverCode: string;
    temporaryPassword: string;
  };
}

/** A point on the map, WGS84. */
export type MapPoint = { latitude: number; longitude: number };

export type StaffTrackingDeliveryStatus =
  | "ASSIGNED"
  | "ACCEPTED"
  | "PICKED_UP"
  | "EN_ROUTE"
  | "ARRIVED"
  | "DELIVERED";

export interface StaffTrackingDelivery {
  id: string;
  trackingToken: string;
  status: StaffTrackingDeliveryStatus;
  /** V6: sent with the store's own delivery (no FastPay driver, no GPS); missing on an older API. */
  carrier?: "FASTPAY" | "STORE";
  store?: { company: string | null; driver: string | null; trackingUrl: string | null } | null;
  order: {
    id: string;
    orderNumber: string;
    status: FlashOrderStatus;
    paymentStatus: OrderPaymentStatus;
    currency: string;
    total: number;
  };
  recipient: { name: string; phone: string };
  destination: { address: string; reference: string | null; point?: MapPoint | null };
  quote: {
    deliveryFee: number;
    distanceMeters: number | null;
    eta: { minMinutes: number | null; maxMinutes: number | null };
  };
  assignment: {
    id: string;
    number: number | null;
    status: string | null;
    assignedAt: string | null;
    acceptedAt: string | null;
    completedAt: string | null;
    driver: { id: string; code: string | null; name: string | null; phone?: string | null } | null;
  } | null;
  timeline: {
    pickedUpAt: string | null;
    enRouteAt: string | null;
    arrivedAt: string | null;
    deliveredAt: string | null;
  };
  latestGps: { capturedAt: string | null; receivedAt: string | null; point?: MapPoint | null } | null;
  podVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StaffTrackingResponse {
  tenant: { id: string; code: string };
  branch: { id: string; code: string };
  /** Branch delivery origin (W3 map); missing on an older API. */
  origin?: MapPoint | null;
  generatedAt: string;
  summary: { active: number; delivered: number };
  active: StaffTrackingDelivery[];
  delivered: StaffTrackingDelivery[];
}

export type OrderOrigin =
  | "LEGACY"
  | "PUBLIC_MENU"
  | "TABLE_QR"
  | "BRANCH_QR"
  | "OPS_STAFF"
  | "RESERVATION_PREORDER"
  | "RESERVATION_CHECKIN";

export type PaymentAttemptStatus =
  | "CREATED"
  | "AWAITING_CONFIRMATION"
  | "PAID"
  | "FAILED"
  | "EXPIRED"
  | "CANCELLED"
  | "REFUND_PENDING"
  | "REFUNDED"
  | "REVIEW_REQUIRED";

// =========================================================
// FULFILLMENT
// =========================================================

export interface FlashOrderFulfillment {
  scheduledFor: string | null;
  customerName: string | null;
  customerPhone: string | null;
  tableCode: string | null;
  deliveryAddress: string | null;
  customerNotes: string | null;
}

export interface FlashOrderFulfillmentInput {
  /** CRM stage 2: the buyer ticked «Quiero recibir promociones de {tienda} por WhatsApp.». */
  storePromotions?: boolean;
  requireRecoveryProfile?: boolean;
  deliveryQuoteToken?: string;
  scheduledFor?: string;
  customerName?: string;
  customerPhone?: string;
  tableCode?: string;
  tableContextToken?: string;
  reservationTrackingToken?: string;
  additionalToTrackingToken?: string;
  deliveryAddress?: string;
  deliveryLatitude?: number;
  deliveryLongitude?: number;
  deliveryReference?: string;
  customerNotes?: string;
  liveSessionId?: string;
  /** V5: TAKEAWAY sent by courier to another city, and the ID card of who picks it up. */
  shipToCity?: string;
  customerDocument?: string;
}

/** V5 «Envío a todo el país». */
export interface ShippingCity { code: string; name: string; price: number; eta: string }
export interface ShipmentInfo {
  orderId: string;
  city: { code: string; name: string };
  price: number;
  eta: string;
  recipient: { name: string; document: string; phone: string };
  status: 'PENDING' | 'SHIPPED';
  carrier: string | null;
  waybill: string | null;
  hasReceipt: boolean;
  shippedAt: string | null;
}
export interface ShippingSettings {
  enabled: boolean;
  carrier: string | null;
  dispatchEta: string | null;
  cities: { code: string; name: string; price: number | null; eta: string | null; enabled: boolean }[];
}
export function getShippingOptions(tenant: string, branch: string, signal?: AbortSignal) {
  return apiRequest<{ cities: ShippingCity[] }>('/api/v1/shipping/options?tenant=' + encodeURIComponent(tenant) + '&branch=' + encodeURIComponent(branch), { cache: 'no-store', signal });
}
export function getShipment(trackingToken: string, signal?: AbortSignal) {
  return apiRequest<{ shipment: ShipmentInfo | null }>('/api/v1/shipping/track/' + encodeURIComponent(trackingToken), { cache: 'no-store', signal });
}
export function shipmentReceiptUrl(trackingToken: string) {
  return getApiUrl() + '/api/v1/shipping/track/' + encodeURIComponent(trackingToken) + '/receipt';
}
/** A live hold chooses pickup or shipping before paying. */
export function chooseHoldShipping(trackingToken: string, value: { mode: 'PICKUP' } | { mode: 'SHIP'; city: string; document: string }) {
  return apiRequest<{ deliveryFee: number; total: number }>('/api/v1/shipping/track/' + encodeURIComponent(trackingToken) + '/choice', { method: 'POST', body: JSON.stringify(value) });
}
export function getShippingSettings(signal?: AbortSignal) {
  return apiRequest<ShippingSettings>('/api/v1/ops/shipping/settings', { cache: 'no-store', signal });
}
export function saveShippingSettings(value: { enabled: boolean; carrier: string | null; dispatchEta: string | null; cities: { code: string; price: number; eta: string; enabled: boolean }[] }) {
  return apiRequest<ShippingSettings>('/api/v1/ops/shipping/settings', { method: 'PATCH', body: JSON.stringify(value) });
}
export function getOrderShipment(orderId: string, signal?: AbortSignal) {
  return apiRequest<{ shipment: ShipmentInfo | null }>('/api/v1/ops/shipping/orders/' + encodeURIComponent(orderId), { cache: 'no-store', signal });
}
export function orderShipmentReceiptUrl(orderId: string) {
  return getApiUrl() + '/api/v1/ops/shipping/orders/' + encodeURIComponent(orderId) + '/receipt';
}
export function markOrderShipped(orderId: string, value: { carrier: string; waybill: string; receipt: Blob }) {
  return apiRequest<{ shipment: ShipmentInfo }>('/api/v1/ops/shipping/orders/' + encodeURIComponent(orderId) + '/shipped?carrier=' + encodeURIComponent(value.carrier) + '&waybill=' + encodeURIComponent(value.waybill), { method: 'POST', body: value.receipt, headers: { 'Content-Type': value.receipt.type } });
}

/** V6 «Entregar con tu delivery»: the company, optional driver and tracking link. */
export type StoreCarrier = "YANGO" | "PEDIDOSYA" | "OWN" | "OTHER";
export interface StoreDeliveryForm { carrier: StoreCarrier; otherName?: string; driver?: string; trackingUrl?: string }
export interface StoreDeliveryView { carrier: "FASTPAY" | "STORE"; status: string; company: string | null; driver: string | null; trackingUrl: string | null; sentAt: string | null }
const storeDeliveryPath = (orderId: string) => '/api/v1/ops/store-delivery/orders/' + encodeURIComponent(orderId);
export function sendWithStoreDelivery(orderId: string, value: StoreDeliveryForm) {
  return apiRequest<{ delivery: StoreDeliveryView }>(storeDeliveryPath(orderId) + '/send', { method: 'POST', body: JSON.stringify(value) });
}
export function updateStoreDelivery(orderId: string, value: StoreDeliveryForm) {
  return apiRequest<{ delivery: StoreDeliveryView }>(storeDeliveryPath(orderId), { method: 'PATCH', body: JSON.stringify(value) });
}
export function markStoreDelivered(orderId: string) {
  return apiRequest<{ delivery: StoreDeliveryView }>(storeDeliveryPath(orderId) + '/delivered', { method: 'POST' });
}
export function getStoreDeliveryTracking(trackingToken: string, signal?: AbortSignal) {
  return apiRequest<{ delivery: StoreDeliveryView | null }>('/api/v1/store-delivery/track/' + encodeURIComponent(trackingToken), { cache: 'no-store', signal });
}

const LIVE_KEY = "flash_live_origin";

/** R4e: remembers for 2 hours that the shopper came from a live session (?live=<id> on the menu link). */
export function rememberLiveOrigin(): void {
  try {
    const id = new URLSearchParams(window.location.search).get("live");
    if (id && /^[0-9a-f-]{36}$/i.test(id)) sessionStorage.setItem(LIVE_KEY, JSON.stringify({ id, at: Date.now() }));
  } catch { /* storage unavailable: the sale just counts as a store sale */ }
}

export function liveOrigin(): string | undefined {
  try {
    const v = JSON.parse(sessionStorage.getItem(LIVE_KEY) ?? "null") as { id?: string; at?: number } | null;
    return v?.id && typeof v.at === "number" && Date.now() - v.at < 2 * 3600_000 ? v.id : undefined;
  } catch { return undefined; }
}

// =========================================================
// DINING TABLES V0.1
// =========================================================

export type DiningTableAvailability = "AVAILABLE" | "OCCUPIED";

export interface DiningTable {
  id: string;
  code: string;
  name: string;
  capacity: number;
  zone: string | null;
  availability: DiningTableAvailability;
}

export interface DiningTablesResponse {
  tenant: string;
  branch: string;
  total: number;
  available: number;
  occupied: number;
  tables: DiningTable[];
}

export interface DiningTableContextResponse {
  tenant: string;
  branch: string;
  timeZone: string;
  validOn: string;
  expiresAt: string;
  sessionBound: boolean;
  table: DiningTable;
}

/** LQ5: a return the business registered, as the customer sees it. */
export interface OrderRefundInfo {
  amount: number;
  reason: string;
  items: { name: string; quantity: number; amount: number }[];
  bank: string;
  lastDigits: string;
  paidAt: string | null;
}

export interface CreatedOrder {
  /** The cart already was this order: the first answer got lost. CHANGED when the data sent now is different. */
  replayed?: 'SAME' | 'CHANGED';
  paidWithQr?: boolean;
  refund?: OrderRefundInfo | null;
  id: string;
  orderNumber: string;
  trackingToken: string;
  orderGroup: string | null;
  orderType: FlashOrderType;
  status: FlashOrderStatus;
  paymentStatus: OrderPaymentStatus;
  orderOrigin: OrderOrigin;
  currency: string;

  fulfillment: FlashOrderFulfillment;

  deliveryRelationship:
    | {
        mode:
          | "JOINED_EXISTING"
          | "SEPARATE_DELIVERY";
      }
    | null;

  reservation: {
    id: string;
    reservationCode: string;
    trackingToken?: string;
    reservedFor: string;
    table?: {
      id: string;
      code: string;
      name: string;
    };
  } | null;

  tenant: {
    code: string;
    name?: string;
    /** The store's WhatsApp (tracking only). */
    whatsapp?: string | null;
  };

  branch: {
    code: string;
    name?: string;
  };

  items: Array<{
    product: {
      id: string;
      sku: string | null;
      name: string;
    };

    quantity: number;
    unitPrice: number;
    lineTotal: number;
    currency: string;
  }>;

  totals: {
    subtotal: number;
    discountTotal: number;
    deliveryFee: number;
    total: number;
  };

  tracking?: Array<{
    status: string;
    changedAt: string;
  }>;

  createdAt: string;
}

export interface PublicDeliveryLocation {
  routeIdentity?: string | null;
  routeStatus?: 'READY' | 'UNAVAILABLE' | 'MISSING_ORIGIN' | 'HIDDEN';
  driver?: { firstName: string; plate: string | null } | null;
  /** E4: a contracted fleet carries it («Envío por …»). */
  fleet?: { name: string } | null;
  branchOrigin?: {name: string; latitude: number; longitude: number} | null;
  order: {
    number: string;
    status: string;
    paymentStatus: string;
  };

  delivery: {
    status: string;
  };

  destination: {
    latitude: number;
    longitude: number;
  } | null;

  location: {
    latitude: number;
    longitude: number;
    accuracyMeters: number | null;
    headingDegrees: number | null;
    speedMps: number | null;
    capturedAt: string;
  } | null;

  route: {
    distanceMeters: number;
    durationSeconds: number;
    encodedPolyline: string;
  } | null;
}

export function getApiUrl(): string {
  if (typeof window !== "undefined") {
    return "";
  }

  const apiUrl =
    process.env.FLASH_API_INTERNAL_URL?.trim() ||
    process.env.FLASH_API_URL?.trim();

  if (!apiUrl) {
    throw new Error(
      "FLASH_API_INTERNAL_URL or FLASH_API_URL is not configured",
    );
  }

  return apiUrl.replace(/\/+$/, "");
}

export class FlashApiError extends Error {
  /** False when the API gave no reason a person can use: a screen may say its own text instead. */
  readonly explained: boolean;

  /** `detail` is the API's own text, for comparing; `message` is what the person reads, always in Spanish. */
  constructor(public readonly detail: string | null, public status: number, public retryAfterSeconds: number | null, /** Which case it is, when the API says it. */ public code: string | null = null) {
    const { text, explained } = spanishApiMessage(detail, status);
    super(text);
    this.name = 'FlashApiError';
    this.explained = explained;
  }
}

/** The error's text, or `fallback` when it does not say what happened. */
export function errorText(error: unknown, fallback: string): string {
  if (error instanceof FlashApiError) return error.explained ? error.message : fallback;
  return error instanceof Error && error.message ? error.message : fallback;
}

/** A lost connection, said in Spanish. It stays a TypeError, as `fetch` throws it; an abort or a timeout passes as it is. */
function connectionError(error: unknown): unknown {
  return error instanceof TypeError ? new TypeError(NO_CONNECTION, { cause: error }) : error;
}

export function normalizeRecoveryContactPhone(value: string): string {
  return value.replace(/\D/g, '').replace(/^(?:00591|591)([67]\d{7})$/, '$1');
}

export function recoveryAccessError(error: unknown): string {
  if (error instanceof FlashApiError) {
    if (error.status === 429) return error.retryAfterSeconds
      ? 'Demasiados intentos. Espera ' + Math.ceil(error.retryAfterSeconds / 60) + ' minuto(s) antes de intentar de nuevo.'
      : 'Demasiados intentos. Espera unos minutos antes de intentar de nuevo.';
    if (error.status === 401) return 'Verifica tu teléfono y código de recuperación. Si ya te registraste, usa tu código actual. Si la sesión no se conserva, abre FastPay en Safari o Chrome.';
    if (error.status === 400) return 'Revisa tu nombre, teléfono y código de 6 dígitos.';
    if (error.status === 409) return 'Esta cuenta necesita revisión. Solicita ayuda al comercio.';
  }
  return 'No pudimos verificar el acceso en este momento. Comprueba tu conexión. Tus pedidos existentes se conservan.';
}

export interface CustomerRecoveryProfile { fullName: string; phone: string; tenantCode: string; /** The data comes from the buyer's FastPay account. */ fastpayAccount?: boolean }
export function getCustomerRecoveryProfile(tenantCode: string) {
  return apiRequest<CustomerRecoveryProfile>('/api/v1/orders/recovery/profile?tenant=' + encodeURIComponent(tenantCode), {cache: 'no-store'});
}
export function registerCustomerRecovery(tenantCode: string, fullName: string, phone: string, pin?: string) {
  return apiRequest<{authenticated: boolean}>('/api/v1/orders/recovery/register', {method:'POST', body:JSON.stringify({tenantCode,fullName,phone,pin})});
}

export function updateCustomerRecoveryName(tenantCode: string, fullName: string, phone: string, pin: string) {
  return apiRequest<{authenticated: boolean}>('/api/v1/orders/recovery/profile/name', {method:'POST', body:JSON.stringify({tenantCode,fullName,phone,pin})});
}

export async function apiRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${getApiUrl()}${path}`, {
    credentials: "same-origin",
    ...options,

    headers: {
      "Content-Type": "application/json",
      ...(options?.headers ?? {}),
    },
  }).catch((error: unknown) => { throw connectionError(error); });

  if (!response.ok) {
    let detail: string | null = null;
    let retryAfterSeconds = Number(response.headers.get("Retry-After")) || null;
    let code: string | null = null;

    try {
      const error = await response.json();
      if (Number.isFinite(error?.retryAfterSeconds) && error.retryAfterSeconds > 0) retryAfterSeconds = error.retryAfterSeconds;

      if (typeof error?.message === "string") {
        detail = error.message;
      }
      if (typeof error?.code === "string") code = error.code;
    } catch {
      // Sin cuerpo JSON: queda el texto según el código HTTP.
    }

    throw new FlashApiError(detail, response.status, retryAfterSeconds, code);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const responseText = await response.text().catch((error: unknown) => { throw connectionError(error); });

  if (!responseText.trim()) {
    return undefined as T;
  }

  return JSON.parse(responseText) as T;
}

export type StoreProduct = { id: string; name: string; price: number | null; imageUrl: string | null };

/** The branch's products as the store shows them, without the sizes and colors that hang from another one. */
export async function getStoreProducts(tenantCode: string, branchCode: string, signal?: AbortSignal): Promise<StoreProduct[]> {
  const data = await apiRequest<{ categories?: { products?: { id: string; name: string; price?: number | string | null; imageUrl?: string | null; presentationParentId?: string | null }[] }[] }>(
    `/api/v1/catalog?tenant=${encodeURIComponent(tenantCode)}&branch=${encodeURIComponent(branchCode)}`, { cache: "no-store", signal });
  return (data.categories ?? []).flatMap((category) => (category.products ?? [])
    .filter((product) => !product.presentationParentId)
    .map((product) => ({ id: product.id, name: product.name, price: product.price == null ? null : Number(product.price), imageUrl: product.imageUrl ?? null })));
}

export function createCart(
  tenantCode: string,
  branchCode: string,
): Promise<CreatedCart> {
  return apiRequest<CreatedCart>("/api/v1/carts", {
    method: "POST",

    body: JSON.stringify({
      tenantCode,
      branchCode,
    }),
  });
}

export function getCart(cartToken: string): Promise<FlashCart> {
  return apiRequest<FlashCart>(`/api/v1/carts/${cartToken}`);
}

export function addCartItem(
  cartToken: string,
  productId: string,
  quantity = 1,
  riceChoice?: 'WHITE' | 'CHAUFA' | '',
): Promise<CartMutationItem> {
  return apiRequest<CartMutationItem>(`/api/v1/carts/${cartToken}/items`, {
    method: "POST",

    body: JSON.stringify({
      productId,
      quantity,
      riceChoice,
    }),
  });
}

export function updateCartItem(
  cartToken: string,
  productId: string,
  quantity: number,
  riceChoice?: 'WHITE' | 'CHAUFA' | '',
): Promise<CartMutationItem> {
  return apiRequest<CartMutationItem>(
    `/api/v1/carts/${cartToken}/items/${productId}`,
    {
      method: "PATCH",

      body: JSON.stringify({
        quantity,
        riceChoice,
      }),
    },
  );
}

export function removeCartItem(
  cartToken: string,
  productId: string,
  riceChoice?: 'WHITE' | 'CHAUFA' | '',
): Promise<{
  removed: boolean;
  productId: string;
}> {
  return apiRequest<{
    removed: boolean;
    productId: string;
  }>(`/api/v1/carts/${cartToken}/items/${productId}?riceChoice=${encodeURIComponent(riceChoice ?? "")}`, {
    method: "DELETE",
  });
}

// =========================================================
// DIRECCIONES DE DELIVERY
// =========================================================

export interface DeliveryAddressSuggestion {
  placeId: string;
  text: string;
  mainText: string | null;
  secondaryText: string | null;
}

export interface DeliveryAddressLocation {
  requiresMapConfirmation?: boolean;
  selectedOnMap?: boolean;
  placeId: string;
  formattedAddress: string;

  location: {
    latitude: number;
    longitude: number;
  };
}

export interface DeliveryAddressAutocompleteResponse {
  tenant: string;
  branch: string;
  suggestions: DeliveryAddressSuggestion[];
}

export interface DeliveryAddressResolveResponse {
  tenant: string;
  branch: string;
  location: DeliveryAddressLocation;
}

export interface DeliveryAddressGeocodeResponse {
  tenant: string;
  branch: string;
  location: DeliveryAddressLocation | null;
}

export function getDeliveryMapContext(tenantCode: string, branchCode: string, signal?: AbortSignal) {
  return apiRequest<{ tenant: string; branch: string; center: { latitude: number; longitude: number } | null }>('/api/v1/delivery/address/map-context', {
    method: 'POST', signal, body: JSON.stringify({ tenantCode, branchCode }),
  });
}
export function reverseDeliveryAddress(tenantCode: string, branchCode: string, point: { latitude: number; longitude: number }, signal?: AbortSignal) {
  return apiRequest<DeliveryAddressGeocodeResponse>('/api/v1/delivery/address/reverse', {
    method: 'POST', signal, body: JSON.stringify({ tenantCode, branchCode, ...point }),
  });
}

export function autocompleteDeliveryAddress(
  tenantCode: string,
  branchCode: string,
  input: string,
  signal?: AbortSignal,
): Promise<DeliveryAddressAutocompleteResponse> {
  return apiRequest<DeliveryAddressAutocompleteResponse>(
    "/api/v1/delivery/address/autocomplete",
    {
      method: "POST",
      signal,

      body: JSON.stringify({
        tenantCode,
        branchCode,
        input,
      }),
    },
  );
}

export function resolveDeliveryAddress(
  tenantCode: string,
  branchCode: string,
  placeId: string,
  signal?: AbortSignal,
): Promise<DeliveryAddressResolveResponse> {
  return apiRequest<DeliveryAddressResolveResponse>(
    "/api/v1/delivery/address/resolve",
    {
      method: "POST",
      signal,

      body: JSON.stringify({
        tenantCode,
        branchCode,
        placeId,
      }),
    },
  );
}

export function geocodeDeliveryAddress(
  tenantCode: string,
  branchCode: string,
  address: string,
  signal?: AbortSignal,
): Promise<DeliveryAddressGeocodeResponse> {
  return apiRequest<DeliveryAddressGeocodeResponse>(
    "/api/v1/delivery/address/geocode",
    {
      method: "POST",
      signal,

      body: JSON.stringify({
        tenantCode,
        branchCode,
        address,
      }),
    },
  );
}
// =========================================================
// CREAR PEDIDO
// =========================================================

export interface DeliveryCheckoutPreview {
  quoteToken: string; expiresAt: string; coverage: true;
  tenant: string; branch: string; currency: string;
  zone: { code: string; name: string }; minimumOrder: number;
  subtotal: number; discountTotal: number; deliveryFee: number; total: number;
  eta: { minMinutes: number; maxMinutes: number };
  deliveryMode: 'JOINED_EXISTING' | 'SEPARATE_DELIVERY';
}
export function quoteDeliveryCheckout(cartToken: string, fulfillment: FlashOrderFulfillmentInput): Promise<DeliveryCheckoutPreview> {
  return apiRequest<DeliveryCheckoutPreview>('/api/v1/orders/delivery-quote', {
    method: 'POST', body: JSON.stringify({ ...fulfillment, cartToken, orderType: 'DELIVERY' }),
  });
}

export function createOrder(
  cartToken: string,
  orderType: FlashOrderType,
  fulfillment: FlashOrderFulfillmentInput = {},
): Promise<CreatedOrder> {
  const send = () => apiRequest<CreatedOrder>("/api/v1/orders", {
    method: "POST",

    body: JSON.stringify({
      cartToken,
      orderType,
      ...fulfillment,
    }),
  });
  // The order may exist even if its answer got lost. Asking again returns that same order, never a second one.
  const lost = (error: unknown) => error instanceof TypeError || (error instanceof FlashApiError && (error.status === 502 || error.status === 504));
  const again = (wait: number) => async (error: unknown) => {
    if (!lost(error)) throw error;
    await new Promise((resolve) => setTimeout(resolve, wait));
    return send();
  };
  return send().catch(again(1000)).catch(again(3000));
}

export function getOrderTracking(trackingToken: string, signal?: AbortSignal): Promise<CreatedOrder> {
  return withReadDeadline(readSignal => apiRequest<CreatedOrder>(`/api/v1/orders/track/${encodeURIComponent(trackingToken)}`, {cache:"no-store",signal:readSignal}), {signal});
}

// =========================================================
// RECUPERACION DURABLE DE PEDIDOS DEL CLIENTE
// =========================================================

export interface CustomerRecoveryEnrollmentResponse {
  authenticated: true;
  tenantCode: string;
  recoveredOrderCount: number;
}

export interface CustomerRecoveryLoginResponse {
  authenticated: true;
  tenantCode: string;
}

export interface CustomerRecoveryOrdersResponse {
  authenticated: true;
  tenantCode: string;
  branchCode: string;
  orderTrackingTokens: string[];
  nextCursor?: string | null;
}

export function enrollCustomerRecovery(
  trackingToken: string,
  phone: string,
  pin: string,
): Promise<CustomerRecoveryEnrollmentResponse> {
  return apiRequest<CustomerRecoveryEnrollmentResponse>(
    "/api/v1/orders/recovery/enroll",
    {
      method: "POST",
      body: JSON.stringify({
        trackingToken,
        phone,
        pin,
      }),
    },
  );
}

export function loginCustomerRecovery(
  tenantCode: string,
  phone: string,
  pin: string,
): Promise<CustomerRecoveryLoginResponse> {
  return apiRequest<CustomerRecoveryLoginResponse>(
    "/api/v1/orders/recovery/login",
    {
      method: "POST",
      body: JSON.stringify({
        tenantCode,
        phone,
        pin,
      }),
    },
  );
}

export function getCustomerRecoveryOrders(
  tenantCode: string,
  branchCode: string,
  cursor?: string,
): Promise<CustomerRecoveryOrdersResponse> {
  const params = new URLSearchParams({
    tenant: tenantCode,
    branch: branchCode,
  });

  return apiRequest<CustomerRecoveryOrdersResponse>(
    `/api/v1/orders/recovery/orders?${params.toString()}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    {
      cache: "no-store",
    },
  );
}

export function logoutCustomerRecovery(): Promise<{
  authenticated: false;
}> {
  return apiRequest<{
    authenticated: false;
  }>("/api/v1/orders/recovery/logout", {
    method: "POST",
  });
}

export function getOrderDeliveryLocation(
  trackingToken: string, signal?: AbortSignal,
): Promise<PublicDeliveryLocation> {
  return withReadDeadline(readSignal => apiRequest<PublicDeliveryLocation>(
    `/api/v1/orders/track/${encodeURIComponent(
      trackingToken,
    )}/delivery-location`,
    {
      cache: "no-store", signal: readSignal,
    },
  ), {signal});
}

// =========================================================
// PAGOS QR
// =========================================================

export interface PaymentOrderSummary {
  id: string;
  orderNumber: string;
  trackingToken: string;
  status: FlashOrderStatus;
  paymentStatus: OrderPaymentStatus;
  orderOrigin: OrderOrigin;
  total: number;
  currency: string;
  reservationId: string | null;
  reservationStatus: string | null;
}

export interface PaymentAttempt {
  id: string;
  attemptNumber: number;
  method: "QR" | "CASH";
  provider: string;
  status: PaymentAttemptStatus;
  amount: number;
  currency: string;
  externalReference: string | null;
  providerPaymentId: string | null;
  providerTransactionId: string | null;
  qrPayload: string | null;
  qrContentType: "TEXT" | "IMAGE_BASE64" | null;
  qrMimeType: "image/png" | "image/jpeg" | null;
  expiresAt: string | null;
  paidAt: string | null;
  verifiedAt: string | null;
  cashReceivedAmount?: number | null;
  cashChangeAmount?: number | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * The bank may have this payment: nobody should be asked to pay again. A QR that was never shown and
 * already expired does not count (the API frees it when another one is made).
 */
export function isPaymentInReview(payment: PaymentAttempt | null, now = Date.now()): boolean {
  if (payment?.status !== "REVIEW_REQUIRED") return false;
  return Boolean(payment.providerPaymentId || payment.qrPayload) || !payment.expiresAt || new Date(payment.expiresAt).getTime() > now;
}

export interface CreateQrPaymentResponse {
  reused: boolean;
  order: PaymentOrderSummary;
  payment: PaymentAttempt;
}

export interface OrderPaymentResponse {
  order: PaymentOrderSummary;
  payment: PaymentAttempt | null;
}

export function createQrPayment(
  trackingToken: string,
  customerPhone?: string,
): Promise<CreateQrPaymentResponse> {
  return apiRequest<CreateQrPaymentResponse>(
    `/api/v1/payments/orders/${encodeURIComponent(trackingToken)}/qr`,
    {
      method: "POST",
      body: customerPhone ? JSON.stringify({ customerPhone }) : undefined,
    },
  );
}

/** The customer pays in cash when the order arrives (only where the branch allows it). */
export function createCashOnDeliveryPayment(
  trackingToken: string,
  idempotencyKey: string,
): Promise<CreateQrPaymentResponse> {
  return apiRequest<CreateQrPaymentResponse>(
    `/api/v1/payments/orders/${encodeURIComponent(trackingToken)}/cod`,
    { method: "POST", headers: { "Idempotency-Key": idempotencyKey } },
  );
}

export function getOrderPayment(
  trackingToken: string,
): Promise<OrderPaymentResponse> {
  return apiRequest<OrderPaymentResponse>(
    `/api/v1/payments/orders/${encodeURIComponent(trackingToken)}`,
  );
}

// =========================================================
// STAFF / OPERADORES
// =========================================================

export function getStaffBootstrapStatus(
  tenantCode: string,
  branchCode: string,
): Promise<{
  tenantCode: string;
  branchCode: string;
  bootstrapRequired: boolean;
}> {
  const params = new URLSearchParams({
    tenant: tenantCode,
    branch: branchCode,
  });

  return apiRequest(`/api/v1/staff/bootstrap-status?${params.toString()}`);
}

export interface CreatedStaffCredentials {
  user: StaffUserSummary;
  credentials: {
    userCode: string;
    temporaryPassword: string;
  };
}

export function bootstrapStaffAdmin(
  input: {
    tenantCode: string;
    branchCode: string;
    firstName: string;
    lastName: string;
    identityDocument?: string;
    phone?: string;
    email?: string;
  },
  opsAccessKey: string,
): Promise<CreatedStaffCredentials> {
  return apiRequest<CreatedStaffCredentials>(
    "/api/v1/staff/bootstrap-admin",
    {
      method: "POST",
      headers: {
        "X-Ops-Key": opsAccessKey,
      },
      body: JSON.stringify(input),
    },
  );
}

export function loginStaff(
  tenantCode: string,
  branchCode: string,
  userCode: string,
  password: string,
): Promise<{ authenticated: true; user: StaffSessionUser }> {
  return apiRequest("/api/v1/staff/auth/login", {
    method: "POST",
    body: JSON.stringify({
      tenantCode,
      branchCode,
      userCode,
      password,
    }),
  });
}

export function getStaffSession(signal?: AbortSignal): Promise<{
  authenticated: true;
  user: StaffSessionUser;
}> {
  return withReadDeadline(readSignal => apiRequest<{authenticated:true;user:StaffSessionUser}>("/api/v1/staff/auth/me", {cache:"no-store",signal:readSignal}), {signal});
}

export function getStaffTrackingDeliveries(): Promise<StaffTrackingResponse> {
  return apiRequest<StaffTrackingResponse>(
    "/api/v1/staff/tracking/deliveries",
  );
}

export interface StaffDeliveryHandoffResponse {
  changed: boolean;
  action: "PICKED_UP" | "UNCHANGED";
  delivery: {
    id: string;
    status: "PICKED_UP";
    pickedUpAt?: string;
  };
  order: {
    id: string;
    number: string;
    status: OperationalOrderStatus;
  };
  assignment: {
    id: string;
    number: number;
    status: string;
    acceptedAt: string | null;
    driver: {
      id: string;
      code: string;
      name: string;
    };
  };
}

export function handoffOperationalDelivery(
  deliveryId: string,
): Promise<StaffDeliveryHandoffResponse> {
  return apiRequest<StaffDeliveryHandoffResponse>(
    `/api/v1/staff/ops/deliveries/${encodeURIComponent(deliveryId)}/handoff`,
    {
      method: "PATCH",
    },
  );
}

export function changeStaffPassword(
  newPassword: string,
): Promise<{ changed: true; user: StaffSessionUser }> {
  return apiRequest("/api/v1/staff/auth/change-password", {
    method: "POST",
    body: JSON.stringify({ newPassword }),
  });
}

export function recoverStaffAdmin(
  tenantCode: string,
  branchCode: string,
  userCode: string,
  opsAccessKey: string,
): Promise<{
  user: { userCode: string; displayName: string };
  credentials: { userCode: string; temporaryPassword: string };
}> {
  return apiRequest("/api/v1/staff/auth/recover-admin", {
    method: "POST",
    headers: {
      "X-Ops-Key": opsAccessKey,
    },
    body: JSON.stringify({ tenantCode, branchCode, userCode }),
  });
}

export function logoutStaff(): Promise<{ loggedOut: true }> {
  // Stop local readers before starting the one server logout request.
  // A failed request does not silently restore an old monitor.
  announceStaffLogout();
  return apiRequest("/api/v1/staff/auth/logout", {
    method: "POST",
  });
}

export function getStaffUsers(): Promise<{
  tenantCode: string;
  branchCode: string;
  users: StaffUserSummary[];
}> {
  return apiRequest("/api/v1/staff/users");
}

export function createStaffUser(input: {
  firstName: string;
  lastName: string;
  identityDocument?: string;
  phone?: string;
  email?: string;
  role: StaffRole;
}): Promise<CreatedStaffCredentials> {
  return apiRequest<CreatedStaffCredentials>("/api/v1/staff/users", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function resetStaffCredentials(
  userId: string,
): Promise<CreatedStaffCredentials> {
  return apiRequest<CreatedStaffCredentials>(
    `/api/v1/staff/users/${encodeURIComponent(userId)}/reset-credentials`,
    {
      method: "POST",
    },
  );
}

export function updateStaffUserStatus(
  userId: string,
  status: "ACTIVE" | "INACTIVE",
): Promise<{
  changed: boolean;
  user: {
    id: string;
    userCode: string;
    displayName: string;
    status: "ACTIVE" | "INACTIVE";
  };
}> {
  return apiRequest(
    `/api/v1/staff/users/${encodeURIComponent(userId)}/status`,
    {
      method: "PATCH",
      body: JSON.stringify({ status }),
    },
  );
}

// =========================================================
// REPARTIDORES / DELIVERY ADMIN
// =========================================================

/** LQ4b: what FastPay pays a driver per delivery (same endpoint as Ops › Envíos › Regla de pago). */
export function setDeliveryDriverPayRule(driverId: string, payMode: "NONE" | "FIXED_PER_DELIVERY" | "PERCENT_OF_FEE", payValue: number) {
  return apiRequest<{ driverId: string; payMode: string; payValue: number }>(`/api/v1/ops/courier/drivers/${encodeURIComponent(driverId)}/pay-rule`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ payMode, payValue }),
  });
}

/** FastPay Envíos E1: a driver invited by phone who has not answered yet. */
export type DeliveryDriverInvitation = {
  id: string;
  phone: string;
  displayName: string;
  payMode: string;
  payValue: number;
  sentAt: string;
};

export function getDeliveryAdminDrivers(): Promise<{
  tenantCode: string;
  branchCode: string;
  drivers: DeliveryAdminDriverSummary[];
  /** Sent by the API since FastPay Envíos E1. */
  invitations?: DeliveryDriverInvitation[];
  /** E6: the plan's driver cap (active plus invited); max null = no cap. */
  limit?: { max: number | null; used: number; planName: string | null };
}> {
  return apiRequest("/api/v1/staff/drivers");
}

/** Whether drivers can sign in with their phone; without it the store still creates codes and passwords. */
export async function getDriverPhoneSignIn(): Promise<boolean> {
  try {
    const r = await apiRequest<{ phoneSignIn?: boolean }>("/api/v1/driver/auth/phone/status");
    return r.phoneSignIn === true;
  } catch {
    return false;
  }
}

export function inviteDeliveryDriver(input: {
  phone: string;
  firstName: string;
  lastName: string;
  payMode: "NONE" | "FIXED_PER_DELIVERY" | "PERCENT_OF_FEE";
  payValue: number;
}) {
  return apiRequest<{ drivers: DeliveryAdminDriverSummary[]; invitations?: DeliveryDriverInvitation[] }>(
    "/api/v1/staff/drivers/invitations",
    { method: "POST", body: JSON.stringify(input) },
  );
}

export function resendDriverInvitation(id: string) {
  return apiRequest(`/api/v1/staff/drivers/invitations/${encodeURIComponent(id)}/resend`, { method: "POST" });
}

export function cancelDriverInvitation(id: string) {
  return apiRequest(`/api/v1/staff/drivers/invitations/${encodeURIComponent(id)}/cancel`, { method: "POST" });
}

export function createDeliveryAdminDriver(input: {
  firstName: string;
  lastName: string;
  identityDocument: string;
  phone: string;
  email?: string;
  vehiclePlate: string;
}): Promise<CreatedDeliveryDriverCredentials> {
  return apiRequest<CreatedDeliveryDriverCredentials>(
    "/api/v1/staff/drivers",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export function updateDeliveryAdminDriverProfile(
  driverId: string,
  input: {
    firstName: string;
    lastName: string;
    identityDocument: string;
    phone: string;
    email?: string;
    vehiclePlate: string;
  },
): Promise<{ changed: true; driver: DeliveryAdminDriverSummary }> {
  return apiRequest(
    `/api/v1/staff/drivers/${encodeURIComponent(driverId)}/profile`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
}

export function resetDeliveryAdminDriverCredentials(
  driverId: string,
): Promise<{
  driver: { id: string; code: string; displayName: string };
  credentials: { driverCode: string; temporaryPassword: string };
}> {
  return apiRequest(
    `/api/v1/staff/drivers/${encodeURIComponent(driverId)}/reset-credentials`,
    {
      method: "POST",
    },
  );
}

export function updateDeliveryAdminDriverStatus(
  driverId: string,
  status: "ACTIVE" | "INACTIVE",
): Promise<{ changed: true; driver: DeliveryAdminDriverSummary }> {
  return apiRequest(
    `/api/v1/staff/drivers/${encodeURIComponent(driverId)}/status`,
    {
      method: "PATCH",
      body: JSON.stringify({ status }),
    },
  );
}

// =========================================================
// PAGO EN EFECTIVO - SOLO OPERACIONES
// =========================================================

export interface ConfirmOperationalCashPaymentInput {
  cashReceivedAmount: string;
  terminalReference: string;
}

export interface ConfirmOperationalCashPaymentResponse {
  changed: boolean;
  order: PaymentOrderSummary;
  payment: PaymentAttempt;
}

export function confirmOperationalCashPayment(
  orderId: string,
  input: ConfirmOperationalCashPaymentInput,
  idempotencyKey: string,
): Promise<ConfirmOperationalCashPaymentResponse> {
  return apiRequest<ConfirmOperationalCashPaymentResponse>(
    `/api/v1/ops/payments/orders/${encodeURIComponent(orderId)}/cash`,
    {
      method: "POST",

      headers: {
        "Idempotency-Key": idempotencyKey,
      },

      body: JSON.stringify(input),
    },
  );
}
// =========================================================
// CONSULTAR MESAS
// =========================================================

export function getDiningTables(
  tenantCode: string,
  branchCode: string,
): Promise<DiningTablesResponse> {
  const params = new URLSearchParams({
    tenant: tenantCode,
    branch: branchCode,
  });

  return apiRequest<DiningTablesResponse>(
    `/api/v1/tables?${params.toString()}`,
  );
}

export function getDiningTableContext(
  contextToken: string,
): Promise<DiningTableContextResponse> {
  const params = new URLSearchParams({
    token: contextToken,
  });

  return apiRequest<DiningTableContextResponse>(
    `/api/v1/tables/context?${params.toString()}`,
  );
}

// =========================================================
// OPERACIONES / KDS
// =========================================================

export type OperationalOrderStatus = FlashOrderStatus;

export type OperationalTableSessionStatus = "OPEN" | "CLOSED";

export interface OperationalOrderItem {
  productId: string | null;
  sku: string | null;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  /** T7: photo and size («Talla M») of the product today; missing on an older API. */
  imageUrl?: string | null;
  variant?: string | null;
  /** Paid or accepted when no units were left: the store has to find it or cancel. Missing on an older API. */
  shortage?: boolean;
}

export interface OperationalTableSession {
  id: string;
  status: OperationalTableSessionStatus;
  closedAt: string | null;
}

export interface OperationalOrder {
  id: string;
  orderNumber: string;
  trackingToken: string;
  orderType: FlashOrderType;
  status: OperationalOrderStatus;
  paymentStatus: OrderPaymentStatus;
  /** The customer chose cash on delivery: the driver collects it, preparation is not blocked. */
  cashOnDelivery?: boolean;
  /** Paid by QR: cancelling it means returning the money. */
  paidWithQr?: boolean;
  /** V5: the city of a courier shipment (null when it is not one). */
  shipCity?: string | null;
  orderOrigin: OrderOrigin;
  currency: string;
  total: number;
  deliveryFee?: number;
  discountTotal?: number;

  fulfillment: FlashOrderFulfillment;

  reservation: {
    id: string;
    reservationCode: string;
    reservedFor: string;
  } | null;

  tableSession: OperationalTableSession | null;

  delivery: {
    id: string;
    status: OperationalDeliveryStatus;

    relationshipRole:
      | "PRIMARY"
      | "ADDITIONAL"
      | null;

    memberCount: number;
    isShared: boolean;

    /** V6: FastPay drivers or the store's own delivery; missing on an older API. */
    carrier?: "FASTPAY" | "STORE";
    platformDelivery?: boolean;
    store?: { company: string; driver: string | null; trackingUrl: string | null; sentAt?: string | null } | null;

    assignment: {
      id: string;
      status: string | null;
      acceptedAt: string | null;
      driver: {
        id: string;
        code: string | null;
        name: string | null;
      } | null;
    } | null;
  } | null;

  items: OperationalOrderItem[];
  createdAt: string;
  updatedAt: string;
}

export interface OperationalOrdersResponse {
  tenant: string;
  branch: string;
  total: number;
  orders: OperationalOrder[];
}

export type OperationalDeliveryStatus =
  | "CREATED"
  | "WAITING_ASSIGNMENT"
  | "ASSIGNED"
  | "ACCEPTED"
  | "PICKED_UP"
  | "EN_ROUTE"
  | "ARRIVED"
  | "DELIVERED"
  | "FAILED"
  | "CANCELLED";

export interface OperationalDelivery {
  id: string;
  trackingToken: string;
  status: OperationalDeliveryStatus;

  order: {
    id: string;
    orderNumber: string;
    status: OperationalOrderStatus;
    paymentStatus: OrderPaymentStatus;
    total: number;
  };

  assignment: unknown | null;
}

export interface OperationalDeliveriesResponse {
  tenant: string;
  branch: string;
  status: string | null;
  total: number;
  deliveries: OperationalDelivery[];
}

export interface OperationalDeliveryDriver {
  id: string;
  code: string;
  displayName: string;
  phone: string;
  status: string;
  branchStatus: string;
  activeAssignments: number;
}

export interface OperationalDeliveryDriversResponse {
  tenant: string;
  branch: string;
  total: number;
  drivers: OperationalDeliveryDriver[];
}
export interface UpdatedOrderStatus {
  id: string;
  orderNumber: string;
  trackingToken: string;
  previousStatus: OperationalOrderStatus;
  status: OperationalOrderStatus;
  changed: boolean;
  updatedAt?: string;
}

export interface OperationalDiningTableOrder {
  id: string;
  orderNumber: string;
  orderType: "DINE_IN";
  status: OperationalOrderStatus;
  total: number;
  createdAt: string;
  updatedAt: string;
}

export interface OperationalDiningTableSession {
  id: string;
  status: "OPEN";
  openedAt: string;
  occupiedMinutes: number;
}

export interface OperationalDiningTable {
  id: string;
  code: string;
  name: string;
  capacity: number;
  zone: string | null;
  availability: DiningTableAvailability;
  tableSession: OperationalDiningTableSession | null;
  orders: OperationalDiningTableOrder[];
}

export interface OperationalDiningTablesResponse {
  tenant: string;
  branch: string;
  total: number;
  available: number;
  occupied: number;
  tables: OperationalDiningTable[];
}

export interface OperationalTableQrContextResponse {
  tenant: string;
  branch: string;
  timeZone: string;
  validOn: string;
  expiresAt: string;
  contextToken: string;
  menuUrl: string;
  permanentUrl: string;
  tableSession: {
    id: string;
    status: "OPEN";
  } | null;
  currentOrder: {
    orderNumber: string;
    trackingToken: string;
    status: FlashOrderStatus;
  } | null;
  table: DiningTable;
}

export interface OccupiedOperationalTableResponse {
  tenant: string;
  branch: string;

  table: {
    id: string;
    code: string;
    name: string;
    capacity: number;
    zone: string | null;
    availability: "OCCUPIED";
  };

  tableSession: {
    id: string;
    status: "OPEN";
    openedAt: string;
  };
}

export interface ClosedOperationalTableSessionResponse {
  tenant: string;
  branch: string;

  table: {
    id: string;
    code: string;
    name: string;
    availability: "AVAILABLE";
  };

  tableSession: {
    id: string;
    previousStatus: "OPEN";
    status: "CLOSED";
    closedAt: string;
    updatedAt: string;
  };
}

export interface AssignedOperationalOrderTableResponse {
  tenant: string;
  branch: string;

  order: {
    id: string;
    orderNumber: string;
    orderType: "DINE_IN";
    status: OperationalOrderStatus;
    tableCode: string;
    tableSessionId: string;
    changed: true;
  };

  table: {
    id: string;
    code: string;
    name: string;
    capacity: number;
    zone: string | null;
    availability: "OCCUPIED";
  };

  tableSession: {
    id: string;
    status: "OPEN";
    openedAt: string;
    created: boolean;
  };
}

export function getOperationalOrders(
  tenantCode: string,
  branchCode: string,
): Promise<OperationalOrdersResponse> {
  const params = new URLSearchParams({
    tenant: tenantCode,
    branch: branchCode,
  });

  return apiRequest<OperationalOrdersResponse>(
    `/api/v1/ops/orders?${params.toString()}`,
  );
}

export interface OrderHistoryEvent {
  at: string;
  type: "RECEIVED" | "QR_CREATED" | "QR_EXPIRED" | "PAID_QR" | "PAID_CASH" | "CONFIRMED" | "PREPARING" | "READY" | "COMPLETED" | "CANCELLED"
    | "ASSIGNED" | "ACCEPTED" | "PICKED_UP" | "EN_ROUTE" | "ARRIVED" | "DELIVERED" | "SHIPPED"
    | "PROBLEM_NO_ANSWER" | "PROBLEM_ADDRESS" | "PROBLEM_REFUSED" | "PROBLEM_INCIDENT";
  company: string | null;
  driver: string | null;
}
/** «Historial» of the Ops order panel: only stored times. */
export function getOrderHistory(orderId: string, signal?: AbortSignal) {
  return apiRequest<{ events: OrderHistoryEvent[] }>(`/api/v1/ops/orders/${orderId}/history`, { cache: "no-store", signal });
}

/** T7b: a driver reported a problem with an order already picked up, which is no longer on the board. */
export interface DeliveryProblem {
  id: string;
  /** CODE_LOCKED: nobody reported it, the driver typed the delivery code wrong five times. */
  reason: "NO_ANSWER" | "ADDRESS" | "REFUSED" | "INCIDENT" | "CODE_LOCKED";
  reportedAt: string;
  /** Only when this branch can recover the delivery; an older API does not send these three. */
  deliveryId?: string | null;
  codeLocked?: boolean;
  /** Other orders of the same delivery. */
  sharedWith?: string[];
  order: Pick<OperationalOrder, "id" | "orderNumber" | "orderOrigin" | "status" | "paymentStatus" | "currency" | "total" | "createdAt" | "items"> & {
    deliveryFee: number;
    discountTotal: number;
  };
  deliveryStatus: "PICKED_UP" | "EN_ROUTE" | "ARRIVED";
  packageDescription: string | null;
  customer: { name: string; phone: string; address: string; reference: string | null };
  /** `company` when the driver is of an outside fleet: then there is no phone. */
  driver: { name: string; phone: string | null; company: string | null };
  cashToCollect: number | null;
}
export function getDeliveryProblems(signal?: AbortSignal) {
  return apiRequest<{ problems: DeliveryProblem[] }>("/api/v1/ops/delivery-problems", { cache: "no-store", signal });
}
export function resolveDeliveryProblem(id: string) {
  return apiRequest<{ resolved: true; changed: boolean }>(`/api/v1/ops/delivery-problems/${encodeURIComponent(id)}/resolve`, { method: "POST" });
}
/** The driver can type the delivery code again, five more times. */
export function unlockDeliveryCode(deliveryId: string) {
  return apiRequest<{ changed: boolean }>(`/api/v1/ops/deliveries/${encodeURIComponent(deliveryId)}/unlock-code`, { method: "POST" });
}
/** The order came back to the store: the delivery ends and its orders are cancelled. */
export function returnDelivery(deliveryId: string) {
  return apiRequest<{ changed: boolean }>(`/api/v1/ops/deliveries/${encodeURIComponent(deliveryId)}/returned`, { method: "POST" });
}

// LQ5 «Registrar devolución» (Pencil hbQQN / EN8v4 / aJ6AY).
export interface RefundableOrder {
  id: string;
  orderNumber: string;
  orderType: string;
  customerName: string | null;
  customerPhone: string | null;
  deliveryAddress: string | null;
  subtotal: number;
  discountTotal: number;
  deliveryFee: number;
  total: number;
  currency: string;
  commission: number;
  /** Cancelled after being paid: everything paid goes back, with no deadline. */
  cancelled: boolean;
  paidAmount: number;
  /** When it was delivered, completed or cancelled. */
  doneAt: string;
  paidAt: string | null;
  /** The driver who delivered it, for «Entregado por …». */
  driverName?: string | null;
  /** null when cancelled. */
  deadline: string | null;
  items: { id: string; name: string; quantity: number; lineTotal: number }[];
  history: { at: string; status: string }[];
  canRefund: boolean;
  refund: {
    amount: number;
    commissionReturned: number;
    reason: string;
    items: { name: string; quantity: number; amount: number }[];
    holderName: string;
    bank: string;
    lastDigits: string;
    createdAt: string;
    createdBy: string | null;
    status: "PENDING" | "IN_BATCH" | "PAID";
    paidAt: string | null;
  } | null;
}

export function getRefundableOrders(): Promise<{ reasons: string[]; days: number; orders: RefundableOrder[] }> {
  return apiRequest(`/api/v1/ops/orders/refunds`);
}

export function registerOrderRefund(
  orderId: string,
  body: {
    items: { orderItemId: string; quantity: number }[];
    reason: string;
    account: { bank: string; accountType: "SAVINGS" | "CHECKING"; accountNumber: string; holderName: string; holderDocument: string };
  },
): Promise<RefundableOrder> {
  return apiRequest<RefundableOrder>(`/api/v1/ops/orders/${orderId}/refund`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function getOperationalDeliveries(
  tenantCode: string,
  branchCode: string,
  opsAccessKey: string,
  status?: OperationalDeliveryStatus,
): Promise<OperationalDeliveriesResponse> {
  const params = new URLSearchParams({
    tenant: tenantCode,
    branch: branchCode,
  });

  if (status) {
    params.set("status", status);
  }

  return apiRequest<OperationalDeliveriesResponse>(
    `/api/v1/ops/deliveries?${params.toString()}`,
    {
      headers: {
        "X-Ops-Key": opsAccessKey,
      },
    },
  );
}
export function getOperationalDeliveryDrivers(
  tenantCode: string,
  branchCode: string,
  opsAccessKey: string,
): Promise<OperationalDeliveryDriversResponse> {
  const params = new URLSearchParams({
    tenant: tenantCode,
    branch: branchCode,
  });

  return apiRequest<OperationalDeliveryDriversResponse>(
    `/api/v1/ops/delivery-drivers?${params.toString()}`,
    {
      headers: {
        "X-Ops-Key": opsAccessKey,
      },
    },
  );
}

export function assignOperationalDelivery(
  deliveryId: string,
  driverId: string,
  tenantCode: string,
  branchCode: string,
  opsAccessKey: string,
): Promise<unknown> {
  const params = new URLSearchParams({
    tenant: tenantCode,
    branch: branchCode,
  });

  return apiRequest<unknown>(
    `/api/v1/ops/deliveries/${encodeURIComponent(deliveryId)}/assignment?${params.toString()}`,
    {
      method: "PATCH",

      headers: {
        "X-Ops-Key": opsAccessKey,
      },

      body: JSON.stringify({
        driverId,
      }),
    },
  );
}
export function updateOperationalOrderStatus(
  orderId: string,
  status: OperationalOrderStatus,
): Promise<UpdatedOrderStatus> {
  return apiRequest<UpdatedOrderStatus>(
    `/api/v1/ops/orders/${orderId}/status`,
    {
      method: "PATCH",

      body: JSON.stringify({
        status,
      }),
    },
  );
}

export function getOperationalTables(
  tenantCode: string,
  branchCode: string,
): Promise<OperationalDiningTablesResponse> {
  const params = new URLSearchParams({
    tenant: tenantCode,
    branch: branchCode,
  });

  return apiRequest<OperationalDiningTablesResponse>(
    `/api/v1/ops/tables?${params.toString()}`,
  );
}

export function getOperationalTableQrContext(
  tableId: string,
  tenantCode: string,
  branchCode: string,
): Promise<OperationalTableQrContextResponse> {
  const params = new URLSearchParams({
    tenant: tenantCode,
    branch: branchCode,
  });

  return apiRequest<OperationalTableQrContextResponse>(
    `/api/v1/ops/tables/${tableId}/qr-context?${params.toString()}`,
  );
}

export function occupyOperationalTable(
  tableId: string,
  tenantCode: string,
  branchCode: string,
): Promise<OccupiedOperationalTableResponse> {
  const params = new URLSearchParams({
    tenant: tenantCode,
    branch: branchCode,
  });

  return apiRequest<OccupiedOperationalTableResponse>(
    `/api/v1/ops/tables/${tableId}/occupy?${params.toString()}`,
    {
      method: "POST",
    },
  );
}

export function closeOperationalTableSession(
  sessionId: string,
  tenantCode: string,
  branchCode: string,
): Promise<ClosedOperationalTableSessionResponse> {
  const params = new URLSearchParams({
    tenant: tenantCode,
    branch: branchCode,
  });

  return apiRequest<ClosedOperationalTableSessionResponse>(
    `/api/v1/ops/table-sessions/${sessionId}/close?${params.toString()}`,
    {
      method: "PATCH",
    },
  );
}

export function assignOperationalOrderToTable(
  orderId: string,
  tableId: string,
  tenantCode: string,
  branchCode: string,
): Promise<AssignedOperationalOrderTableResponse> {
  const params = new URLSearchParams({
    tenant: tenantCode,
    branch: branchCode,
  });

  return apiRequest<AssignedOperationalOrderTableResponse>(
    `/api/v1/ops/orders/${orderId}/table-session?${params.toString()}`,
    {
      method: "PATCH",

      body: JSON.stringify({
        tableId,
      }),
    },
  );
}

// =========================================================
// RESERVAS DE MESAS V0.1
// =========================================================

export type TableReservationStatus =
  "PENDING" | "CONFIRMED" | "SEATED" | "COMPLETED" | "CANCELLED" | "NO_SHOW";

export type ReservationSlotAvailability = "AVAILABLE" | "CAPACITY" | "RESERVED";

export interface ReservationTable {
  id: string;
  code: string;
  name: string;
  capacity: number;
  zone: string | null;
}

export interface TableReservation {
  id: string;
  reservationCode: string;
  trackingToken: string;
  status: TableReservationStatus;
  reservedFor: string;
  reservedUntil: string;
  durationMinutes: number;
  partySize: number;
  customerName: string;
  customerPhone: string;
  customerNotes: string | null;
  source: "WEB" | "OPS" | "PHONE";
  table: ReservationTable;
  tableSession: {
    id: string;
    status: "OPEN" | "CLOSED";
    openedAt: string;
    closedAt: string | null;
  } | null;
  preorder: {
    id: string;
    orderNumber: string;
    trackingToken: string;
    status: OperationalOrderStatus;
    currency: string;
    total: number;
    scheduledFor: string | null;
    tableSessionId: string | null;
  } | null;
  confirmedAt: string | null;
  seatedAt: string | null;
  cancelledAt: string | null;
  noShowAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReservationAvailabilityResponse {
  tenant: string;
  branch: string;
  timeZone: string;
  reservedFor: string;
  reservedUntil: string;
  durationMinutes: number;
  partySize: number;
  total: number;
  available: number;
  tables: Array<
    ReservationTable & {
      currentAvailability: DiningTableAvailability;
      slotAvailability: ReservationSlotAvailability;
      available: boolean;
    }
  >;
}

export interface CreateTableReservationInput {
  tenantCode: string;
  branchCode: string;
  tableId: string;
  reservedFor: string;
  durationMinutes: number;
  partySize: number;
  customerName: string;
  customerPhone: string;
  customerNotes?: string;
}

export interface TableReservationResponse {
  tenant: string;
  branch: string;
  timeZone: string;
  reservation: TableReservation;
}

export interface OperationalReservationsResponse {
  tenant: string;
  branch: string;
  timeZone: string;
  from: string;
  to: string;
  status: TableReservationStatus | null;
  total: number;
  reservations: TableReservation[];
}

export interface UpdatedOperationalReservationResponse extends TableReservationResponse {
  previousStatus: TableReservationStatus;
  changed: boolean;
}

export interface CheckedInReservationResponse extends TableReservationResponse {
  previousStatus: "PENDING" | "CONFIRMED";
  table: {
    id: string;
    code: string;
    name: string;
    availability: "OCCUPIED";
  };
  tableSession: {
    id: string;
    status: "OPEN";
    openedAt: string;
  };
}

export function getReservationAvailability(
  tenantCode: string,
  branchCode: string,
  reservedFor: string,
  durationMinutes: number,
  partySize: number,
): Promise<ReservationAvailabilityResponse> {
  const params = new URLSearchParams({
    tenant: tenantCode,
    branch: branchCode,
    reservedFor,
    durationMinutes: String(durationMinutes),
    partySize: String(partySize),
  });

  return apiRequest<ReservationAvailabilityResponse>(
    `/api/v1/reservations/availability?${params.toString()}`,
  );
}

export function createTableReservation(
  input: CreateTableReservationInput,
): Promise<TableReservationResponse> {
  return apiRequest<TableReservationResponse>("/api/v1/reservations", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function getTableReservationTracking(
  trackingToken: string,
): Promise<TableReservationResponse> {
  return apiRequest<TableReservationResponse>(
    `/api/v1/reservations/track/${trackingToken}`,
  );
}

export function getOperationalReservations(
  tenantCode: string,
  branchCode: string,
  status?: TableReservationStatus,
): Promise<OperationalReservationsResponse> {
  const params = new URLSearchParams({
    tenant: tenantCode,
    branch: branchCode,
  });

  if (status) {
    params.set("status", status);
  }

  return apiRequest<OperationalReservationsResponse>(
    `/api/v1/ops/reservations?${params.toString()}`,
  );
}

export function updateOperationalReservationStatus(
  reservationId: string,
  status: "CONFIRMED" | "CANCELLED" | "NO_SHOW",
  tenantCode: string,
  branchCode: string,
): Promise<UpdatedOperationalReservationResponse> {
  const params = new URLSearchParams({
    tenant: tenantCode,
    branch: branchCode,
  });

  return apiRequest<UpdatedOperationalReservationResponse>(
    `/api/v1/ops/reservations/${reservationId}/status?${params.toString()}`,
    {
      method: "PATCH",
      body: JSON.stringify({ status }),
    },
  );
}

export function checkInOperationalReservation(
  reservationId: string,
  tenantCode: string,
  branchCode: string,
): Promise<CheckedInReservationResponse> {
  const params = new URLSearchParams({
    tenant: tenantCode,
    branch: branchCode,
  });

  return apiRequest<CheckedInReservationResponse>(
    `/api/v1/ops/reservations/${reservationId}/check-in?${params.toString()}`,
    {
      method: "POST",
    },
  );
}

export interface PublicDeliveryPod {
  delivery: {
    id: string;
    status: "ARRIVED";
  };

  pod: {
    status: "ACTIVE";
    code: string;
  };
}

export function getOrderDeliveryPod(
  trackingToken: string,
): Promise<PublicDeliveryPod> {
  const normalizedTrackingToken =
    trackingToken.trim();

  if (!normalizedTrackingToken) {
    return Promise.reject(
      new Error(
        "trackingToken is required",
      ),
    );
  }

  return apiRequest<PublicDeliveryPod>(
    `/api/v1/orders/track/${encodeURIComponent(
      normalizedTrackingToken,
    )}/delivery-pod`,
  );
}

export interface AdminDevQrPaymentStatus {
  enabled: boolean;
  developmentOnly: true;
  provider: "BCP_QR";
  environment: string;
}

export interface AdminDevQrPaymentResult {
  changed: boolean;
  order: {
    number: string;
    status: string;
    paymentStatus: string;
  };
  payment: {
    attemptNumber: number;
    status: string;
    provider: string;
  };
}

export function getAdminDevQrPaymentStatus(): Promise<AdminDevQrPaymentStatus> {
  return apiRequest<AdminDevQrPaymentStatus>(
    "/api/v1/staff/admin/dev-payments/status",
  );
}

export function simulateAdminDevQrPayment(
  orderNumber: string,
): Promise<AdminDevQrPaymentResult> {
  return apiRequest<AdminDevQrPaymentResult>(
    `/api/v1/staff/admin/dev-payments/orders/${encodeURIComponent(
      orderNumber,
    )}/simulate-qr-paid`,
    {
      method: "POST",
    },
  );
}

export function linkCustomerRecoveryOrders(tenantCode: string, branchCode: string, trackingTokens: string[]) {
  return apiRequest<{linked:number}>("/api/v1/orders/recovery/link", {method:"POST",body:JSON.stringify({tenantCode,branchCode,trackingTokens})});
}

export interface StaffBranchLocation {
  tenantCode:string;branchCode:string;branchName:string;address:string;
  latitude:number|null;longitude:number|null;deliveryEnabled:boolean;revision:string;
}
export function getStaffBranchLocation(signal?:AbortSignal) {
  return apiRequest<StaffBranchLocation>('/api/v1/staff/branch-location',{cache:'no-store',signal});
}
export function saveStaffBranchLocation(input:{address:string;latitude:number;longitude:number;revision:string}) {
  return apiRequest<StaffBranchLocation>('/api/v1/staff/branch-location',{method:'PATCH',body:JSON.stringify(input)});
}

export interface OperationsCapabilities {
  version: 'operations.access.v1';
  tenantCode: string;
  branchCode: string;
  /** T7: names, logo and colour of the business; missing on an older API. */
  store?: { name: string; branchName: string; logoUrl: string | null; brandColor: string | null; /** Where its customers enter (https://<sub>.fastpay.com.bo or its own domain); null when it opens by its path. */ origin?: string | null } | null;
  permissions: string[];
  orderStatuses: string[];
  /** Contracted products (COMMERCE, DELIVERY); missing on an older API. */
  products?: string[];
  /** P5: services the business offers (TAKEAWAY, DELIVERY, SHIPPING, DINE_IN, RESERVATIONS); missing on an older API. */
  services?: OfferedService[];
  /** Present only while the subscription is due soon or overdue (R4b). */
  subscription?: {
    state: 'DUE_SOON' | 'GRACE' | 'OVERDUE';
    daysLeft: number;
    paidUntil: string;
    suspendsOn: string;
  } | null;
}
export function getOperationsCapabilities(): Promise<OperationsCapabilities> {
  return apiRequest<OperationsCapabilities>('/api/v1/ops/access', { cache: 'no-store' });
}

export type BranchServiceKey = 'ORDERING'|'DELIVERY'|'TAKEAWAY'|'PICKUP'|'DINE_IN'|'RESERVATIONS';
export type BranchServiceState = 'ENABLED'|'DRAINING'|'DISABLED';
export interface BranchServices {
  tenantCode:string;branchCode:string;revision:string;
  states:Record<BranchServiceKey,BranchServiceState>;
  labels:Record<BranchServiceKey,string>;active:Record<BranchServiceKey,number>;
  deliveryConfigured:boolean;
  /** Store orders may be paid in cash on delivery (the driver collects it). */
  cashOnDelivery?:boolean;
  /** P5: services the business offers; the others are not shown. Missing on an older API. */
  offered?:OfferedService[];
}
export type OfferedService = 'TAKEAWAY'|'DELIVERY'|'SHIPPING'|'DINE_IN'|'RESERVATIONS';
/** Which offered service a branch service belongs to (ORDERING is the store itself). */
export const OFFER_OF: Record<BranchServiceKey, OfferedService|null> = {ORDERING:null,DELIVERY:'DELIVERY',TAKEAWAY:'TAKEAWAY',PICKUP:'TAKEAWAY',DINE_IN:'DINE_IN',RESERVATIONS:'RESERVATIONS'};
export interface BranchCatalogProduct {id:string;name:string;category:string;price:string;currency:string;available:boolean;priceLocked:boolean;revision:string;imageUrl?:string|null;parentId?:string|null;variant?:boolean;size?:string|null;color?:string|null;stock?:number|null;}
// I1 Inventario: stock adjustments and movement history.
export type StockAdjustKind='RECEIVED'|'COUNT'|'LOSS'|'UNTRACK';
export type StockMovementKind='ORDER'|'ORDER_RETURNED'|'HOLD_EXPIRED'|'ORDER_RETAKEN'|'INITIAL'|'RECEIVED'|'COUNT'|'LOSS'|'UNTRACKED'|'VARIANTS';
export interface StockMovement {id:string;at:string;kind:StockMovementKind;delta:number;balance:number|null;note:string|null;orderNumber:number|null;channel:'POS'|'ONLINE'|null;person:string|null;variant:string|null;}
export function getStockMovements(id:string,signal?:AbortSignal){return apiRequest<{name:string;stock:number|null;variants:boolean;movements:StockMovement[]}>('/api/v1/ops/branch-configuration/products/'+encodeURIComponent(id)+'/stock-movements',{cache:'no-store',signal});}
export function adjustProductStock(id:string,value:{kind:StockAdjustKind;quantity?:number;note?:string|null}){return apiRequest<{stock:number|null;changed:boolean}>('/api/v1/ops/branch-configuration/products/'+encodeURIComponent(id)+'/stock',{method:'POST',body:JSON.stringify(value)});}

// R4c: catalog setup by the business ADMIN (categories, product photos, logo).
export interface CatalogCategory {id:string;name:string;slug:string;sortOrder:number;active:boolean;productCount:number;requiresRice?:boolean;canRequireRice?:boolean;}
const CONFIG = '/api/v1/ops/branch-configuration';
export function getCatalogCategories(signal?:AbortSignal){return apiRequest<{categories:CatalogCategory[]}>(CONFIG+'/categories',{cache:'no-store',signal});}
export function createCatalogCategory(name:string){return apiRequest<{id:string;name:string;slug:string}>(CONFIG+'/categories',{method:'POST',body:JSON.stringify({name})});}
export function updateCatalogCategory(id:string,value:{name?:string;active?:boolean;move?:'up'|'down';requiresRice?:boolean}){return apiRequest<{updated:true}>(CONFIG+'/categories/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify(value)});}
/** Uploads an image already resized in the browser (see lib/image-resize.ts). */
export function uploadCatalogImage(image:Blob){return apiRequest<{id:string;url:string}>(CONFIG+'/images',{method:'POST',body:image,headers:{'Content-Type':image.type}});}
export type StoreLayoutValue='VITRINA'|'MOSTRADOR'|'LIBRETA'|'TARJETAS'|'FOGON'|'COLECCION'|'ESCAPARATE';
export function getCatalogBranding(signal?:AbortSignal){return apiRequest<{logoUrl:string|null;storeLayout?:StoreLayoutValue}>(CONFIG+'/branding',{cache:'no-store',signal});}
export function setStoreLayout(storeLayout:StoreLayoutValue){return apiRequest<{storeLayout:StoreLayoutValue}>(CONFIG+'/branding/store-layout',{method:'PATCH',body:JSON.stringify({storeLayout})});}
export function setCatalogLogo(imageId:string|null){return apiRequest<{logoUrl:string|null}>(CONFIG+'/branding/logo',{method:'PATCH',body:JSON.stringify({imageId})});}
export function getBranchServices(signal?:AbortSignal){return apiRequest<BranchServices>('/api/v1/ops/branch-configuration/services',{cache:'no-store',signal});}
export function saveBranchPayments(value:{cashOnDelivery:boolean;reason:string}){return apiRequest<{cashOnDelivery:boolean}>('/api/v1/ops/branch-configuration/payments',{method:'PATCH',body:JSON.stringify(value)});}
export function saveBranchServices(value:{revision:string;states:BranchServices['states'];reason:string}){return apiRequest('/api/v1/ops/branch-configuration/services',{method:'PATCH',body:JSON.stringify(value)});}
export function getBranchCatalog(signal?:AbortSignal){return apiRequest<{products:BranchCatalogProduct[]}>('/api/v1/ops/branch-configuration/products',{cache:'no-store',signal});}
// V2 clothing: garment photos (each may belong to a colour) and size guides per category.
export interface GarmentPhoto {imageId:string;url:string;color:string|null;}
export interface SizeGuideData {measures:string[];rows:{size:string;values:(number|null)[]}[];}
export function getSizeGuide(categoryId:string,signal?:AbortSignal){return apiRequest<{categoryId:string;categoryName:string;guide:(SizeGuideData&{updatedAt:string})|null;sizes:string[]}>(CONFIG+'/categories/'+encodeURIComponent(categoryId)+'/size-guide',{cache:'no-store',signal});}
export function saveSizeGuide(categoryId:string,guide:SizeGuideData){return apiRequest<{categoryId:string;guide:SizeGuideData}>(CONFIG+'/categories/'+encodeURIComponent(categoryId)+'/size-guide',{method:'PATCH',body:JSON.stringify(guide)});}
export function deleteSizeGuide(categoryId:string){return apiRequest<{categoryId:string;guide:null}>(CONFIG+'/categories/'+encodeURIComponent(categoryId)+'/size-guide',{method:'DELETE',body:'{}'});}
// T8: everything of one product on a single page, saved together. What is not sent does not change.
export interface GarmentColor {name:string;hex:string|null;}
export interface GarmentCell {color:string|null;size:string;stock:number;price:string|null;}
export interface GarmentGrid {revision:string;colors:GarmentColor[];sizes:string[];cells:GarmentCell[];}
export interface ProductPresentation {id:string;label:string;price:string;available:boolean;}
export interface ProductSheet {id:string;revision:string;name:string;description:string;categoryId:string;price:string;currency:string;priceLocked:boolean;available:boolean;stock:number|null;photos:GarmentPhoto[];maxPhotos:number;variants:GarmentGrid;presentations:ProductPresentation[];}
export interface ProductSheetChange {revision:string;reason:string;name?:string;description?:string;categoryId?:string;price?:string;available?:boolean;photos?:{imageId:string;color:string|null}[];variants?:GarmentGrid;presentations?:{id:string;price:string;available:boolean}[];}
export function getProductSheet(id:string,signal?:AbortSignal){return apiRequest<ProductSheet>(CONFIG+'/products/'+encodeURIComponent(id)+'/sheet',{cache:'no-store',signal});}
export function saveProductSheet(id:string,value:ProductSheetChange){return apiRequest<{saved:true}>(CONFIG+'/products/'+encodeURIComponent(id)+'/sheet',{method:'PATCH',body:JSON.stringify(value)});}
export function getPublicBranchServices(tenant:string,branch:string,signal?:AbortSignal){return apiRequest<{available:Record<BranchServiceKey,boolean>;cashOnDelivery?:boolean;storeDelivery?:boolean;delivery?:{etaMin:number;etaMax:number;feeFrom:number|null;minimumOrder:number|null}|null;pickupMinutes?:number|null}>('/api/v1/catalog/services?tenant='+encodeURIComponent(tenant)+'&branch='+encodeURIComponent(branch),{cache:'no-store',signal});}

/** `requiresSizes`: its products need a size with its price. `fixedPrice`: the branch's sauce promotion sets it. */
export interface ProductCategoryOption {id:string;name:string;slug:string;requiresSizes?:boolean;fixedPrice?:string|null;}
export interface ProductCreation {requestId:string;name:string;description:string;categoryId:string;price:string;available:boolean;presentations:{label:string;price:string}[];reason:string;stock?:number|null;}
export interface ProductDeletion {canDelete:boolean;reasons:string[];revision:string;products:{id:string;name:string}[];count:number;}
export function getProductCreationOptions(signal?:AbortSignal){return apiRequest<{categories:ProductCategoryOption[]}>('/api/v1/ops/branch-configuration/product-creation-options',{cache:'no-store',signal});}
export function createBranchProduct(value:ProductCreation){return apiRequest<{id:string}>('/api/v1/ops/branch-configuration/products',{method:'POST',body:JSON.stringify(value)});}
export function getProductDeletion(id:string,signal?:AbortSignal){return apiRequest<ProductDeletion>('/api/v1/ops/branch-configuration/products/'+encodeURIComponent(id)+'/deletion',{cache:'no-store',signal});}
export function deleteBranchProduct(id:string,value:{requestId:string;revision:string;reason:string}){return apiRequest('/api/v1/ops/branch-configuration/products/'+encodeURIComponent(id),{method:'DELETE',body:JSON.stringify(value)});}

export interface CashSummary {
 date: string; timezone: string; kind: 'CURRENT_STATE_REPORT';
 totals: Array<{currency: string; category: string; count: string; amount: string}>;
 reviewRequired: Array<{orderNumber: string; status: string; currency: string; total: string}>;
 reviewRequiredCount: string; limit: number; note: string;
}
export function getCashSummary(date: string): Promise<CashSummary> {
 return apiRequest<CashSummary>('/api/v1/ops/payments/summary?date='+encodeURIComponent(date), {cache:'no-store'});
}
/** R1 «Ventas» in Caja: paid orders of a period, with how each was paid and handed over. */
export interface SaleRecord {
  id: string; orderNumber: string; day: string; time: string; amount: number; deliveryFee: number; refunded: number;
  cancelled: boolean; tableCode: string | null; payment: string; fulfillment: string; origin: string; seller: string | null;
  items: { name: string; quantity: number }[];
}
export interface SalesReport {
  from: string; to: string;
  total: { count: number; amount: number; refunded: number; refundedCount: number };
  byPayment: { code: string; count: number; amount: number }[];
  byFulfillment: { code: string; count: number; amount: number }[];
  sales: SaleRecord[];
  hasMore: boolean;
}
export function getSalesReport(query: { from: string; to: string; payment: string; fulfillment: string; origin: string; offset?: number; all?: boolean }, signal?: AbortSignal) {
  const params = new URLSearchParams({ from: query.from, to: query.to });
  for (const name of ['payment', 'fulfillment', 'origin'] as const) if (query[name]) params.set(name, query[name]);
  if (query.offset) params.set('offset', String(query.offset));
  if (query.all) params.set('all', '1');
  return apiRequest<SalesReport>('/api/v1/ops/payments/sales?' + params.toString(), { cache: 'no-store', signal });
}
/** CV1 «Comprobante de venta»: `number` is null until it is issued. */
export type ReceiptPaper = 'ROLL_80' | 'LETTER';
export interface ReceiptStore { name: string; legalName: string | null; taxId: string | null; branchName: string; address: string | null; phone: string | null; footer: string | null; logoUrl: string | null }
export interface ReceiptSettings { store: ReceiptStore; paper: ReceiptPaper; ready: boolean }
export interface SaleReceipt {
  orderId: string; number: string | null; issuedAt: string | null; paper: ReceiptPaper; ready: boolean; store: ReceiptStore; cancelled: boolean;
  sale: {
    orderNumber: string; paidAt: string; payment: string; fulfillment: string; origin: string; seller: string | null; tableCode: string | null;
    items: { name: string; quantity: number; unitPrice: number; total: number }[];
    subtotal: number; discount: number; deliveryFee: number; total: number; totalInWords: string; received: number | null; change: number | null;
  };
  customer: { name: string | null; document: string | null };
  refund: { amount: number; date: string | null; items: { name: string; quantity: number }[]; remaining: number } | null;
}
const receiptPath = (orderId: string) => `/api/v1/ops/payments/sales/${encodeURIComponent(orderId)}/receipt`;
export function getSaleReceipt(orderId: string, signal?: AbortSignal) {
  return apiRequest<SaleReceipt>(receiptPath(orderId), { cache: 'no-store', signal });
}
export function issueSaleReceipt(orderId: string, input: { customerName: string; customerDocument: string }) {
  return apiRequest<SaleReceipt>(receiptPath(orderId), { method: 'POST', body: JSON.stringify(input) });
}
/** The buyer's own receipt, by the tracking link of the order. */
const buyerReceiptPath = (trackingToken: string) => `/api/v1/orders/track/${encodeURIComponent(trackingToken)}/receipt`;
export function getBuyerReceipt(trackingToken: string, signal?: AbortSignal) {
  return apiRequest<SaleReceipt>(buyerReceiptPath(trackingToken), { cache: 'no-store', signal });
}
export function issueBuyerReceipt(trackingToken: string, input: { customerName: string; customerDocument: string }) {
  return apiRequest<SaleReceipt>(buyerReceiptPath(trackingToken), { method: 'POST', body: JSON.stringify(input) });
}
export function getReceiptSettings(signal?: AbortSignal) {
  return apiRequest<ReceiptSettings>('/api/v1/ops/payments/receipt-settings', { cache: 'no-store', signal });
}
export function saveReceiptSettings(input: { legalName: string; taxId: string; phone: string; footer: string; paper: ReceiptPaper }) {
  return apiRequest<ReceiptSettings>('/api/v1/ops/payments/receipt-settings', { method: 'PUT', body: JSON.stringify(input) });
}
export function reconcileCashSummaryOrder(orderNumber: string): Promise<unknown> {
 return apiRequest('/api/v1/ops/payments/'+encodeURIComponent(orderNumber)+'/reconcile', {method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
}

// =========================================================
// ETAPA 3 · MERCADO DE TIENDAS
// =========================================================

export type BusinessCategory = 'COMIDA' | 'MERCADO' | 'FARMACIA' | 'ROPA' | 'TECNOLOGIA' | 'ELECTRODOMESTICOS' | 'HOGAR' | 'BELLEZA' | 'OTROS';
export interface MarketplaceStore {
  code: string;
  name: string;
  category: BusinessCategory;
  logoUrl: string | null;
  /** M1: published cover and brand color of the store (null = FastPay defaults). */
  coverUrl?: string | null;
  brandColor?: string | null;
  subdomain: string | null;
  liveNow: boolean;
  branches: {
    code: string; name: string; open: boolean; delivery: boolean; takeaway: boolean; cashOnDelivery: boolean; liveNow: boolean;
    deliveryEta?: { min: number; max: number } | null; deliveryFeeFrom?: number | null; minimumOrder?: number | null; pickupMinutes?: number | null;
  }[];
}
export interface MarketplaceSearch {
  query: string;
  stores: { code: string; name: string; logoUrl: string | null; branchCode: string }[];
  category?: BusinessCategory | null;
  products: { tenantCode: string; tenantName: string; branchCode: string; branchName: string; productId: string; name: string; imageUrl: string | null; price: number; /** T6: other sizes cost more. */ priceFrom?: boolean; currency: string; categoryName?: string }[];
}
/** M1: lives on air and running auctions across FastPay, for the marketplace home. */
export interface MarketplaceLive {
  lives: { id: string; title: string; provider: string; thumbnailUrl: string | null; viewers: number; startedAt: string | null;
    store: { code: string; name: string; branchCode: string; logoUrl: string | null; brandColor: string | null } }[];
  auctions: { id: string; sessionId: string; productName: string; imageUrl: string | null; price: number; bidCount: number; endsAt: string;
    store: { code: string; name: string; branchCode: string } }[];
  /** T6: the next scheduled live of each store. */
  upcoming?: { id: string; title: string; scheduledFor: string;
    store: { code: string; name: string; branchCode: string; logoUrl: string | null; brandColor: string | null } }[];
}
export function getMarketplaceLive(signal?: AbortSignal) {
  return apiRequest<MarketplaceLive>('/api/v1/live/marketplace', { cache: 'no-store', signal });
}
/** M2: a rubro's stores and products, optionally narrowed by a term. */
export function browseMarketplace(params: { q?: string; rubro?: BusinessCategory | null }, signal?: AbortSignal) {
  const qs = new URLSearchParams();
  if (params.q) qs.set('q', params.q);
  if (params.rubro) qs.set('rubro', params.rubro);
  return apiRequest<MarketplaceSearch>('/api/v1/catalog/search?' + qs.toString(), { cache: 'no-store', signal });
}
export function getMarketplaceStores(signal?: AbortSignal) {
  return apiRequest<{ categories: BusinessCategory[]; stores: MarketplaceStore[] }>('/api/v1/catalog/stores', { cache: 'no-store', signal });
}
export function searchMarketplace(query: string, signal?: AbortSignal) {
  return apiRequest<MarketplaceSearch>('/api/v1/catalog/search?q=' + encodeURIComponent(query), { cache: 'no-store', signal });
}

// P3 «Tienda»: draft and publish of how the store looks.
export type StoreDesignField='logoImageId'|'coverImageId'|'brandColor'|'storeLayout'|'welcomeMessage'|'visibleHours'|'whatsapp'|'instagram'|'facebook'|'promoText'|'promoEndsAt'|'coverTitle'|'houseDishes'|'storyTitle'|'storyText'|'storyImageId'|'picksTitle'|'picks'|'entriesTitle'|'entries'|'pieceTitle'|'pieceText'|'pieceImageId'|'noticeText'|'noticeLink'|'noticeCategoryId'|'showcaseTitle'|'phrases'|'videosTitle';
export interface HouseDish{productId:string;fireImageId:string|null}
/** Colección: a category with its photo and a phrase. */
export interface CategoryEntry{categoryId:string;imageId:string|null;phrase:string|null}
/** What a draft change may carry: text, null to remove it or one of the lists. */
export type StoreDesignChange=Partial<Record<Exclude<StoreDesignField,'houseDishes'|'picks'|'entries'|'phrases'>,string|null>>&{houseDishes?:HouseDish[];picks?:string[];phrases?:string[];entries?:CategoryEntry[]};
export interface StoreDesignValues{logoImageId:string|null;coverImageId:string|null;brandColor:string|null;storeLayout:StoreLayoutValue;welcomeMessage:string|null;visibleHours:string|null;whatsapp:string|null;instagram:string|null;facebook:string|null;promoText:string|null;promoEndsAt:string|null;coverTitle:string|null;houseDishes:(HouseDish&{fireImageUrl:string|null})[];storyTitle:string|null;storyText:string|null;storyImageId:string|null;storyImageUrl:string|null;picksTitle:string|null;picks:string[];entriesTitle:string|null;entries:(CategoryEntry&{imageUrl:string|null})[];pieceTitle:string|null;pieceText:string|null;pieceImageId:string|null;pieceImageUrl:string|null;noticeText:string|null;noticeLink:string|null;noticeCategoryId:string|null;showcaseTitle:string|null;phrases:string[];videosTitle:string|null;logoUrl:string|null;coverUrl:string|null;contrast:number|null}
export interface StoreDesign{businessName:string;models:StoreLayoutValue[];/** Every product of the business, with the colours and sizes of its variants. */dishes:{id:string;name:string;imageUrl:string|null;colors:string[];sizes:string[]}[];/** `imageUrl`: the photo of its first product. */categories:{id:string;name:string;imageUrl:string|null}[];words:{size:'Talla'|'Tamaño';picksTitle:string;picksHelp:string;entriesTitle:string;catalogTitle:string;browse:string;samples:'ropa'|'equipos'|'comida'};/** Escaparate. */showcaseWords:{size:'Talla'|'Tamaño';title:string;picksTab:string;browse:string;videosTitle:string;samples:'ropa'|'equipos'|'comida'};storeHost:string|null;published:StoreDesignValues;draft:StoreDesignValues;changed:StoreDesignField[];publishedAt:string|null;minContrast:number;suggestedColor:string|null}
const DESIGN=CONFIG+'/store-design';
export function getStoreDesign(signal?:AbortSignal){return apiRequest<StoreDesign>(DESIGN,{cache:'no-store',signal});}
export function saveStoreDesignDraft(values:StoreDesignChange){return apiRequest<StoreDesign>(DESIGN+'/draft',{method:'PATCH',body:JSON.stringify(values)});}
export function discardStoreDesignDraft(){return apiRequest<StoreDesign>(DESIGN+'/draft',{method:'DELETE',body:'{}'});}
export function publishStoreDesign(){return apiRequest<StoreDesign>(DESIGN+'/publish',{method:'POST',body:'{}'});}

/** W5 Administración, delivery: the branch's delivery switch and zones (radius around the branch). */
export interface StaffDeliveryZone{id:string;name:string;radiusKm:number|null;fee:number;minimumOrder:number;etaMin:number;etaMax:number;active:boolean}
export interface StaffDeliveryZones{deliveryEnabled:boolean;platformDelivery?:boolean;originAddress:string|null;origin:{latitude:number;longitude:number}|null;zones:StaffDeliveryZone[]}
export type StaffDeliveryZoneInput=Omit<StaffDeliveryZone,'id'>;
const ZONES='/api/v1/staff/delivery-zones';
export function getStaffDeliveryZones(signal?:AbortSignal){return apiRequest<StaffDeliveryZones>(ZONES,{cache:'no-store',signal});}
export function setStaffDeliveryEnabled(enabled:boolean){return apiRequest<StaffDeliveryZones>(ZONES+'/enabled',{method:'PUT',body:JSON.stringify({enabled})});}
export function createStaffDeliveryZone(input:StaffDeliveryZoneInput){return apiRequest<StaffDeliveryZones>(ZONES,{method:'POST',body:JSON.stringify(input)});}
export function updateStaffDeliveryZone(id:string,input:Partial<StaffDeliveryZoneInput>){return apiRequest<StaffDeliveryZones>(`${ZONES}/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify(input)});}
export function deleteStaffDeliveryZone(id:string){return apiRequest<StaffDeliveryZones>(`${ZONES}/${encodeURIComponent(id)}`,{method:'DELETE',body:'{}'});}

/* LQ1/LQ2: Administración › Liquidaciones (settlement ledger and deposit account). */
export type BankAccountStatus = 'PENDING' | 'CONFIRMED' | 'REJECTED';
export interface BankAccount {
  bank: string;
  accountType: 'SAVINGS' | 'CHECKING';
  accountNumber: string;
  lastDigits: string;
  holderName: string;
  holderDocument: string;
  status: BankAccountStatus;
  rejectReason: string | null;
  updatedAt: string;
}
export interface SettlementDay { date: string; orders: number; sales: number; commission: number; net: number; fleetFees?: number; fleetDeliveries?: number; status: 'PENDING' | 'PAID'; paidAt: string | null }
export interface SettlementOrder { date: string; orderNumber: string; summary: string; live: boolean; refund?: boolean; sales: number; commission: number; net: number }
export interface Settlements {
  today: string;
  banks?: string[];
  currency: string;
  balance: number;
  owedSince: string | null;
  rates: { store: number; live: number };
  days: SettlementDay[];
  orders: SettlementOrder[];
  deposits: { paidAt: string; cutDate: string; amount: number }[];
  account: BankAccount | null;
  /** LQ4b: today's deposits to the business's drivers, paid from its balance. */
  driverPayments?: {
    date: string;
    total: number;
    drivers: { driverId: string; name: string; rule: { mode: string; value: number }; deliveries: number; earnings: number; cash: number; amount: number }[];
  };
  fleet?: FleetSettlementActivity;
}
/** E5: deliveries a fleet carried today. As a store: per fleet. As a fleet: per store. */
export interface FleetSettlementSide { id: string; name: string; deliveries: number; fee: number; cash: number; cashOrders: number[]; zones: { name: string; count: number; fee: number }[] }
export interface FleetSettlementActivity { date: string; isFleet: boolean; fleets: FleetSettlementSide[]; stores: FleetSettlementSide[]; fees: number; deliveries: number }
export function getSettlements(signal?: AbortSignal) {
  return apiRequest<Settlements>('/api/v1/ops/settlements', { cache: 'no-store', signal });
}
export function saveBankAccount(value: { bank: string; accountType: 'SAVINGS' | 'CHECKING'; accountNumber: string; holderName: string; holderDocument: string }) {
  return apiRequest<{ account: BankAccount }>('/api/v1/ops/settlements/account', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
}

/* A1 «Crear mi tienda» (design/signup/PLAN.md). */
export type SignupPlanCode = "TIENDA" | "TIENDA_ENVIOS" | "COMPLETO" | "FLOTA_CHICA" | "FLOTA_MEDIANA" | "FLOTA_GRANDE";
/** E6: STORE plans for stores, FLEET plans (with a driver cap) for delivery companies. */
export type SignupKind = "STORE" | "FLEET";
export interface SignupPlan { code: SignupPlanCode; name: string; description: string; products: string[]; monthlyPrice: number; kind?: SignupKind; maxDrivers?: number | null }
export interface SignupPlans { currency: string; trialDays: number; plans: SignupPlan[] }
export interface SubdomainCheck { subdomain: string; available: boolean; problem?: string; suggestion?: string }
export interface SignupInput {
  plan: SignupPlanCode; kind?: SignupKind; businessName: string; legalName?: string; taxId?: string; category?: BusinessCategory; city: string; subdomain?: string; baseAddress?: string;
  firstName: string; lastName: string; email: string; password: string; acceptTerms: boolean;
}
export interface SignupConfirmed { businessName: string; tenantCode: string; branchCode: string; userCode: string; email: string; kind?: SignupKind }

export function getSignupPlans(signal?: AbortSignal): Promise<SignupPlans> {
  return apiRequest("/api/v1/signup/plans", { signal });
}
export function checkSignupSubdomain(value: string, signal?: AbortSignal): Promise<SubdomainCheck> {
  return apiRequest(`/api/v1/signup/subdomain?value=${encodeURIComponent(value)}`, { signal });
}
export function startSignup(input: SignupInput): Promise<{ email: string; expiresInHours: number; devConfirmUrl?: string }> {
  return apiRequest("/api/v1/signup", { method: "POST", body: JSON.stringify(input) });
}
export function confirmSignup(token: string): Promise<SignupConfirmed> {
  return apiRequest("/api/v1/signup/confirm", { method: "POST", body: JSON.stringify({ token }) });
}

/** A2 «Primeros pasos» of a self-signup store (Administración). */
export type PaymentsStatus='NONE'|'PENDING'|'CORRECTION'|'VERIFIED';
export interface FleetFirstSteps{base:boolean;baseAddress:string|null;zones:number;minFee:number|null;drivers:number;maxDrivers:number|null;payments:PaymentsStatus}
export interface FirstSteps{selfSignup:boolean;kind?:'STORE'|'FLEET';fleet?:FleetFirstSteps;steps:{personalized:boolean;products:boolean;productCount:number;payments:PaymentsStatus;marketplace:boolean};done:number;total:number;trial:{planName:string;planPrice:string|null;paidUntil:string|null;daysLeft:number}|null}
export function getFirstSteps(signal?:AbortSignal){return apiRequest<FirstSteps|null>('/api/v1/ops/first-steps',{cache:'no-store',signal});}

/** A3 «Activa tus cobros»: who collects, the ID photos (private) and the deposit account. */
export type HolderKind='PERSON'|'COMPANY';
export type CorrectionField='DOCUMENT'|'FRONT_PHOTO'|'BACK_PHOTO'|'BANK_ACCOUNT'|'HOLDER';
export interface PayoutVerificationData{holderKind:HolderKind;holderName:string;documentNumber:string;documentIssuedIn:string|null;legalRepName:string|null;frontDocumentId:string;backDocumentId:string;submittedAt?:string}
export interface PayoutVerification{status:PaymentsStatus;ownerName:string|null;verification:PayoutVerificationData|null;correction:{field:CorrectionField;reason:string}|null;account:BankAccount|null;banks:string[];issuedIn:string[]}
export interface PayoutVerificationInput extends Omit<PayoutVerificationData,'submittedAt'>{account:{bank:string;accountType:'SAVINGS'|'CHECKING';accountNumber:string}}
const PV='/api/v1/ops/payout-verification';
export function getPayoutVerification(signal?:AbortSignal){return apiRequest<PayoutVerification>(PV,{cache:'no-store',signal});}
export function uploadPayoutDocument(image:Blob){return apiRequest<{id:string}>(PV+'/documents',{method:'POST',body:image,headers:{'Content-Type':image.type}});}
export function payoutDocumentUrl(id:string){return `${getApiUrl()}${PV}/documents/${encodeURIComponent(id)}`;}
export function submitPayoutVerification(input:PayoutVerificationInput){return apiRequest<PayoutVerification>(PV,{method:'PUT',body:JSON.stringify(input)});}

/** A4 «Mi plan»: plan, plan change and one month paid with a FastPay QR. */
export interface SellerPlanOption{code:string;name:string;description:string;monthlyPrice:number;kind?:'STORE'|'FLEET';maxDrivers?:number|null;/** COMMERCE, DELIVERY, LIVE; missing on an older API. */products?:string[]}
export interface PlanUpgradeQuote{amount:number;daysLeft:number;monthDays:number;difference:number;from:string;to:string}
export interface SellerPlan{plans:SellerPlanOption[];upgrades?:Record<string,PlanUpgradeQuote>;planCode:string;nextPlanCode:string|null;paidUntil:string;trial:boolean;state:'ACTIVE'|'DUE_SOON'|'GRACE'|'OVERDUE'|'SUSPENDED';nextPeriod:{from:string;to:string};canSimulatePayment?:boolean;/** E6: drivers counted against the plan (active plus invited). */drivers?:number;payments:{amount:number;paidAt:string;planName:string}[]}
export interface PlanPayment{id:string;status:'CREATED'|'PAID'|'EXPIRED'|'CANCELLED';planName:string;amount:number;periodFrom:string;periodTo:string;qrPayload:string|null;qrContentType:'TEXT'|'IMAGE_BASE64'|null;qrMimeType:string|null;expiresAt:string;paidAt:string|null;email:string|null;kind?:'MONTH'|'UPGRADE'}
const PLAN='/api/v1/ops/plan';
export function getSellerPlan(signal?:AbortSignal){return apiRequest<SellerPlan>(PLAN,{cache:'no-store',signal});}
export function changeSellerPlan(plan:string){return apiRequest<SellerPlan>(PLAN,{method:'PUT',body:JSON.stringify({plan})});}
/** `upgradeTo`: the pricier plan to activate now by paying the difference; without it, one month of the plan. */
export function createPlanPayment(phone?:string,upgradeTo?:string){return apiRequest<PlanPayment>(PLAN+'/payments',{method:'POST',body:JSON.stringify({...(phone?{phone}:{}),...(upgradeTo?{upgrade:true,plan:upgradeTo}:{})})});}
export function getPlanPayment(id:string,signal?:AbortSignal){return apiRequest<PlanPayment>(`${PLAN}/payments/${encodeURIComponent(id)}`,{cache:'no-store',signal});}
export function simulatePlanPaymentPaid(id:string){return apiRequest<PlanPayment>(`${PLAN}/payments/${encodeURIComponent(id)}/simulate-paid`,{method:'POST',body:'{}'});}

// CRM stage 1 (design/crm/PLAN.md): Administración → Contactos.
export type StoreContactFilter = "ALL" | "WITH_PERMISSION" | "INACTIVE_60";
export interface StoreContactSummary { phone: string; name: string; orders: number; lastOrderAt: string | null; tags: string[]; permission: boolean }
export interface StoreContactDetail {
  phone: string;
  name: string;
  email: string | null;
  note: string | null;
  tags: string[];
  addedByStore: boolean;
  orders: number;
  lastOrderAt: string | null;
  history: { orderNumber: string; total: number; orderType: string; status: string; createdAt: string }[];
  promotions: { since: string; source: "CHECKOUT" | "ACCOUNT" } | null;
  messages: { title: string; status: string; sentAt: string }[];
}

export function getStoreContacts(filter: StoreContactFilter, q: string, signal?: AbortSignal): Promise<{ counts: { all: number; withPermission: number; inactive60: number }; total: number; contacts: StoreContactSummary[] }> {
  const params = new URLSearchParams({ filter });
  if (q.trim()) params.set("q", q.trim());
  return apiRequest(`/api/v1/staff/contacts?${params}`, { signal });
}

export function getStoreContact(phone: string, signal?: AbortSignal): Promise<StoreContactDetail> {
  return apiRequest(`/api/v1/staff/contacts/${encodeURIComponent(phone)}`, { signal });
}

export function createStoreContact(input: { firstName: string; lastName: string; phone: string; email?: string; tags?: string[]; note?: string }): Promise<StoreContactDetail> {
  return apiRequest("/api/v1/staff/contacts", { method: "POST", body: JSON.stringify(input) });
}

export function updateStoreContact(phone: string, input: { tags?: string[]; note?: string }): Promise<StoreContactDetail> {
  return apiRequest(`/api/v1/staff/contacts/${encodeURIComponent(phone)}`, { method: "PATCH", body: JSON.stringify(input) });
}

// CRM stage 2 (design/crm/PLAN.md): Administración → Promociones.
export type PromoTemplate = "TEXT_PROMO" | "COME_BACK";
export type PromoAudience = "ALL" | "INACTIVE_60" | "TAG";
export interface PromoCampaignSummary { id: string; template: PromoTemplate; body: string | null; audience: PromoAudience; tag: string | null; status: "SCHEDULED" | "SENDING" | "SENT"; scheduledFor: string | null; at: string; recipients: number; delivered: number; read: number; failed: number }
export interface PromoOverview { store: string; link: string; state: "ACTIVE" | "TRIAL" | "NO_PLAN"; plan: string | null; quota: number; month: string; renewsOn: string; used: number; reserved: number; left: number; campaigns: PromoCampaignSummary[] }
export interface PromoDetail extends Omit<PromoCampaignSummary, "delivered" | "read" | "failed"> { preview: string; charged: number; messages: { phone: string; name: string; status: string; error: string | null; at: string; unsubscribedAt: string | null }[] }

export const getPromotions = (signal?: AbortSignal) => apiRequest<PromoOverview>("/api/v1/staff/promotions", { signal });
export const getPromoAudiences = (signal?: AbortSignal) => apiRequest<{ all: number; inactive60: number; tags: { tag: string; count: number }[] }>("/api/v1/staff/promotions/audiences", { signal });
export const getPromotion = (id: string, signal?: AbortSignal) => apiRequest<PromoDetail>(`/api/v1/staff/promotions/${encodeURIComponent(id)}`, { signal });
export const createPromotion = (input: { template: PromoTemplate; body?: string; audience: PromoAudience; tag?: string; scheduledFor?: string }) =>
  apiRequest<{ id: string; recipients: number; scheduled: boolean }>("/api/v1/staff/promotions", { method: "POST", body: JSON.stringify(input) });
