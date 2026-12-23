"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";

import {
  acceptDriverInvitation,
  type DriverFleets,
  FlashApiError,
  getDriverFleets,
  getDriverPhoneSignIn,
  leaveDriverFleet,
  logoutDriverPerson,
  rejectDriverInvitation,
  sendDriverCode,
  startDriverFleet,
  verifyDriverCode,
} from "../../lib/flash-api";
import { isNativeApp } from "../../lib/native-bridge";
import { DriverSessionClient } from "./driver-session-client";
import { DriverTenantGate } from "./driver-tenant-gate";

/** Same keys and storage as the fleet session in DriverSessionClient. */
const FLEET_TOKEN_KEY = "flashdelivery.driver.accessToken";
const PERSON_TOKEN_KEY = "flashdelivery.driver.personToken.v1";
const FLEET_TENANT_KEY = "flashdelivery.driver.fleetTenant.v1";
const LEGACY_TENANT_KEY = "flash_driver_tenant_code";

function store(): Storage | null {
  try {
    return isNativeApp() ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}
const read = (key: string) => store()?.getItem(key) ?? null;
const write = (key: string, value: string) => {
  try {
    store()?.setItem(key, value);
  } catch {
    /* kept in memory only */
  }
};
const remove = (key: string) => {
  try {
    store()?.removeItem(key);
  } catch {
    /* ignore */
  }
};
function legacyTenant(): string {
  try {
    return window.localStorage.getItem(LEGACY_TENANT_KEY) ?? "";
  } catch {
    return "";
  }
}

const digits = (value: string) => value.replace(/\D/g, "");
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
const errorText = (e: unknown) =>
  e instanceof FlashApiError ? e.message : "No pudimos completar la acción. Inténtalo otra vez.";

type Mode = "checking" | "legacy" | "phone" | "code" | "fleets" | "working";

function Brand() {
  return (
    <div className="fp-auth-brand">
      <strong>FastPay</strong>
      <span>Repartidor</span>
    </div>
  );
}

/**
 * FastPay Envíos E1 (design: fastpay-app.pen, ZYBvx «Ingreso con celular», YozmY «Ingreso, código», K1vzY
 * «Elegir flota», nJd7k «Elegir flota, sin flotas»). The driver signs in with their phone and an SMS code,
 * then chooses the fleet they work with now. While the phone sign-in is off, the code and password one stays.
 */
export function DriverPhoneGate() {
  const [mode, setMode] = useState<Mode>("checking");
  const [personToken, setPersonToken] = useState("");
  const [tenantCode, setTenantCode] = useState("");
  const [overview, setOverview] = useState<DriverFleets | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const loadFleets = useCallback(async (token: string, resume: boolean) => {
    setBusy(true);
    setMessage("");
    try {
      const data = await getDriverFleets(token);
      setOverview(data);
      // Opening the app again: straight back to the fleet in use, if its session still holds.
      const tenant = read(FLEET_TENANT_KEY);
      if (resume && data.activeDriverId && read(FLEET_TOKEN_KEY) && tenant) {
        setTenantCode(tenant);
        setMode("working");
      } else setMode("fleets");
    } catch (e) {
      if (e instanceof FlashApiError && e.status === 401) {
        remove(PERSON_TOKEN_KEY);
        setPersonToken("");
        setMode("phone");
      } else {
        setMessage(errorText(e));
        setMode("fleets");
      }
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    let live = true;
    void (async () => {
      const token = read(PERSON_TOKEN_KEY);
      if (token) {
        setPersonToken(token);
        await loadFleets(token, true);
        return;
      }
      // A driver signed in the old way keeps that session.
      if (legacyTenant() && read(FLEET_TOKEN_KEY)) {
        if (live) setMode("legacy");
        return;
      }
      const on = await getDriverPhoneSignIn();
      if (live) setMode(on ? "phone" : "legacy");
    })();
    return () => {
      live = false;
    };
  }, [loadFleets]);

  async function signedIn(token: string) {
    write(PERSON_TOKEN_KEY, token);
    setPersonToken(token);
    await loadFleets(token, false);
  }

  async function start(driverId: string) {
    setBusy(true);
    setMessage("");
    try {
      const r = await startDriverFleet(personToken, driverId);
      write(FLEET_TOKEN_KEY, r.accessToken);
      write(FLEET_TENANT_KEY, r.tenant.code);
      setTenantCode(r.tenant.code);
      setMode("working");
    } catch (e) {
      if (e instanceof FlashApiError && e.status === 401) {
        remove(PERSON_TOKEN_KEY);
        setMode("phone");
      }
      setMessage(errorText(e));
      // The fleet list may have changed (left, retired by the fleet).
      getDriverFleets(personToken).then(setOverview, () => {});
    } finally {
      setBusy(false);
    }
  }

  async function answer(id: string, accept: boolean) {
    setBusy(true);
    setMessage("");
    try {
      setOverview(await (accept ? acceptDriverInvitation : rejectDriverInvitation)(personToken, id));
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await logoutDriverPerson(personToken);
    remove(PERSON_TOKEN_KEY);
    remove(FLEET_TOKEN_KEY);
    remove(FLEET_TENANT_KEY);
    setPersonToken("");
    setOverview(null);
    setMode("phone");
  }

  if (mode === "checking") return <main className="fp-auth" aria-busy="true"><Brand /></main>;
  if (mode === "legacy") return <DriverTenantGate />;
  if (mode === "phone" || mode === "code")
    return <PhoneSignIn onSignedIn={signedIn} />;
  if (mode === "working")
    return (
      <DriverSessionClient
        key={tenantCode}
        tenantCode={tenantCode}
        fleet={{
          overview,
          onSwitch: () => {
            void loadFleets(personToken, false);
          },
          onLeave: async (driverId: string) => {
            setOverview(await leaveDriverFleet(personToken, driverId));
          },
          onExpired: () => {
            remove(FLEET_TOKEN_KEY);
            void loadFleets(personToken, false);
          },
          onSignedOut: () => void signOut(),
          refresh: async () => {
            setOverview(await getDriverFleets(personToken));
          },
        }}
      />
    );
  return (
    <ChooseFleet
      overview={overview}
      busy={busy}
      message={message}
      onStart={start}
      onAnswer={answer}
      onReload={() => void loadFleets(personToken, false)}
    />
  );
}

function PhoneSignIn({ onSignedIn }: { onSignedIn: (token: string) => Promise<void> }) {
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const codeInput = useRef<HTMLInputElement>(null);
  const local = digits(phone).replace(/^591/, "");
  const valid = /^[67]\d{7}$/.test(local);

  useEffect(() => {
    if (wait <= 0) return;
    const t = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(t);
  }, [wait]);

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const r = await sendDriverCode(local);
      setWait(r.resendInSeconds);
      setCode("");
      setStep("code");
      window.setTimeout(() => codeInput.current?.focus(), 0);
    } catch (err) {
      setMessage(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (code.length !== 6 || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const r = await verifyDriverCode(local, code);
      await onSignedIn(r.accessToken);
    } catch (err) {
      setMessage(errorText(err));
      setCode("");
      setBusy(false);
    }
  }

  if (step === "phone")
    return (
      <main className="fp-auth">
        <Brand />
        <h1>Hola, ingresa con tu celular</h1>
        <form onSubmit={send} noValidate>
          <div>
            <label htmlFor="driver-phone">Celular</label>
            <div className="fp-phone-field">
              <span aria-hidden="true">+591</span>
              <input
                id="driver-phone"
                type="tel"
                inputMode="numeric"
                autoComplete="tel-national"
                value={phone}
                onChange={(e) => setPhone(e.target.value.slice(0, 14))}
                placeholder="7 123 4567"
                aria-describedby="driver-phone-help"
                disabled={busy}
              />
            </div>
            <p className="fp-field-help" id="driver-phone-help">
              Te enviamos un código de 6 dígitos por SMS. No necesitas contraseña.
            </p>
          </div>
          {message && <p className="fp-info" role="alert">{message}</p>}
          <div className="fp-auth-footer">
            <button className="fp-primary" disabled={!valid || busy} aria-busy={busy}>
              {busy ? "Enviando…" : "Enviarme el código"}
            </button>
            <p className="fp-auth-help">¿Primera vez? Pide a la flota donde trabajas que te invite con este celular.</p>
          </div>
        </form>
      </main>
    );

  return (
    <main className="fp-auth">
      <button
        type="button"
        className="fp-icon fp-auth-back"
        aria-label="Volver a escribir el celular"
        disabled={busy}
        onClick={() => {
          setStep("phone");
          setMessage("");
        }}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>
      </button>
      <h1>Ingresa tu código</h1>
      <p className="fp-auth-note">
        Enviamos un código de 6 dígitos por SMS al número terminado en {local.slice(-4)}. Vence en 5 minutos.
      </p>
      <form onSubmit={verify}>
        <div>
          <label htmlFor="driver-code-input" className="sr-only">Código de 6 dígitos</label>
          <div className="fp-code-boxes">
            <input
              ref={codeInput}
              id="driver-code-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(digits(e.target.value).slice(0, 6))}
              disabled={busy}
            />
            {Array.from({ length: 6 }, (_, i) => (
              <span key={i} aria-hidden="true" className={i === Math.min(code.length, 5) ? "on" : undefined}>
                {code[i] ?? ""}
              </span>
            ))}
          </div>
          <p className="fp-field-help">
            {wait > 0 ? (
              `Puedes pedir otro código en 0:${String(wait).padStart(2, "0")}`
            ) : (
              <button type="button" className="fp-link" disabled={busy} onClick={() => void send()}>
                Pedir otro código
              </button>
            )}
          </p>
        </div>
        <p className="fp-code-warning">No compartas este código. FastPay nunca te lo pide por llamada ni por chat.</p>
        {message && <p className="fp-info" role="alert">{message}</p>}
        <div className="fp-auth-footer">
          <button className="fp-primary" disabled={code.length !== 6 || busy} aria-busy={busy}>
            {busy ? "Ingresando…" : "Ingresar"}
          </button>
          <button
            type="button"
            className="fp-link"
            disabled={busy}
            onClick={() => {
              setStep("phone");
              setMessage("");
            }}
          >
            Usar otro número
          </button>
        </div>
      </form>
    </main>
  );
}

const kindText = (kind: string, branch: string | null, drivers?: number) =>
  kind === "STORE"
    ? `Tienda${branch ? `, ${branch}` : ""}`
    : `Empresa de envíos${drivers ? `, ${drivers} ${drivers === 1 ? "repartidor" : "repartidores"}` : ""}`;

function ChooseFleet(p: {
  overview: DriverFleets | null;
  busy: boolean;
  message: string;
  onStart: (driverId: string) => void;
  onAnswer: (id: string, accept: boolean) => void;
  onReload: () => void;
}) {
  const fleets = p.overview?.fleets ?? [];
  const invitations = p.overview?.invitations ?? [];
  const [picked, setPicked] = useState<string | null>(null);
  const chosen =
    fleets.find((f) => f.driverId === picked) ??
    fleets.find((f) => f.driverId === p.overview?.activeDriverId) ??
    fleets[0] ??
    null;

  if (!p.overview)
    return (
      <main className="fp-auth" aria-busy={p.busy}>
        <Brand />
        {p.message && <p className="fp-info" role="alert">{p.message}</p>}
        <div className="fp-auth-footer">
          <button type="button" className="fp-plain" disabled={p.busy} onClick={p.onReload}>
            Intentar de nuevo
          </button>
        </div>
      </main>
    );

  if (!fleets.length && !invitations.length)
    return (
      <main className="fp-auth">
        <Brand />
        <h1>Todavía no trabajas con ninguna flota</h1>
        <p className="fp-auth-note">
          Pide a la tienda o empresa de envíos donde trabajas que te invite con tu celular. Su invitación aparecerá aquí.
        </p>
        {p.message && <p className="fp-info" role="alert">{p.message}</p>}
        <div className="fp-auth-footer">
          <button type="button" className="fp-plain" disabled={p.busy} aria-busy={p.busy} onClick={p.onReload}>
            Buscar invitaciones
          </button>
          <p className="fp-auth-help">Revisamos de nuevo cada vez que abres la app.</p>
        </div>
      </main>
    );

  return (
    <main className="fp-auth">
      <Brand />
      <h1>¿Con quién trabajas ahora?</h1>
      <p className="fp-auth-note">Trabajas con una flota a la vez. Elige con cuál empiezas.</p>
      {invitations.map((i) => (
        <section key={i.id} className="fp-invite" aria-label={`Invitación de ${i.fleetName}`}>
          <h2>{i.fleetName} te invitó a su flota</h2>
          <p>{kindText(i.kind, i.branchName)}. Si aceptas, también podrás trabajar con ellos.</p>
          <div>
            <button type="button" className="fp-plain" disabled={p.busy} onClick={() => p.onAnswer(i.id, false)}>
              Rechazar
            </button>
            <button type="button" className="fp-dark" disabled={p.busy} onClick={() => p.onAnswer(i.id, true)}>
              Aceptar
            </button>
          </div>
        </section>
      ))}
      {fleets.length > 0 && (
        <fieldset className="fp-fleets">
          <legend className="sr-only">Flotas con las que trabajas</legend>
          {fleets.map((f) => (
            <label key={f.driverId} className={chosen?.driverId === f.driverId ? "on" : undefined}>
              <span className="fp-avatar" aria-hidden="true">{initials(f.name)}</span>
              <span>
                <strong>{f.name}</strong>
                <small>{kindText(f.kind, f.branchName, f.drivers)}</small>
              </span>
              <input
                type="radio"
                name="fleet"
                checked={chosen?.driverId === f.driverId}
                onChange={() => setPicked(f.driverId)}
                disabled={p.busy}
              />
            </label>
          ))}
        </fieldset>
      )}
      {p.message && <p className="fp-info" role="alert">{p.message}</p>}
      {chosen && (
        <div className="fp-auth-footer">
          <button
            type="button"
            className="fp-primary"
            disabled={p.busy}
            aria-busy={p.busy}
            onClick={() => p.onStart(chosen.driverId)}
          >
            Trabajar con {chosen.name}
          </button>
          <p className="fp-auth-help">Podrás cambiar de flota cuando no tengas un envío en curso.</p>
        </div>
      )}
    </main>
  );
}
