"use client";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  endDriverShift,
  getDriverShift,
  pauseDriverShift,
  resumeDriverShift,
  sendDriverShiftLocation,
  startDriverShift,
  type DriverShift,
  type DriverShiftPoint,
} from "./flash-api";

/** How often the app sends its position while in shift without a delivery. The API keeps only the last one. */
const PING_MS = 60_000;
/** The state is read again now and then, so a shift the server closed for lack of signal shows as closed. */
const REFRESH_MS = 60_000;

export type DriverShiftControls = {
  shift: DriverShift | null;
  /** The phone refused the location: «Permite la ubicación» (Pencil j2fzi). */
  denied: boolean;
  busy: boolean;
  error: string;
  start: () => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  end: () => Promise<void>;
};

function message(error: unknown) {
  return error instanceof Error && error.message
    ? error.message
    : "No pudimos completar la acción. Inténtalo otra vez.";
}

class LocationRefused extends Error {}

function currentPosition(): Promise<DriverShiftPoint> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("Este teléfono no permite leer la ubicación."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) =>
        resolve({
          latitude: p.coords.latitude,
          longitude: p.coords.longitude,
          accuracyMeters: Number.isFinite(p.coords.accuracy) ? p.coords.accuracy : null,
        }),
      (e) =>
        reject(
          e.code === e.PERMISSION_DENIED
            ? new LocationRefused("Permite la ubicación para empezar el turno.")
            : new Error("No pudimos leer tu ubicación. Revisa que el GPS esté activo."),
        ),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
    );
  });
}

/**
 * FastPay Envíos E2 (design/envios/PLAN.md «E2, turnos»; Pencil MB894, nO0Nc, B3M3fi, S0PiTO, j2fzi, MHrOO).
 * `token` is the fleet credential. While in shift and without a delivery, the position goes to the API about once
 * a minute; with a delivery, the delivery GPS keeps the shift alive.
 */
export function useDriverShift(token: string | null, hasDelivery: boolean): DriverShiftControls {
  const [shift, setShift] = useState<DriverShift | null>(null);
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const flight = useRef(false);

  useEffect(() => {
    if (!token) return;
    let live = true;
    const read = () =>
      getDriverShift(token).then(
        (s) => {
          if (live) setShift(s);
        },
        () => {
          // Keep the last known state; the next read tries again.
        },
      );
    void read();
    const timer = window.setInterval(() => void read(), REFRESH_MS);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [token]);

  const inShift = !!shift && shift.status !== "OFF";
  useEffect(() => {
    if (!token || !inShift || hasDelivery || typeof navigator === "undefined" || !navigator.geolocation) return;
    let live = true;
    let latest: DriverShiftPoint | null = null;
    let sentAt = 0;
    const send = () => {
      if (!latest) return;
      sentAt = Date.now();
      sendDriverShiftLocation(token, latest).then(
        (r) => {
          if (live) setShift(r.shift);
        },
        () => {
          // A missed position is fine; after 15 minutes without one the server closes the shift.
        },
      );
    };
    const watch = navigator.geolocation.watchPosition(
      (p) => {
        latest = {
          latitude: p.coords.latitude,
          longitude: p.coords.longitude,
          accuracyMeters: Number.isFinite(p.coords.accuracy) ? p.coords.accuracy : null,
        };
        if (Date.now() - sentAt >= PING_MS) send();
      },
      () => {
        // The server closes the shift if no position arrives for 15 minutes.
      },
      { enableHighAccuracy: true, maximumAge: 30_000 },
    );
    const timer = window.setInterval(send, PING_MS);
    return () => {
      live = false;
      navigator.geolocation.clearWatch(watch);
      window.clearInterval(timer);
    };
  }, [token, inShift, hasDelivery]);

  const run = useCallback(
    async (work: () => Promise<DriverShift>) => {
      if (!token || flight.current) return;
      flight.current = true;
      setBusy(true);
      setError("");
      try {
        setShift(await work());
      } catch (e) {
        setError(message(e));
      } finally {
        flight.current = false;
        setBusy(false);
      }
    },
    [token],
  );

  const start = useCallback(
    () =>
      run(async () => {
        try {
          const point = await currentPosition();
          setDenied(false);
          return await startDriverShift(token as string, point);
        } catch (e) {
          if (e instanceof LocationRefused) setDenied(true);
          throw e;
        }
      }),
    [run, token],
  );
  const pause = useCallback(() => run(() => pauseDriverShift(token as string)), [run, token]);
  const resume = useCallback(() => run(() => resumeDriverShift(token as string)), [run, token]);
  const end = useCallback(() => run(() => endDriverShift(token as string)), [run, token]);

  return { shift, denied, busy, error, start, pause, resume, end };
}
