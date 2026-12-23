"use client";

import { useState } from "react";

import { type DriverFleets, FlashApiError } from "../../lib/flash-api";

/** FastPay Envíos E1: the session opened from «Elegir flota» (DriverPhoneGate). */
export type DriverFleetLink = {
  overview: DriverFleets | null;
  onSwitch: () => void;
  onLeave: (driverId: string) => Promise<void>;
  /** The fleet session ended (expired, retired by the fleet): back to «Elegir flota». */
  onExpired: () => void;
  onSignedOut: () => void;
  refresh: () => Promise<void>;
};

/**
 * «Mis flotas» and «Cambiar de flota» in Mi cuenta (design: fastpay-app.pen QOZzk, and ySaCl with a delivery
 * in progress). The driver works with one fleet at a time and one delivery at a time.
 */
export default function DriverFleetsCard(p: {
  link: DriverFleetLink;
  activeDriverId: string;
  busyOrder: string | null;
  disabled: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const fleets = p.link.overview?.fleets ?? [];
  const off = p.disabled || busy;

  async function leave(driverId: string) {
    setBusy(true);
    setMessage("");
    try {
      await p.link.onLeave(driverId);
    } catch (e) {
      setMessage(e instanceof FlashApiError ? e.message : "No pudimos salir de la flota. Inténtalo otra vez.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {fleets.length > 0 && (
        <section className="fp-card-list fp-my-fleets" aria-labelledby="fp-my-fleets-title">
          <h2 id="fp-my-fleets-title">Mis flotas</h2>
          <ul>
            {fleets.map((f) => (
              <li key={f.driverId}>
                <span>{f.name}</span>
                {f.driverId === p.activeDriverId ? (
                  <span className="fp-chip-now">Ahora</span>
                ) : (
                  <button type="button" className="fp-link" disabled={off} onClick={() => void leave(f.driverId)}>
                    Salir de la flota
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {message && <p className="fp-info" role="alert">{message}</p>}
      <button
        type="button"
        className="fp-plain fp-switch-fleet"
        disabled={off || p.busyOrder !== null}
        aria-describedby={p.busyOrder ? "fp-switch-fleet-note" : undefined}
        onClick={p.link.onSwitch}
      >
        Cambiar de flota
      </button>
      {p.busyOrder && (
        <p className="fp-muted fp-switch-note" id="fp-switch-fleet-note">
          Entrega el pedido #{p.busyOrder} para cambiar de flota. Trabajas con un envío a la vez.
        </p>
      )}
    </>
  );
}
