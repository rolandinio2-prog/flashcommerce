"use client";

import { type FormEvent, useState, useSyncExternalStore } from "react";

import { DriverSessionClient } from "./driver-session-client";

const KEY = "flash_driver_tenant_code";
const CODE = /^[A-Z0-9_-]{2,40}$/;

function read(): string {
  try {
    return window.localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}
const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};

/**
 * Web and mobile app: the driver types their business (or courier company) code once; it is remembered on
 * the device. The login that follows checks it, so a wrong code only means a failed sign-in.
 */
export function DriverTenantGate() {
  const stored = useSyncExternalStore(subscribe, read, () => "");
  const [chosen, setChosen] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const tenant = chosen ?? stored;

  function submit(e: FormEvent) {
    e.preventDefault();
    const code = draft.trim().toUpperCase();
    if (!CODE.test(code)) return;
    try {
      window.localStorage.setItem(KEY, code);
    } catch {
      /* not remembered; still usable this time */
    }
    setChosen(code);
  }

  function change() {
    try {
      window.localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
    setChosen("");
    setDraft("");
  }

  if (tenant)
    return (
      <DriverSessionClient
        tenantCode={tenant}
        signInFooter={
          <p style={{ textAlign: "center", padding: "12px 16px 24px" }}>
            <button type="button" className="fp-secondary fp-compact" onClick={change}>
              Cambiar de negocio ({tenant})
            </button>
          </p>
        }
      />
    );

  return (
    <main className="fp-shell" style={{ padding: 24 }}>
      <header className="fp-header">
        <div className="fp-brand">
          Fast<span>Pay</span>
          <small>Repartidor</small>
        </div>
      </header>
      <form className="fp-panel" onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        <h1>¿Con qué negocio repartes?</h1>
        <label style={{ display: "grid", gap: 6 }}>
          <span>Código del negocio</span>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            placeholder="Ej.: MITIENDA"
            style={{ minHeight: 48, padding: "0 14px", border: "1px solid var(--borde-campo)", borderRadius: 12, font: "inherit" }}
            maxLength={40}
            required
          />
        </label>
        <button type="submit" className="fp-primary" disabled={!CODE.test(draft.trim().toUpperCase())}>
          Continuar
        </button>
        <p className="fp-muted">Te lo da el negocio o la empresa de envíos con la que trabajas.</p>
      </form>
    </main>
  );
}
