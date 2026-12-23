"use client";

import {
  FormEvent,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  DriverActiveDelivery,
  DriverMapRoute,
  DriverSession,
  acceptDriverDelivery,
  changeDriverPassword,
  arriveDriverDelivery,
  collectDriverCodCash,
  deliverDriverDelivery,
  flashApiBase,
  getDriverActiveDeliveries,
  getDriverDeliveryMapRoute,
  getDriverMe,
  loginDriver,
  logoutDriver,
  pickupDriverDelivery,
  postDriverLocation,
  setDriverPushDevice,
  getDriverNotices,
  startDriverDelivery,
} from "@/lib/flash-api";
import { pickupName, placeName } from "@/lib/delivery-labels";
import { isNativeApp, startPush, stopPush, type PushNotice } from "@/lib/native-bridge";

/** A short two-tone chime and a vibration for a notice that arrives while the app is open. */
function playNoticeAlert() {
  try {
    navigator.vibrate?.([300, 150, 300, 150, 500]);
  } catch {
    // vibration not available
  }
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [880, 1320].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.25, ctx.currentTime + i * 0.25);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.25 + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.25);
      osc.stop(ctx.currentTime + i * 0.25 + 0.24);
    });
    setTimeout(() => void ctx.close().catch(() => undefined), 1000);
  } catch {
    // audio not available
  }
}

import DriverWorkspace from './driver-workspace';
import {FlashApiError} from '../../lib/flash-api';
import type { DriverFleetLink } from "./driver-fleets-card";
import DriverTrackingMap from "./driver-tracking-map";
import { formatMoney } from "@/lib/money";
import { resolveDriverLocation, readTrackingIntent } from "@/lib/driver-tracking-state";
import { useDriverShift } from "@/lib/use-driver-shift";
const TRACKING_INTENT_KEY = "flashdelivery.driver.trackingIntent.v1";

const SESSION_STORAGE_KEY =
  "flashdelivery.driver.accessToken";

// On the web the session lives for the tab (sessionStorage). In the phone app it must survive Android
// closing the app, or tapping a delivery notice would land on the sign-in screen: the app keeps it in
// its private storage (localStorage) until sign-out or the token expires.
function sessionStore(): Storage {
  return isNativeApp() ? window.localStorage : window.sessionStorage;
}

function readSessionStorage(
  key: string,
): string | null {
  try {
    return sessionStore().getItem(key);
  } catch {
    return null;
  }
}

function writeSessionStorage(
  key: string,
  value: string,
): boolean {
  try {
    sessionStore().setItem(
      key,
      value,
    );

    return true;
  } catch {
    return false;
  }
}

function removeSessionStorage(
  key: string,
): void {
  try {
    sessionStore().removeItem(key);
  } catch {
    // El cierre o invalidacion de sesion no debe fallar
    // solamente porque el navegador bloquee storage.
  }
}

const COD_COLLECTION_IDEMPOTENCY_KEY_PREFIX =
  "flashdelivery.driver.codCollectionIdempotency";
const TRACKING_SEND_INTERVAL_MS =
  10_000;

const TRACKING_ELIGIBLE_DELIVERY_STATUSES =
  new Set<string>([
    "ACCEPTED",
    "PICKED_UP",
    "EN_ROUTE",
  ]);

function isTrackingEligibleDelivery(
  item: DriverActiveDelivery,
): boolean {
  return (
    item.assignment.status === "ACCEPTED" &&
    TRACKING_ELIGIBLE_DELIVERY_STATUSES.has(
      item.delivery.status,
    )
  );
}

function getDriverLabel(
  session: DriverSession | null,
): string {
  return session?.driver.displayName?.trim() || "Repartidor";
}

export function DriverSessionClient({
  tenantCode,
  fleet,
}: {
  tenantCode: string;
  fleet?: DriverFleetLink;
}) {
  // Nothing to restore counts as restored; only read in effects, so the server render is not affected.
  const [restored, setRestored] = useState(
    () => typeof window !== "undefined" && !readSessionStorage(SESSION_STORAGE_KEY),
  );
  const signingOutRef = useRef(false);
  const routeRequestInFlightRef = useRef(false);
  const [resumeDeliveryId, setResumeDeliveryId] = useState<string | null>(null);

  const [token, setToken] =
    useState("");

  const [driverCode, setDriverCode] =
    useState("");

  const [password, setPassword] =
    useState("");

  const [newPassword, setNewPassword] =
    useState("");

  const [confirmPassword, setConfirmPassword] =
    useState("");

  const [session, setSession] =
    useState<DriverSession | null>(null);

  const [loading, setLoading] =
    useState(false);

  const [message, setMessage] =
    useState("");

  const [activeDeliveries, setActiveDeliveries] =
    useState<DriverActiveDelivery[]>([]);

  const [deliveriesLoading, setDeliveriesLoading] =
    useState(false);

  const [deliveriesMessage, setDeliveriesMessage] =
    useState("");

  const mutationRef = useRef(false);
  const [actionNeedsRefresh, setActionNeedsRefresh] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [newPasswordVisible, setNewPasswordVisible] = useState(false);
  const [deliveryActionBusyId, setDeliveryActionBusyId] =
    useState<string | null>(null);
  const [selectedDeliveryId, setSelectedDeliveryId] =
    useState<string | null>(null);

  const [trackingActive, setTrackingActive] =
    useState(false);

  const [trackingMessage, setTrackingMessage] =
    useState("");

  const [latestDriverLocation, setLatestDriverLocation] =
    useState<{
      deliveryId: string;
      latitude: number;
      longitude: number;
      capturedAt: string;
    } | null>(null);

  const [driverMapRoute, setDriverMapRoute] =
    useState<DriverMapRoute | null>(null);

  const [driverMapMessage, setDriverMapMessage] =
    useState("");

  const geolocationWatchIdRef =
    useRef<number | null>(null);

  const trackingDeliveryIdRef =
    useRef<string | null>(null);

  const locationPostInFlightRef =
    useRef(false);

  const locationPostAbortControllerRef =
    useRef<AbortController | null>(null);

  const trackingSessionRef =
    useRef(0);

  const lastLocationSentAtRef =
    useRef(0);

  useEffect(() => {
    const storedToken = readSessionStorage(SESSION_STORAGE_KEY);

    if (!storedToken) {
      removeSessionStorage(TRACKING_INTENT_KEY);
      return;
    }

    const sessionToken = storedToken;
    let cancelled = false;

    // Opening the app from a notice can happen right as the phone wakes up, before the network is
    // back: retry a few times, and drop the saved session only when the API rejects it.
    async function getDriverMeWithRetry() {
      for (let attempt = 0; ; attempt++) {
        try {
          return await getDriverMe(sessionToken);
        } catch (error) {
          const rejected = error instanceof FlashApiError && (error.status === 401 || error.status === 403);
          if (rejected || attempt >= 5 || cancelled) throw error;
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        }
      }
    }

    async function restoreSession() {
      setLoading(true);

      try {
        const driverSession = await getDriverMeWithRetry();

        if (cancelled) {
          return;
        }

        setToken(sessionToken);
        setSession(driverSession);

        if (!driverSession.driver.passwordChangeRequired) {
          const restoredDeliveries = await loadActiveDeliveries(sessionToken);
          if (cancelled) return;
          const intent = readTrackingIntent(
            readSessionStorage(TRACKING_INTENT_KEY), driverSession,
            restoredDeliveries ?? [],
          );
          if (intent) {
            setSelectedDeliveryId(intent);
            setResumeDeliveryId(intent);
          } else {
            removeSessionStorage(TRACKING_INTENT_KEY);
          }
        }
      } catch (error) {
        if (error instanceof FlashApiError && (error.status === 401 || error.status === 403)) {
          removeSessionStorage(SESSION_STORAGE_KEY);
          removeSessionStorage(TRACKING_INTENT_KEY);
        } else if (!cancelled) {
          setMessage("No hay conexión con el servidor. Tu sesión sigue guardada: abre la app de nuevo en unos segundos.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          setRestored(true);
        }
      }
    }

    void restoreSession();

    return () => {
      cancelled = true;
    };
  }, []);

  // M2: a "Nuevo envío asignado" push (received or tapped) reloads the deliveries; tapping one also
  // opens that delivery in the workspace.
  // With the app open, Android shows no system banner: the app shows its own (sound + vibration).
  const [openRequest, setOpenRequest] = useState<{ id: string; seq: number } | null>(null);
  const [incoming, setIncoming] = useState<PushNotice | null>(null);
  const pushReloadRef = useRef<(notice: PushNotice, tapped: boolean) => void>(() => undefined);
  useEffect(() => {
    pushReloadRef.current = (notice, tapped) => {
      if (token) void loadActiveDeliveries(token);
      if (tapped) {
        setIncoming(null);
        const id = notice.deliveryId;
        if (id) setOpenRequest((r) => ({ id, seq: (r?.seq ?? 0) + 1 }));
      } else {
        setIncoming(notice);
        playNoticeAlert();
      }
    };
  });
  const pushReady = Boolean(token && session && !session.driver.passwordChangeRequired);
  useEffect(() => {
    if (!pushReady) return;
    const sessionToken = token;
    void startPush(
      (pushToken, platform) => void setDriverPushDevice(sessionToken, "POST", pushToken, platform),
      (notice, tapped) => pushReloadRef.current(notice, tapped),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- registers once per signed-in session
  }, [pushReady]);

  useEffect(() => {
    if (!resumeDeliveryId || selectedDeliveryId !== resumeDeliveryId || !session || !token) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- consumes a one-shot resume request together with starting the geolocation watch (external system)
    setResumeDeliveryId(null);
    if (geolocationWatchIdRef.current === null) startTracking();
  }, [resumeDeliveryId, selectedDeliveryId, session, token]);

  // Planned route is available before GPS; a failed read may be checked again safely.
  useEffect(() => {
    if (!token || !selectedDeliveryId) return;
    let cancelled=false,timer:ReturnType<typeof setTimeout>|undefined;
    async function refreshRoute(){
      let retry=false;
      try{
        const snapshot=await getDriverDeliveryMapRoute(token,selectedDeliveryId!);
        if(cancelled)return;
        setDriverMapMessage('');
        setDriverMapRoute(current=>{
          if(current?.delivery.id===snapshot.delivery.id&&current.location&&(!snapshot.location||Date.parse(current.location.capturedAt)>Date.parse(snapshot.location.capturedAt)))return {...current,baseRoute:snapshot.baseRoute};
          return snapshot;
        });
        retry=snapshot.baseRoute?.status==='UNAVAILABLE';
      }catch{if(!cancelled){setDriverMapMessage('No se pudo cargar la ruta. Se volverá a consultar.');retry=true;}}
      if(!cancelled&&retry)timer=setTimeout(()=>void refreshRoute(),15000);
    }
    void refreshRoute();
    return()=>{cancelled=true;if(timer)clearTimeout(timer);};
  },[token,selectedDeliveryId]);

  function clearTrackingWatch() {
    trackingSessionRef.current += 1;

    locationPostAbortControllerRef.current?.abort();
    locationPostAbortControllerRef.current = null;
    locationPostInFlightRef.current = false;

    const watchId =
      geolocationWatchIdRef.current;

    if (
      watchId !== null &&
      typeof navigator !== "undefined" &&
      "geolocation" in navigator
    ) {
      navigator.geolocation.clearWatch(
        watchId,
      );
    }

    geolocationWatchIdRef.current = null;
    trackingDeliveryIdRef.current = null;
    lastLocationSentAtRef.current = 0;
  }

  function stopTracking(
    nextMessage =
      "Seguimiento GPS detenido.",
  ) {
    removeSessionStorage(TRACKING_INTENT_KEY);
    setResumeDeliveryId(null);
    clearTrackingWatch();
    setTrackingActive(false);
    setTrackingMessage(nextMessage);
  }

  useEffect(() => {
    return () => {
      const watchId =
        geolocationWatchIdRef.current;

      if (
        watchId !== null &&
        typeof navigator !== "undefined" &&
        "geolocation" in navigator
      ) {
        navigator.geolocation.clearWatch(
          watchId,
        );
      }

      geolocationWatchIdRef.current = null;
      trackingDeliveryIdRef.current = null;
      lastLocationSentAtRef.current = 0;
      trackingSessionRef.current += 1;
      locationPostAbortControllerRef.current?.abort();
      locationPostAbortControllerRef.current = null;
      locationPostInFlightRef.current = false;
    };
  }, []);

  useEffect(() => {
    const trackedDeliveryId =
      trackingDeliveryIdRef.current;

    if (!trackedDeliveryId) {
      return;
    }

    const selectedStillEligible =
      selectedDeliveryId ===
        trackedDeliveryId &&
      activeDeliveries.some(
        (item) =>
          item.delivery.id ===
            trackedDeliveryId &&
          isTrackingEligibleDelivery(
            item,
          ),
      );

    if (selectedStillEligible) {
      return;
    }

    stopTracking(
      "Seguimiento GPS detenido porque la entrega seleccionada cambio o dejo de ser elegible.",
    );
  }, [
    activeDeliveries,
    selectedDeliveryId,
  ]);

  function selectDeliveryForTracking(
    deliveryId: string,
  ) {
    if (
      trackingDeliveryIdRef.current &&
      trackingDeliveryIdRef.current !==
        deliveryId
    ) {
      stopTracking(
        "Seguimiento GPS detenido porque cambiaste de entrega.",
      );
    }

    setSelectedDeliveryId(
      deliveryId,
    );

    setLatestDriverLocation(null);
    setDriverMapRoute(null);
    setDriverMapMessage("");
  }

  function startTracking() {
    const candidate =
      token.trim();

    const deliveryId =
      selectedDeliveryId;

    if (!candidate) {
      setTrackingMessage(
        "No hay una sesion valida para iniciar el GPS.",
      );
      return;
    }

    if (!deliveryId) {
      setTrackingMessage(
        "Selecciona una entrega antes de iniciar el GPS.",
      );
      return;
    }

    const selectedDelivery =
      activeDeliveries.find(
        (item) =>
          item.delivery.id ===
          deliveryId,
      );

    if (
      !selectedDelivery ||
      !isTrackingEligibleDelivery(
        selectedDelivery,
      )
    ) {
      stopTracking(
        "La entrega seleccionada ya no permite seguimiento GPS.",
      );
      return;
    }

    if (
      typeof navigator === "undefined" ||
      !("geolocation" in navigator)
    ) {
      setTrackingMessage(
        "Este dispositivo no ofrece geolocalizacion compatible.",
      );
      return;
    }

    clearTrackingWatch();

    trackingDeliveryIdRef.current =
      deliveryId;

    const trackingSession =
      trackingSessionRef.current;

    if (session) {
      writeSessionStorage(TRACKING_INTENT_KEY, JSON.stringify({
        tenantCode: session.tenant.code,
        driverCode: session.driver.code,
        deliveryId,
      }));
    }
    setTrackingActive(true);
    setTrackingMessage(
      "Seguimiento GPS iniciado. Esperando ubicacion del dispositivo.",
    );

    const watchId =
      navigator.geolocation.watchPosition(
        (position) => {
          if (
            trackingDeliveryIdRef.current !==
              deliveryId ||
            trackingSessionRef.current !==
              trackingSession
          ) {
            return;
          }

          const now =
            Date.now();

          if (
            locationPostInFlightRef.current
          ) {
            return;
          }

          if (
            lastLocationSentAtRef.current >
              0 &&
            now -
                lastLocationSentAtRef.current <
              TRACKING_SEND_INTERVAL_MS
          ) {
            return;
          }

          const capturedAt =
            new Date(
              position.timestamp,
            );

          if (
            !Number.isFinite(
              capturedAt.getTime(),
            )
          ) {
            setTrackingMessage(
              "El dispositivo entrego una fecha de ubicacion invalida.",
            );
            return;
          }

          const headingDegrees =
            typeof position.coords
              .heading === "number" &&
            Number.isFinite(
              position.coords.heading,
            )
              ? position.coords.heading
              : null;

          const speedMps =
            typeof position.coords
              .speed === "number" &&
            Number.isFinite(
              position.coords.speed,
            )
              ? position.coords.speed
              : null;

          const accuracyMeters =
            Number.isFinite(
              position.coords.accuracy,
            )
              ? position.coords.accuracy
              : null;

          locationPostInFlightRef.current =
            true;

          const locationPostAbortController =
            new AbortController();

          locationPostAbortControllerRef.current =
            locationPostAbortController;

          lastLocationSentAtRef.current =
            now;

          void postDriverLocation(
            candidate,
            deliveryId,
            {
              latitude:
                position.coords.latitude,

              longitude:
                position.coords.longitude,

              accuracyMeters,
              headingDegrees,
              speedMps,

              capturedAt:
                capturedAt.toISOString(),
            },
            {
              signal:
                locationPostAbortController.signal,
            },
          )
            .then((locationResult) => {
              if (
                trackingDeliveryIdRef.current ===
                  deliveryId &&
                trackingSessionRef.current ===
                  trackingSession
              ) {
                setLatestDriverLocation({
                  deliveryId,

                  latitude:
                    locationResult.location.latitude,

                  longitude:
                    locationResult.location.longitude,

                  capturedAt:
                    locationResult.location.capturedAt,
                });

                setTrackingMessage(
                  "Seguimiento GPS activo. Ubicacion enviada correctamente.",
                );

                // History/remaining route refresh is independent of GPS posting.
                // The server owns deviation hysteresis, provider cooldown and single-flight.
                if (!routeRequestInFlightRef.current) {
                  routeRequestInFlightRef.current = true;
                  void getDriverDeliveryMapRoute(candidate, deliveryId)
                    .then(nextRoute => {
                      if (trackingDeliveryIdRef.current === deliveryId && trackingSessionRef.current === trackingSession) {
                        setDriverMapRoute(nextRoute);
                        setDriverMapMessage("");
                      }
                    })
                    .catch(() => {
                      if (trackingDeliveryIdRef.current === deliveryId && trackingSessionRef.current === trackingSession) {
                        setDriverMapMessage("No se pudo actualizar el recorrido. Se conserva el ultimo disponible.");
                      }
                    })
                    .finally(() => { routeRequestInFlightRef.current = false; });
                }
              }
            })
            .catch((error) => {
              if (
                error instanceof DOMException &&
                error.name === "AbortError"
              ) {
                return;
              }

              if (
                trackingDeliveryIdRef.current ===
                  deliveryId &&
                trackingSessionRef.current ===
                  trackingSession
              ) {
                setTrackingMessage(
                  error instanceof Error
                    ? error.message
                    : "No se pudo enviar la ubicacion.",
                );
              }
            })
            .finally(() => {
              if (
                locationPostAbortControllerRef.current ===
                locationPostAbortController
              ) {
                locationPostAbortControllerRef.current =
                  null;

                locationPostInFlightRef.current =
                  false;
              }
            });
        },
        (error) => {
          if (
            trackingDeliveryIdRef.current !==
            deliveryId
          ) {
            return;
          }

          let nextMessage =
            "No se pudo obtener la ubicacion del dispositivo.";

          if (error.code === 1) {
            nextMessage =
              "Permiso de ubicacion denegado.";

            stopTracking(nextMessage);
          } else if (error.code === 2) {
            nextMessage =
              "La ubicacion del dispositivo no esta disponible.";
          } else if (error.code === 3) {
            nextMessage =
              "La ubicacion tardo demasiado en responder.";
          }

          setTrackingMessage(
            nextMessage,
          );
        },
        {
          enableHighAccuracy: true,
          maximumAge: 5_000,
          timeout: 15_000,
        },
      );

    geolocationWatchIdRef.current =
      watchId;
  }

  async function loadActiveDeliveries(
    accessToken: string,
  ) {
    const candidate =
      accessToken.trim();

    if (!candidate) {
      stopTracking("");
      setActiveDeliveries([]);
      setSelectedDeliveryId(null);
      setDeliveriesMessage("");
      return;
    }

    setDeliveriesLoading(true);
    setDeliveriesMessage("");

    try {
      const result =
        await getDriverActiveDeliveries(
          candidate,
        );

      setActionNeedsRefresh(false);
      const nextDeliveries =
        result.deliveries;

      setActiveDeliveries(
        nextDeliveries,
      );

      const eligibleDeliveries =
        nextDeliveries.filter(
          isTrackingEligibleDelivery,
        );

      const trackedDeliveryId =
        trackingDeliveryIdRef.current;

      if (
        trackedDeliveryId &&
        !eligibleDeliveries.some(
          (item) =>
            item.delivery.id ===
            trackedDeliveryId,
        )
      ) {
        stopTracking(
          "Seguimiento GPS detenido porque la entrega dejo de ser elegible.",
        );
      }

      setSelectedDeliveryId(
        (currentSelectedDeliveryId) => {
          if (
            currentSelectedDeliveryId &&
            eligibleDeliveries.some(
              (item) =>
                item.delivery.id ===
                currentSelectedDeliveryId,
            )
          ) {
            return currentSelectedDeliveryId;
          }

          if (eligibleDeliveries.length === 1) {
            return (
              eligibleDeliveries[0]?.delivery.id ??
              null
            );
          }

          return null;
        },
      );

      // The list (or its empty state) already says how many deliveries there are.
      setDeliveriesMessage("");
      return nextDeliveries;
    } catch (error) {
      stopTracking("");
      setActiveDeliveries([]);
      setSelectedDeliveryId(null);

      setDeliveriesMessage(
        error instanceof Error
          ? error.message
          : "No se pudieron cargar las entregas activas.",
      );
    } finally {
      setDeliveriesLoading(false);
    }
  }
  async function validateAccess(
    event?: FormEvent<HTMLFormElement>,
  ) {
    event?.preventDefault();

    const normalizedTenantCode = tenantCode.trim().toUpperCase();
    const normalizedDriverCode = driverCode.trim().toUpperCase();

    if (!normalizedTenantCode || !normalizedDriverCode || !password) {
      setMessage("Ingresa tu código de repartidor y contraseña.");
      return;
    }

    setLoading(true);
    setMessage("");

    try {
      const login = await loginDriver(
        normalizedTenantCode,
        normalizedDriverCode,
        password,
      );

      const candidate = login.accessToken;
      const driverSession = await getDriverMe(candidate);

      setToken(candidate);
      setSession(driverSession);
      setPassword("");

      const sessionStored = writeSessionStorage(
        SESSION_STORAGE_KEY,
        candidate,
      );

      if (!driverSession.driver.passwordChangeRequired) {
        await loadActiveDeliveries(candidate);
      }

      setMessage(
        driverSession.driver.passwordChangeRequired
          ? "" // «Crea tu contraseña» already says why.
          : sessionStored
            ? "" // The deliveries screen itself shows the sign-in worked.
            : "Acceso validado. El navegador no permitió conservar la sesión.",
      );
    } catch (error) {
      stopTracking("");
      removeSessionStorage(SESSION_STORAGE_KEY);
      setToken("");
      setSession(null);
      setActiveDeliveries([]);
      setSelectedDeliveryId(null);
      setDeliveriesMessage("");
      setMessage(
        error instanceof Error
          ? error.message
          : "No se pudo validar el acceso.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function savePersonalPassword(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    const candidate = token.trim();

    if (!candidate) {
      setMessage("No hay una sesión válida para cambiar la contraseña.");
      return;
    }

    if (newPassword.length < 10 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setMessage("La contraseña debe tener al menos 10 caracteres, una letra y un número.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setMessage("Las contraseñas no coinciden.");
      return;
    }

    setLoading(true);
    setMessage("");

    try {
      await changeDriverPassword(candidate, newPassword);
      const driverSession = await getDriverMe(candidate);

      setSession(driverSession);
      setNewPassword("");
      setConfirmPassword("");
      await loadActiveDeliveries(candidate);
      setMessage("Contraseña personal creada correctamente.");
      // CUSTOMER-QR-R3D.8.1: reconcile password-change state immediately.
      setSession((currentSession) =>
        currentSession
          ? {
              ...currentSession,
              passwordChangeRequired: false,
            }
          : currentSession,
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "No se pudo guardar la contraseña personal.",
      );
    } finally {
      setLoading(false);
    }
  }

  function getCodCollectionIdempotencyStorageKey(
    deliveryId: string,
  ) {
    return `${COD_COLLECTION_IDEMPOTENCY_KEY_PREFIX}:${deliveryId}`;
  }

  function getOrCreateCodCollectionIdempotencyKey(
    deliveryId: string,
  ) {
    const storageKey =
      getCodCollectionIdempotencyStorageKey(
        deliveryId,
      );

    const existingKey =
      window.sessionStorage.getItem(
        storageKey,
      );

    if (existingKey) {
      return existingKey;
    }

    const createdKey =
      window.crypto.randomUUID();

    window.sessionStorage.setItem(
      storageKey,
      createdKey,
    );

    return createdKey;
  }

  async function runDeliveryLifecycleAction(
    item: DriverActiveDelivery,
    action:
      | "accept"
      | "pickup"
      | "en-route"
      | "arrive",
  ) {
    const candidate =
      token.trim();

    if (
      !candidate ||
      deliveryActionBusyId !== null || mutationRef.current || actionNeedsRefresh
    ) {
      return;
    }

    mutationRef.current = true;
    setDeliveryActionBusyId(
      item.delivery.id,
    );

    setDeliveriesMessage("");

    try {
      if (action === "accept") {
        await acceptDriverDelivery(
          candidate,
          item.delivery.id,
        );
      }
      else if (action === "pickup") {
        await pickupDriverDelivery(
          candidate,
          item.delivery.id,
        );
      }
      else if (action === "en-route") {
        await startDriverDelivery(
          candidate,
          item.delivery.id,
        );
      }
      else {
        await arriveDriverDelivery(
          candidate,
          item.delivery.id,
        );
      }

      await loadActiveDeliveries(
        candidate,
      );

      setDeliveriesMessage(
        "Estado de la entrega actualizado correctamente.",
      );
    }
    catch (error) {
      if (!(error instanceof FlashApiError) || error.status >= 500 || error.status === 409 || error.status === 401 || error.status === 403) setActionNeedsRefresh(true);
      setDeliveriesMessage(
        error instanceof Error
          ? error.message
          : "No se pudo actualizar la entrega.",
      );
    }
    finally {
      mutationRef.current = false;
      setDeliveryActionBusyId(null);
    }
  }

  async function collectDeliveryCash(
    item: DriverActiveDelivery, enteredAmount: string,
  ) {
    const candidate =
      token.trim();

    const payment =
      item.payment;

    if (
      !candidate ||
      deliveryActionBusyId !== null || mutationRef.current || actionNeedsRefresh
    ) {
      return;
    }

    if (
      !payment ||
      !payment.cashCollectionRequired
    ) {
      setDeliveriesMessage(
        "Esta entrega no tiene un cobro contra entrega pendiente.",
      );

      return;
    }

    const cashReceivedAmount =
      Number(
        enteredAmount
          .trim()
          .replace(",", "."),
      );

    if (
      !Number.isFinite(
        cashReceivedAmount,
      ) ||
      cashReceivedAmount <
        payment.amount
    ) {
      setDeliveriesMessage(
        `El monto recibido debe ser igual o mayor a ${formatMoney(payment.amount, payment.currency)}.`,
      );

      return;
    }

    const storageKey =
      getCodCollectionIdempotencyStorageKey(
        item.delivery.id,
      );

    let idempotencyKey: string;
    try { idempotencyKey = getOrCreateCodCollectionIdempotencyKey(item.delivery.id); }
    catch { setDeliveriesMessage("No se pudo preparar el cobro de forma segura. Habilita el almacenamiento del navegador."); return; }

    mutationRef.current = true;
    setDeliveryActionBusyId(
      item.delivery.id,
    );

    setDeliveriesMessage("");

    try {
      await collectDriverCodCash(
        candidate,
        item.delivery.id,
        cashReceivedAmount,
        idempotencyKey,
      );

      window.sessionStorage.removeItem(
        storageKey,
      );

      await loadActiveDeliveries(
        candidate,
      );

      setDeliveriesMessage(
        "Cobro contra entrega registrado correctamente.",
      );
      return true;
    }
    catch (error) {
      if (!(error instanceof FlashApiError) || error.status >= 500 || error.status === 409 || error.status === 401 || error.status === 403) setActionNeedsRefresh(true);
      setDeliveriesMessage(
        error instanceof Error
          ? error.message
          : "No se pudo registrar el cobro.",
      );
    }
    finally {
      mutationRef.current = false;
      setDeliveryActionBusyId(null);
    }
  }

  async function completeDeliveryWithPod(
    item: DriverActiveDelivery, enteredPod: string,
  ) {
    const candidate =
      token.trim();

    if (
      !candidate ||
      deliveryActionBusyId !== null || mutationRef.current || actionNeedsRefresh
    ) {
      return;
    }

    if (
      item.payment?.cashCollectionRequired
    ) {
      setDeliveriesMessage(
        "Primero debes registrar el cobro contra entrega.",
      );

      return;
    }

    if (
      item.order.paymentStatus !== "PAID" &&
      item.order.paymentStatus !==
        "NOT_REQUIRED"
    ) {
      setDeliveriesMessage(
        "El pago de la entrega aun no esta listo para completar.",
      );

      return;
    }

    const pod =
      enteredPod.trim();

    if (!/^[0-9]{4}$/.test(pod)) {
      setDeliveriesMessage(
        "El codigo de entrega debe tener exactamente 4 digitos.",
      );

      return;
    }

    mutationRef.current = true;
    setDeliveryActionBusyId(
      item.delivery.id,
    );

    setDeliveriesMessage("");

    try {
      await deliverDriverDelivery(
        candidate,
        item.delivery.id,
        pod,
      );

      await loadActiveDeliveries(
        candidate,
      );

      setDeliveriesMessage(
        "Entrega completada correctamente.",
      );
      return true;
    }
    catch (error) {
      if (!(error instanceof FlashApiError) || error.status >= 500 || error.status === 409 || error.status === 401 || error.status === 403) setActionNeedsRefresh(true);
      setDeliveriesMessage(
        error instanceof Error
          ? error.message
          : "No se pudo completar la entrega.",
      );
    }
    finally {
      mutationRef.current = false;
      setDeliveryActionBusyId(null);
    }
  }
  async function closeSession() {
    if (mutationRef.current || loading) return;
    setLoading(true);
    try {
    const candidate = token.trim();

    const pushDevice = stopPush();
    if (candidate && pushDevice) {
      await setDriverPushDevice(candidate, "DELETE", pushDevice.token, pushDevice.platform);
    }

    if (candidate) {
      await logoutDriver(candidate);
    }

    stopTracking("");

    setLatestDriverLocation(null);
    setDriverMapRoute(null);
    setDriverMapMessage("");

    removeSessionStorage(
      SESSION_STORAGE_KEY,
    );

    setToken("");
    setPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setSession(null);
    setActiveDeliveries([]);
    setSelectedDeliveryId(null);
    setDeliveriesMessage("");
    setMessage("Sesión cerrada.");
    if (fleet) {
      signingOutRef.current = true;
      fleet.onSignedOut();
    }
    } catch { setMessage("No se pudo cerrar la sesión. Intenta de nuevo."); }
    finally { setLoading(false); }
  }

  const authenticated =
    session !== null;

  // With a fleet session (E1), there is no code and password form: an ended session goes back to «Elegir flota».
  const fleetExpired = Boolean(fleet) && restored && !authenticated && !loading;
  useEffect(() => {
    if (fleetExpired && !signingOutRef.current) fleet?.onExpired();
  }, [fleetExpired, fleet]);

  // E2: the shift with this fleet. Only with a personal password, like the deliveries.
  const shiftControls = useDriverShift(
    authenticated && !session.driver.passwordChangeRequired ? token : null,
    activeDeliveries.length > 0,
  );

  const selectedDelivery =
    selectedDeliveryId
      ? activeDeliveries.find(
          (item) =>
            item.delivery.id ===
            selectedDeliveryId,
        ) ?? null
      : null;

  const visibleMapRoute =
    driverMapRoute?.delivery.id ===
    selectedDeliveryId
      ? driverMapRoute
      : null;

  const visibleDriverLocation = resolveDriverLocation(
    selectedDeliveryId, latestDriverLocation, visibleMapRoute,
  );

  // E2: the header chip shows the shift (Pencil MB894, nO0Nc, B3M3fi, MHrOO); before the shift loads, the GPS.
  const shiftState = shiftControls.shift ? (activeDeliveries.length > 0 ? 'DELIVERY' : shiftControls.shift.status) : null;
  const shiftChip = shiftState ? <span className={'fp-gps-pill fp-shift-pill '+shiftState.toLowerCase()}>{shiftState!=='OFF'&&<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={shiftState==='ACTIVE'?'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9 12l2 2 4-4':shiftState==='PAUSED'?'M8 5v14M16 5v14':'M5.5 20a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM18.5 20a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM15 6a1 1 0 1 0 0-2 1 1 0 0 0 0 2ZM12 17.5V14l-3-3 4-3 2 3h2'}/></svg>}{shiftState==='ACTIVE'?'Disponible':shiftState==='PAUSED'?'En pausa':shiftState==='DELIVERY'?'En entrega':'Fuera de turno'}</span> : null;

  // The same header heads the full-screen «Nuevo envío asignado» dialog (itenH).
  const appHeader = <header className="fp-header fp-app-header"><div><strong>{session?.driver.displayName}</strong><p>{placeName(session?.tenant.name ?? tenantCode, (selectedDelivery?.pickup ? null : selectedDelivery?.branchOrigin?.name) ?? session?.driver.branches?.[0])}</p></div>{shiftChip ?? <span className={'fp-gps-pill'+(trackingActive?'':' off')}><svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m3 11 19-9-9 19-2-8-8-2Z"/></svg>{trackingActive?'GPS activo':'GPS apagado'}</span>}</header>;

  return <main className="driver-shell"><section className="driver-card">
    {authenticated&&!session.driver.passwordChangeRequired&&appHeader}
    {!authenticated ? fleet ? null : <div className="fp-auth"><div className="fp-auth-brand"><strong>FastPay</strong><span>Repartidor</span></div><h1>Hola, ingresa para ver tus entregas</h1><form onSubmit={validateAccess}><div><label htmlFor="driver-code">Código de repartidor</label><input id="driver-code" value={driverCode} onChange={e=>setDriverCode(e.target.value.toUpperCase())} autoComplete="username" autoCapitalize="characters" autoCorrect="off" spellCheck={false} disabled={loading}/></div><div><label htmlFor="driver-password">Contraseña</label><div className="fp-password"><input id="driver-password" type={passwordVisible?'text':'password'} autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} disabled={loading}/><button type="button" disabled={loading} aria-label={passwordVisible?'Ocultar contraseña':'Ver contraseña'} onClick={()=>setPasswordVisible(v=>!v)}><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>{passwordVisible?'Ocultar':'Ver'}</button></div></div>{message&&<p className="fp-info" role="alert">{message}</p>}<div className="fp-auth-footer"><button className="fp-primary" disabled={loading} aria-busy={loading}>{loading?'Ingresando…':'Iniciar sesión'}</button><p className="fp-auth-help">¿No tienes código? Pídelo a la tienda donde trabajas.</p></div></form></div>
    : session.driver.passwordChangeRequired ? <div className="fp-auth"><div className="fp-auth-brand"><strong>FastPay</strong><span>Repartidor</span></div><h1>Crea tu contraseña</h1><p className="fp-auth-note">La contraseña que te dio la tienda es temporal. Crea una que solo tú conozcas.</p><form onSubmit={savePersonalPassword}><div><label htmlFor="driver-new-password">Nueva contraseña</label><div className="fp-password"><input id="driver-new-password" type={newPasswordVisible?'text':'password'} autoComplete="new-password" value={newPassword} onChange={e=>setNewPassword(e.target.value)} disabled={loading} aria-describedby="driver-password-rules"/><button type="button" disabled={loading} aria-label={newPasswordVisible?'Ocultar contraseñas':'Ver contraseñas'} onClick={()=>setNewPasswordVisible(v=>!v)}><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>{newPasswordVisible?'Ocultar':'Ver'}</button></div></div><div><label htmlFor="driver-confirm-password">Repite la contraseña</label><input id="driver-confirm-password" type={newPasswordVisible?'text':'password'} autoComplete="new-password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} disabled={loading}/></div><ul className="fp-rules" id="driver-password-rules" aria-label="Tu contraseña necesita">{([['Al menos 10 caracteres',newPassword.length>=10],['Una letra',/[A-Za-z]/.test(newPassword)],['Un número',/\d/.test(newPassword)]] as const).map(([t,ok])=><li key={t} className={ok?'ok':undefined}><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/>{ok&&<path d="m8 12 3 3 5-6"/>}</svg>{t}<span className="sr-only">{ok?': cumple':': falta'}</span></li>)}</ul>{message&&<p className="fp-info" role="alert">{message}</p>}<div className="fp-auth-footer"><button className="fp-primary" disabled={loading} aria-busy={loading}>{loading?'Guardando…':'Guardar mi contraseña'}</button><button type="button" className="fp-secondary" disabled={loading} onClick={()=>void closeSession()}>Cerrar sesión</button></div></form></div>
    : <DriverWorkspace session={session} items={activeDeliveries} loading={deliveriesLoading||loading} busyId={deliveryActionBusyId} needsRefresh={actionNeedsRefresh} message={deliveriesMessage} notice={message} selectedId={selectedDeliveryId} tracking={trackingActive} trackingMessage={trackingMessage} lastLocationAt={visibleDriverLocation?.capturedAt} onRefresh={()=>loadActiveDeliveries(token)} onAction={runDeliveryLifecycleAction} onCash={collectDeliveryCash} onDeliver={completeDeliveryWithPod} onSelect={selectDeliveryForTracking} onStartGPS={startTracking} onStopGPS={()=>stopTracking()} onLogout={closeSession} fleets={fleet} openRequest={openRequest} loadNotices={()=>getDriverNotices(token)} apiToken={token} shift={shiftControls} incoming={incoming} header={appHeader} onIncoming={(open)=>{const id=incoming?.deliveryId;setIncoming(null);if(open&&id)setOpenRequest((r)=>({id,seq:(r?.seq??0)+1}));}} map={<>
       {selectedDelivery&&(visibleDriverLocation||selectedDelivery.branchOrigin)?<DriverTrackingMap tenantCode={session.tenant.code} pickupName={pickupName(selectedDelivery,session.tenant.name)} deliveryId={selectedDelivery.delivery.id} currentLocation={visibleDriverLocation} branchOrigin={selectedDelivery.branchOrigin??null} destination={selectedDelivery.destination.location} baseRoute={visibleMapRoute?.baseRoute??null} journey={visibleMapRoute?.journey??null} navigation={visibleMapRoute?.navigation??null}/>:<p className="fp-info">Inicia el GPS para mostrar tu posición y la ruta.</p>}
       {visibleMapRoute?.navigation.distanceMeters!=null&&visibleMapRoute.navigation.durationSeconds!=null&&<div className="routeMetrics"><div><span>Distancia restante</span><strong>{(visibleMapRoute.navigation.distanceMeters/1000).toFixed(1)} km</strong></div><div><span>Tiempo restante estimado</span><strong>{Math.ceil(visibleMapRoute.navigation.durationSeconds/60)} min</strong></div></div>}{driverMapMessage&&<p className="fp-muted" role="status">{driverMapMessage}</p>}
     </>}/> }
  </section></main>;
}
