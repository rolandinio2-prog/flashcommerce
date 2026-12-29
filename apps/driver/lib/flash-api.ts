// Web: same origin (/api/v1 through nginx). Mobile app (Capacitor): the public API origin,
// set at build time with NEXT_PUBLIC_FLASH_MOBILE_API_ORIGIN (e.g. https://api.fastpay.com.bo).
export const flashApiBase = `${(process.env.NEXT_PUBLIC_FLASH_MOBILE_API_ORIGIN ?? "").trim().replace(/\/+$/, "")}/api/v1`;

export type DriverSession = {
  authenticated: true;
  tenant: {
    id: string;
    code: string;
    /** Business name; absent with an older API. */
    name?: string | null;
  };
  driver: {
    id: string;
    code: string;
    displayName: string;
    phone: string;
    status: string;
    passwordChangeRequired: boolean;
    /** Sent by the API since the driver redesign; older APIs leave them out. */
    vehiclePlate?: string | null;
    branches?: string[];
  };
  credential: {
    expiresAt: string | null;
  };
};

export type DriverLoginResult = {
  authenticated: true;
  accessToken: string;
  expiresAt: string;
  passwordChangeRequired: boolean;
  tenant: {
    id: string;
    code: string;
  };
  driver: {
    id: string;
    code: string;
    displayName: string;
    phone: string;
  };
};
/** Why the driver cannot go on as usual (the API's reasons). */
export type DriverProblemReason = "NO_ANSWER" | "ADDRESS" | "REFUSED" | "INCIDENT";

export type DriverActiveDelivery = {
  /** What this driver reported and the store has not resolved; absent with an older API, which has no «Problema». */
  problem?: {reason: string; reportedAt: string} | null;
  branchOrigin?: {name: string; latitude: number; longitude: number} | null;
  /** Courier requests: pickup contact/address and package (null for store orders). */
  pickup?: {phone: string | null; address: string | null; reference: string | null; packageDescription: string | null} | null;
  /** Street address of the store, for its own orders; absent with an older API. */
  pickupAddress?: string | null;
  delivery: {
    id: string;
    status: string;

    relationshipRole:
      | "PRIMARY"
      | "ADDITIONAL";

    memberCount: number;
    isShared: boolean;

    memberOrders: Array<{
      number: string;
      status: string;
      paymentStatus: string;
      relationshipRole:
        | "PRIMARY"
        | "ADDITIONAL";
    }>;
  };

  order: {
    number: string;
    status: string;
    paymentStatus: string;
  };

  payment:
    | {
        method: "CASH";
        provider: "DRIVER_COD";
        status: string;
        amount: number;
        currency: string;
        cashOnDelivery: true;
        cashCollectionRequired: boolean;
      }
    | null;

  assignment: {
    id: string;
    number: number;
    status: string;
    /** ISO times of this assignment's steps; absent with an older API, null when not reached. */
    assignedAt?: string | null;
    pickedUpAt?: string | null;
    arrivedAt?: string | null;
  };

  recipient: {
    name: string;
    phone: string;
  };

  destination: {
    address: string;
    reference: string | null;

    location: {
      latitude: number;
      longitude: number;
    };
  };

  eta: {
    minMinutes: number | null;
    maxMinutes: number | null;
  };
};
export type DriverActiveDeliveries = {
  total: number;
  deliveries: DriverActiveDelivery[];
};

export type DriverLocationSample = {
  latitude: number;
  longitude: number;
  accuracyMeters?: number | null;
  headingDegrees?: number | null;
  speedMps?: number | null;
  capturedAt?: string | null;
};

export type DriverLocationResult = {
  recorded: true;
  delivery: {
    id: string;
    status: string;
  };
  assignment: {
    id: string;
    number: number;
    status: string;
    driver: {
      id: string;
    };
  };
  location: {
    id: string;
    latitude: number;
    longitude: number;
    accuracyMeters: number | null;
    headingDegrees: number | null;
    speedMps: number | null;
    capturedAt: string;
    receivedAt: string;
  };
};

export type JourneyPoint = { latitude: number; longitude: number };
export type DriverJourney = {
  segments: JourneyPoint[][];
  distanceMeters: number | null;
  complete: boolean;
  gaps: number;
  rejected: number;
};
export type DriverNavigation = {
  remainingPath: JourneyPoint[];
  revision: number;
  status: 'READY' | 'OFF_ROUTE' | 'STALE_ROUTE' | 'STALE_LOCATION' | 'UNAVAILABLE';
  distanceMeters: number | null;
  durationSeconds: number | null;
};

export type DriverMapRoute = {
  baseRoute?: {identity:string|null;status:'READY'|'UNAVAILABLE'|'MISSING_ORIGIN'|'HIDDEN';path:JourneyPoint[];route:{distanceMeters:number;durationSeconds:number;encodedPolyline:string}|null};
  delivery: {
    id: string;
    status: string;
  };

  location: {
    latitude: number;
    longitude: number;
    capturedAt: string;
  } | null;

  destination: {
    latitude: number;
    longitude: number;
  };

  journey: DriverJourney;
  navigation: DriverNavigation;
  route: {
    distanceMeters: number;
    durationSeconds: number;
    encodedPolyline: string;
  } | null;
};

export class FlashApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "FlashApiError";
  }
}


export async function loginDriver(
  tenantCode: string,
  driverCode: string,
  password: string,
): Promise<DriverLoginResult> {
  const response = await fetch(`${flashApiBase}/driver/auth/login`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      tenantCode: tenantCode.trim().toUpperCase(),
      driverCode: driverCode.trim().toUpperCase(),
      password,
    }),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new FlashApiError(
      response.status,
      response.status === 401
        ? "El código o la contraseña no coinciden. Revísalos e intenta otra vez."
        : response.status === 429
          ? "Demasiados intentos. Espera unos minutos y vuelve a ingresar."
          : "No pudimos iniciar sesión. Inténtalo otra vez en un momento.",
    );
  }

  return (await response.json()) as DriverLoginResult;
}

export async function changeDriverPassword(
  accessToken: string,
  newPassword: string,
): Promise<{ changed: true; passwordChangeRequired: false }> {
  const token = accessToken.trim();

  if (!token) {
    throw new FlashApiError(401, "No hay una sesión válida del repartidor.");
  }

  const response = await fetch(`${flashApiBase}/driver/auth/change-password`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ newPassword }),
    cache: "no-store",
  });

  if (!response.ok) {
    let message = `No se pudo cambiar la contraseña. HTTP ${response.status}.`;

    try {
      const payload = (await response.json()) as { message?: unknown };
      if (typeof payload.message === "string" && payload.message.trim()) {
        message = payload.message.trim();
      }
    } catch {
      // Conservamos el mensaje seguro del cliente.
    }

    throw new FlashApiError(response.status, message);
  }

  return (await response.json()) as {
    changed: true;
    passwordChangeRequired: false;
  };
}

export async function logoutDriver(accessToken: string): Promise<void> {
  const token = accessToken.trim();

  if (!token) {
    return;
  }

  try {
    await fetch(`${flashApiBase}/driver/auth/logout`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
    });
  } catch {
    // El cierre local de sesión sigue siendo válido aunque falle la red.
  }
}

/** M2: this phone's push token for the signed-in driver (POST registers, DELETE removes). */
export async function setDriverPushDevice(
  accessToken: string,
  method: "POST" | "DELETE",
  pushToken: string,
  platform: "ANDROID" | "IOS",
): Promise<void> {
  const token = accessToken.trim();
  if (!token || !pushToken) return;
  try {
    await fetch(`${flashApiBase}/driver/push-devices`, {
      method,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ token: pushToken, platform }),
      cache: "no-store",
    });
  } catch {
    // Push is a convenience: the screen still refreshes its deliveries on its own.
  }
}

export type DriverNotice = {
  id: string;
  kind: string;
  title: string;
  body: string;
  deliveryId: string | null;
  orderNumber: number | null;
  deliveryStatus: string | null;
  createdAt: string;
};

/** M2+: the driver's notice history ("Avisos"). */
export async function getDriverNotices(accessToken: string): Promise<DriverNotice[]> {
  const token = accessToken.trim();
  if (!token) throw new FlashApiError(401, "No hay una sesión válida del repartidor.");
  const response = await fetch(`${flashApiBase}/driver/notices`, {
    method: "GET",
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) throw new FlashApiError(response.status, "No se pudieron cargar los avisos.");
  const body = (await response.json()) as { notices?: DriverNotice[] };
  return Array.isArray(body.notices) ? body.notices : [];
}

export async function getDriverMe(
  accessToken: string,
): Promise<DriverSession> {
  const token = accessToken.trim();

  if (!token) {
    throw new FlashApiError(
      401,
      "No hay una sesión válida del repartidor.",
    );
  }

  const response = await fetch(
    `${flashApiBase}/driver/me`,
    {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
    },
  );

  if (!response.ok) {
    if (response.status === 401) {
      throw new FlashApiError(
        401,
        "La sesión del repartidor no es válida o ya no está habilitada.",
      );
    }

    throw new FlashApiError(
      response.status,
      `No se pudo validar la sesion del repartidor. HTTP ${response.status}.`,
    );
  }

  return (await response.json()) as DriverSession;
}

export async function getDriverActiveDeliveries(
  accessToken: string,
): Promise<DriverActiveDeliveries> {
  const token = accessToken.trim();

  if (!token) {
    throw new FlashApiError(
      401,
      "No hay una sesión válida del repartidor.",
    );
  }

  const response = await fetch(
    `${flashApiBase}/driver/deliveries/active`,
    {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
    },
  );

  if (!response.ok) {
    if (response.status === 401) {
      throw new FlashApiError(
        401,
        "La sesión del repartidor no es válida o ya no está habilitada.",
      );
    }

    if (response.status === 409) {
      throw new FlashApiError(
        409,
        "Las entregas activas tienen un estado inconsistente.",
      );
    }

    throw new FlashApiError(
      response.status,
      `No se pudieron cargar las entregas activas. HTTP ${response.status}.`,
    );
  }

  return (await response.json()) as DriverActiveDeliveries;
}

export async function postDriverLocation(
  accessToken: string,
  deliveryId: string,
  sample: DriverLocationSample,
  options?: {
    signal?: AbortSignal;
  },
): Promise<DriverLocationResult> {
  const token = accessToken.trim();
  const normalizedDeliveryId =
    deliveryId.trim();

  if (!token) {
    throw new FlashApiError(
      401,
      "No hay una sesión válida del repartidor.",
    );
  }

  if (!normalizedDeliveryId) {
    throw new FlashApiError(
      400,
      "Falta la entrega seleccionada para registrar la ubicacion.",
    );
  }

  const response = await fetch(
    `${flashApiBase}/driver/deliveries/${encodeURIComponent(
      normalizedDeliveryId,
    )}/location`,
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
      body: JSON.stringify(sample),
      signal: options?.signal,
    },
  );

  if (!response.ok) {
    if (response.status === 400) {
      throw new FlashApiError(
        400,
        "La muestra de ubicacion no es valida.",
      );
    }

    if (response.status === 401) {
      throw new FlashApiError(
        401,
        "La sesión del repartidor no es válida o ya no está habilitada.",
      );
    }

    if (response.status === 403) {
      throw new FlashApiError(
        403,
        "El repartidor no esta autorizado para registrar esta ubicacion.",
      );
    }

    if (response.status === 404) {
      throw new FlashApiError(
        404,
        "La entrega no esta disponible para registrar ubicacion.",
      );
    }

    if (response.status === 409) {
      throw new FlashApiError(
        409,
        "La entrega ya no esta en un estado valido para registrar ubicacion.",
      );
    }

    if (response.status === 429) {
      throw new FlashApiError(
        429,
        "Se alcanzo temporalmente el limite de muestras de ubicacion.",
      );
    }

    throw new FlashApiError(
      response.status,
      `No se pudo registrar la ubicacion. HTTP ${response.status}.`,
    );
  }

  return (await response.json()) as DriverLocationResult;
}

export async function getDriverDeliveryMapRoute(
  accessToken: string,
  deliveryId: string,
): Promise<DriverMapRoute> {
  const context =
    requireDriverMutationContext(
      accessToken,
      deliveryId,
    );

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  const response =
    await fetch(
      `${flashApiBase}/driver/deliveries/${encodeURIComponent(
        context.deliveryId,
      )}/map-route`,
      {
        method: "GET",
        signal: controller.signal,

        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${context.token}`,
        },

        cache: "no-store",
      },
    ).finally(() => clearTimeout(timeout));

  if (!response.ok) {
    if (response.status === 409) {
      throw new FlashApiError(
        409,
        "La ubicacion del repartidor aun no esta disponible.",
      );
    }

    throw new FlashApiError(
      response.status,
      `No se pudo calcular la ruta de entrega. HTTP ${response.status}.`,
    );
  }

  return (await response.json()) as DriverMapRoute;
}

type DriverMutationResult =
  Record<string, unknown>;

const DRIVER_IDEMPOTENCY_KEY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireDriverMutationContext(
  accessToken: string,
  deliveryId: string,
) {
  const token =
    accessToken.trim();

  const normalizedDeliveryId =
    deliveryId.trim();

  if (!token) {
    throw new FlashApiError(
      401,
      "No hay una sesión válida del repartidor.",
    );
  }

  if (!normalizedDeliveryId) {
    throw new FlashApiError(
      400,
      "Falta la entrega seleccionada.",
    );
  }

  return {
    token,
    deliveryId:
      normalizedDeliveryId,
  };
}

async function readDriverMutationResponse(
  response: Response,
  fallbackMessage: string,
): Promise<DriverMutationResult> {
  if (!response.ok) {
    let message =
      fallbackMessage;

    try {
      const payload =
        (await response.json()) as {
          message?: unknown;
        };

      if (
        typeof payload.message === "string" &&
        payload.message.trim()
      ) {
        message =
          payload.message.trim();
      }
      else if (
        Array.isArray(
          payload.message,
        )
      ) {
        const messages =
          payload.message.filter(
            (value): value is string =>
              typeof value === "string",
          );

        if (messages.length > 0) {
          message =
            messages.join(" ");
        }
      }
    }
    catch {
      // Conservamos un mensaje seguro del cliente.
    }

    throw new FlashApiError(
      response.status,
      message,
    );
  }

  return (
    await response.json()
  ) as DriverMutationResult;
}

async function patchDriverDeliveryAction(
  accessToken: string,
  deliveryId: string,
  action:
    | "accept"
    | "pickup"
    | "en-route"
    | "arrive",
): Promise<DriverMutationResult> {
  const context =
    requireDriverMutationContext(
      accessToken,
      deliveryId,
    );

  const response =
    await fetch(
      `${flashApiBase}/driver/deliveries/${encodeURIComponent(
        context.deliveryId,
      )}/${action}`,
      {
        method: "PATCH",

        headers: {
          Accept:
            "application/json",

          Authorization:
            `Bearer ${context.token}`,
        },

        cache:
          "no-store",
      },
    );

  return readDriverMutationResponse(
    response,
    `No se pudo ejecutar la accion ${action}. HTTP ${response.status}.`,
  );
}

export async function acceptDriverDelivery(
  accessToken: string,
  deliveryId: string,
): Promise<DriverMutationResult> {
  return patchDriverDeliveryAction(
    accessToken,
    deliveryId,
    "accept",
  );
}

export async function pickupDriverDelivery(
  accessToken: string,
  deliveryId: string,
): Promise<DriverMutationResult> {
  return patchDriverDeliveryAction(
    accessToken,
    deliveryId,
    "pickup",
  );
}

export async function startDriverDelivery(
  accessToken: string,
  deliveryId: string,
): Promise<DriverMutationResult> {
  return patchDriverDeliveryAction(
    accessToken,
    deliveryId,
    "en-route",
  );
}

export async function arriveDriverDelivery(
  accessToken: string,
  deliveryId: string,
): Promise<DriverMutationResult> {
  return patchDriverDeliveryAction(
    accessToken,
    deliveryId,
    "arrive",
  );
}

export async function collectDriverCodCash(
  accessToken: string,
  deliveryId: string,
  cashReceivedAmount: number,
  idempotencyKey: string,
): Promise<DriverMutationResult> {
  const context =
    requireDriverMutationContext(
      accessToken,
      deliveryId,
    );

  if (
    !Number.isFinite(
      cashReceivedAmount,
    ) ||
    cashReceivedAmount < 0
  ) {
    throw new FlashApiError(
      400,
      "El monto recibido debe ser un numero valido.",
    );
  }

  const normalizedIdempotencyKey =
    idempotencyKey.trim();

  if (
    !DRIVER_IDEMPOTENCY_KEY_PATTERN.test(
      normalizedIdempotencyKey,
    )
  ) {
    throw new FlashApiError(
      400,
      "La clave de idempotencia del cobro no es valida.",
    );
  }

  const response =
    await fetch(
      `${flashApiBase}/driver/deliveries/${encodeURIComponent(
        context.deliveryId,
      )}/cash-collection`,
      {
        method: "POST",

        headers: {
          Accept:
            "application/json",

          "Content-Type":
            "application/json",

          Authorization:
            `Bearer ${context.token}`,

          "Idempotency-Key":
            normalizedIdempotencyKey,
        },

        body:
          JSON.stringify({
            cashReceivedAmount,
          }),

        cache:
          "no-store",
      },
    );

  return readDriverMutationResponse(
    response,
    `No se pudo registrar el cobro. HTTP ${response.status}.`,
  );
}

export async function deliverDriverDelivery(
  accessToken: string,
  deliveryId: string,
  pod: string,
): Promise<DriverMutationResult> {
  const context =
    requireDriverMutationContext(
      accessToken,
      deliveryId,
    );

  const normalizedPod =
    pod.trim();

  if (
    !/^[0-9]{4}$/.test(
      normalizedPod,
    )
  ) {
    throw new FlashApiError(
      400,
      "El codigo de entrega debe tener exactamente 4 digitos.",
    );
  }

  const response =
    await fetch(
      `${flashApiBase}/driver/deliveries/${encodeURIComponent(
        context.deliveryId,
      )}/deliver`,
      {
        method: "PATCH",

        headers: {
          Accept:
            "application/json",

          "Content-Type":
            "application/json",

          Authorization:
            `Bearer ${context.token}`,
        },

        body:
          JSON.stringify({
            pod:
              normalizedPod,
          }),

        cache:
          "no-store",
      },
    );

  return readDriverMutationResponse(
    response,
    `No se pudo completar la entrega. HTTP ${response.status}.`,
  );
}

/** LQ4a: «Cuenta para depósitos», where FastPay deposits what the driver earns. */
export type DriverPayoutAccount = {
  status: "PENDING" | "CONFIRMED" | "CORRECTION";
  bank: string;
  accountType: "SAVINGS" | "CHECKING";
  accountNumber: string;
  lastDigits: string;
  holderName: string;
  holderDocument: string;
  documentIssuedIn: string;
  frontDocumentId: string;
  backDocumentId: string;
  submittedAt: string;
  correction: { field: string; reason: string | null } | null;
};
export type DriverPayoutAccountView = { account: DriverPayoutAccount | null; banks: string[]; issuedIn: string[] };
export type DriverPayoutAccountInput = {
  bank: string;
  accountType: "SAVINGS" | "CHECKING";
  accountNumber: string;
  holderName: string;
  holderDocument: string;
  documentIssuedIn: string;
  frontDocumentId: string;
  backDocumentId: string;
};

async function payoutRequest<T>(token: string, path: string, init: RequestInit, fallback: string): Promise<T> {
  const response = await fetch(`${flashApiBase}/driver/payout-account${path}`, {
    ...init,
    headers: { Accept: "application/json", Authorization: `Bearer ${token.trim()}`, ...(init.headers ?? {}) },
    cache: "no-store",
  });
  if (!response.ok) {
    let message = fallback;
    try {
      const body = (await response.json()) as { message?: unknown };
      if (typeof body.message === "string" && response.status < 500) message = body.message;
    } catch {}
    throw new FlashApiError(response.status, message);
  }
  return (await response.json()) as T;
}

export const getDriverPayoutAccount = (token: string) =>
  payoutRequest<DriverPayoutAccountView>(token, "", { method: "GET" }, "No se pudo cargar tu cuenta para depósitos.");

export const uploadDriverPayoutPhoto = (token: string, photo: Blob) =>
  payoutRequest<{ id: string }>(token, "/documents", { method: "POST", headers: { "Content-Type": photo.type }, body: photo }, "No se pudo subir la foto. Intenta de nuevo.");

export const submitDriverPayoutAccount = (token: string, input: DriverPayoutAccountInput) =>
  payoutRequest<DriverPayoutAccountView>(token, "", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }, "No se pudo enviar tu cuenta. Intenta de nuevo.");

/** LQ4b «Mis ganancias». */
export type DriverEarnings = {
  today: { date: string; deliveries: number; earnings: number };
  rule: { mode: string; value: number };
  store: string;
  earned: number;
  cash: { orderNumber: number; amount: number; collectedAt: string }[];
  owedCash: number;
  nextDeposit: number;
  account: { bank: string; accountType: string; lastDigits: string; status: string } | null;
  deposits: { cutDate: string; paid: boolean; amount: number; cash: number; deliveries: number }[];
};

export const getDriverEarnings = (token: string) =>
  payoutRequest<DriverEarnings>(token, "/earnings", { method: "GET" }, "No se pudieron cargar tus ganancias.");

/* FastPay Envíos E1: sign-in with the phone and an SMS code, and the driver's fleets. */

export type DriverFleetKind = "STORE" | "COURIER";

export type DriverFleets = {
  person: { phone: string | null; displayName: string };
  activeDriverId: string | null;
  deliveryInProgress: { orderNumber: string; fleetName: string } | null;
  fleets: Array<{
    driverId: string;
    name: string;
    kind: DriverFleetKind;
    branchName: string | null;
    drivers: number;
    payMode: string;
    payValue: number;
  }>;
  invitations: Array<{
    id: string;
    fleetName: string;
    kind: DriverFleetKind;
    branchName: string | null;
    payMode: string;
    payValue: number;
  }>;
};

export type DriverCodeSent = {
  channel: string;
  resendInSeconds: number;
  expiresInSeconds: number;
  testCode?: string;
};

async function driverJson<T>(
  path: string,
  init: { method?: "GET" | "POST"; token?: string; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  let response: Response;
  try {
    response = await fetch(`${flashApiBase}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });
  } catch {
    throw new FlashApiError(0, "No hay conexión. Revisa tu internet e inténtalo otra vez.");
  }
  if (!response.ok) {
    let message = "No pudimos completar la acción. Inténtalo otra vez.";
    try {
      const payload = (await response.json()) as { message?: unknown };
      if (typeof payload.message === "string" && payload.message.trim()) message = payload.message.trim();
    } catch {
      // Keep the safe message.
    }
    throw new FlashApiError(response.status, message);
  }
  return (await response.json()) as T;
}

/** Whether the phone sign-in is on; with an older API or no network, the code and password one is used. */
export async function getDriverPhoneSignIn(): Promise<boolean> {
  try {
    const r = await driverJson<{ phoneSignIn?: boolean }>("/driver/auth/phone/status");
    return r.phoneSignIn === true;
  } catch {
    return false;
  }
}

export const sendDriverCode = (phone: string) =>
  driverJson<DriverCodeSent>("/driver/auth/phone/code", { method: "POST", body: { phone } });

export const verifyDriverCode = (phone: string, code: string) =>
  driverJson<{ accessToken: string; expiresAt: string }>("/driver/auth/phone/verify", {
    method: "POST",
    body: { phone, code },
  });

export const reportDriverProblem = (token: string, deliveryId: string, reason: DriverProblemReason) =>
  driverJson<{ problem: { id: string; reason: string; reportedAt: string } }>(
    `/driver/deliveries/${encodeURIComponent(deliveryId)}/problem`,
    { method: "POST", token, body: { reason } },
  );

export const getDriverFleets = (token: string) => driverJson<DriverFleets>("/driver/fleets", { token });

export const acceptDriverInvitation = (token: string, id: string) =>
  driverJson<DriverFleets>(`/driver/fleets/invitations/${encodeURIComponent(id)}/accept`, { method: "POST", token });

export const rejectDriverInvitation = (token: string, id: string) =>
  driverJson<DriverFleets>(`/driver/fleets/invitations/${encodeURIComponent(id)}/reject`, { method: "POST", token });

export const startDriverFleet = (token: string, driverId: string) =>
  driverJson<DriverLoginResult>(`/driver/fleets/${encodeURIComponent(driverId)}/start`, { method: "POST", token });

export const leaveDriverFleet = (token: string, driverId: string) =>
  driverJson<DriverFleets>(`/driver/fleets/${encodeURIComponent(driverId)}/leave`, { method: "POST", token });

export async function logoutDriverPerson(token: string): Promise<void> {
  try {
    await driverJson("/driver/fleets/logout", { method: "POST", token });
  } catch {
    // Signing out on the phone goes on even without network.
  }
}

// ---- FastPay Envíos E2: shifts (design/envios/PLAN.md «E2, turnos») -------------------------------------------

export type DriverShift = {
  status: "OFF" | "ACTIVE" | "PAUSED";
  startedAt: string | null;
  pausedAt: string | null;
  /** The last shift with this fleet was closed because no location arrived for 15 minutes. */
  closedForNoSignalAt: string | null;
};

export type DriverShiftPoint = { latitude: number; longitude: number; accuracyMeters?: number | null };

export function getDriverShift(token: string) {
  return driverJson<DriverShift>("/driver/shift", { token });
}

export function startDriverShift(token: string, location: DriverShiftPoint) {
  return driverJson<DriverShift>("/driver/shift/start", { method: "POST", token, body: { location } });
}

export function pauseDriverShift(token: string) {
  return driverJson<DriverShift>("/driver/shift/pause", { method: "POST", token, body: {} });
}

export function resumeDriverShift(token: string) {
  return driverJson<DriverShift>("/driver/shift/resume", { method: "POST", token, body: {} });
}

export function endDriverShift(token: string) {
  return driverJson<DriverShift>("/driver/shift/end", { method: "POST", token, body: {} });
}

/** In shift without a delivery: only the last position is kept. */
export function sendDriverShiftLocation(token: string, location: DriverShiftPoint) {
  return driverJson<{ recorded: boolean; shift: DriverShift }>("/driver/shift/location", {
    method: "POST",
    token,
    body: location,
  });
}
