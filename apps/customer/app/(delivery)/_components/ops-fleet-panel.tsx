"use client";
import { useEffect, useMemo, useRef, useState } from "react";

import { apiRequest } from "../../../lib/flash-api";
import OpsFleetMap, { type FleetMapDriver } from "./ops-fleet-map";
import s from "./ops-fleet-panel.module.css";

type ShiftState = "AVAILABLE" | "ON_DELIVERY" | "PAUSED" | "OFF";

type Fleet = {
  scope: "ALL" | "BRANCH";
  bases: Array<{ code: string; name: string; latitude: number | null; longitude: number | null }>;
  drivers: Array<{
    id: string;
    displayName: string;
    bases: string[];
    shift: {
      state: ShiftState;
      inShift: boolean;
      startedAt: string | null;
      pausedAt: string | null;
      orderNumber: string | null;
      lastEndReason: string | null;
      lastEndedAt: string | null;
    };
    position: { latitude: number; longitude: number; at: string | null } | null;
  }>;
  waiting: Array<{ id: string; orderNumber: string; base: string; address: string | null; createdAt: string | null }>;
};
type Driver = Fleet["drivers"][number];
type Waiting = Fleet["waiting"][number];

const REFRESH_MS = 15_000;

const STATE_LABEL: Record<ShiftState, string> = {
  AVAILABLE: "Disponible",
  ON_DELIVERY: "En entrega",
  PAUSED: "En pausa",
  OFF: "Fuera de turno",
};

const hm = (iso: string) =>
  new Date(iso).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit", hour12: false });

function ago(iso: string | null, now: number) {
  if (!iso) return "";
  const sec = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (sec < 60) return `${sec} s`;
  const min = Math.round(sec / 60);
  return min < 60 ? `${min} min` : `${Math.round(min / 60)} h`;
}

function detail(d: Driver, now: number) {
  const sh = d.shift;
  const signal = d.position?.at ? `, señal hace ${ago(d.position.at, now)}` : "";
  if (sh.state === "ON_DELIVERY")
    return sh.orderNumber ? `Lleva el pedido #${sh.orderNumber}${signal}` : "Está entregando un pedido de otra flota";
  if (sh.state === "AVAILABLE" && sh.startedAt) return `En turno desde las ${hm(sh.startedAt)}${signal}`;
  if (sh.state === "PAUSED" && sh.pausedAt) return `En pausa desde las ${hm(sh.pausedAt)}`;
  if (sh.lastEndReason === "NO_SIGNAL" && sh.lastEndedAt) return `Turno cerrado sin señal a las ${hm(sh.lastEndedAt)}`;
  if (sh.lastEndedAt) return `Terminó su turno a las ${hm(sh.lastEndedAt)}`;
  return "No empezó turno hoy";
}

function meters(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const r = (v: number) => (v * Math.PI) / 180;
  const dLat = r(b.latitude - a.latitude);
  const dLng = r(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.latitude)) * Math.cos(r(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

const distanceText = (m: number) =>
  m < 1000 ? `A ${Math.round(m / 50) * 50} m de la base` : `A ${(m / 1000).toFixed(1).replace(".", ",")} km de la base`;

function message(e: unknown) {
  return e instanceof Error && e.message ? e.message : "No pudimos completar la acción. Inténtalo otra vez.";
}

/**
 * E3 «Consola de flota» (Pencil fastpay-web W2 Ops: IrZHZ, fJUTc «asignar envío», Hu7av «nadie en turno»,
 * JDIYN celular). The admin sees every base; a manager only their branch (the API decides). Refreshes every 15 s.
 */
export default function OpsFleetPanel({ canAssign }: { canAssign: boolean }) {
  const [fleet, setFleet] = useState<Fleet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [base, setBase] = useState<string>("");
  const [now, setNow] = useState(() => Date.now());
  const [assigning, setAssigning] = useState<Waiting | null>(null);
  const [done, setDone] = useState("");

  useEffect(() => {
    let alive = true;
    const read = () =>
      apiRequest<Fleet>("/api/v1/ops/fleet").then(
        (f) => {
          if (!alive) return;
          setFleet(f);
          setNow(Date.now());
          setError(null);
        },
        (e: unknown) => {
          if (alive) setError(message(e));
        },
      );
    void read();
    const timer = window.setInterval(() => void read(), REFRESH_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [revision]);

  const view = useMemo(() => {
    if (!fleet) return null;
    const inBase = (codes: string[]) => !base || codes.includes(base);
    const drivers = fleet.drivers.filter((d) => inBase(d.bases));
    const waiting = fleet.waiting.filter((w) => !base || w.base === base);
    const bases = fleet.bases.filter((b) => !base || b.code === base);
    return { drivers, waiting, bases };
  }, [fleet, base]);

  if (!fleet || !view) return error ? <p role="alert" className={s.error}>{error}</p> : <p className={s.muted}>Cargando…</p>;

  const baseName = (code: string) => fleet.bases.find((b) => b.code === code)?.name ?? code;
  const inShift = view.drivers.filter((d) => d.shift.inShift).length;
  const available = view.drivers.filter((d) => d.shift.state === "AVAILABLE").length;
  const off = view.drivers.length - inShift;
  const mapBases = view.bases.flatMap((b) =>
    b.latitude !== null && b.longitude !== null ? [{ code: b.code, name: b.name, latitude: b.latitude, longitude: b.longitude }] : [],
  );
  const mapDrivers: FleetMapDriver[] = view.drivers.flatMap((d) => {
    if (!d.position || d.shift.state === "OFF") return [];
    const first = d.displayName.split(" ")[0];
    const label =
      d.shift.state === "ON_DELIVERY" && d.shift.orderNumber
        ? `${first}, #${d.shift.orderNumber}`
        : d.shift.state === "PAUSED"
          ? `${first}, en pausa`
          : first;
    const tone = d.shift.state === "AVAILABLE" ? "ok" : d.shift.state === "PAUSED" ? "paused" : "busy";
    return [{ id: d.id, name: d.displayName, label, tone, latitude: d.position.latitude, longitude: d.position.longitude }];
  });
  const single = fleet.scope === "BRANCH" || fleet.bases.length === 1;

  return (
    <div className={s.wrap}>
      <div className={s.head}>
        <h1 className={s.title}>Flota</h1>
        <p className={s.subtitle}>
          {single
            ? `Dónde están tus repartidores y qué envíos esperan en ${fleet.bases[0]?.name ?? "tu sucursal"}.`
            : "Dónde están tus repartidores y qué envíos esperan, en todas tus bases."}
        </p>
      </div>

      {!single && (
        <div className={s.filters} role="group" aria-label="Base">
          {[{ code: "", name: "Todas las bases" }, ...fleet.bases].map((b) => (
            <button key={b.code || "all"} type="button" className={`${s.filter} ${base === b.code ? s.filterOn : ""}`} aria-pressed={base === b.code} onClick={() => setBase(b.code)}>
              {b.name}
            </button>
          ))}
        </div>
      )}

      {done && <p role="status" className={s.done}>{done}</p>}
      {error && <p role="alert" className={s.error}>{error}</p>}

      <div className={s.stats}>
        <div className={s.stat}><span>En turno</span><strong>{inShift}</strong></div>
        <div className={s.stat}><span>Disponibles</span><strong>{available}</strong></div>
        <div className={s.stat}><span><span className={s.long}>Esperan repartidor</span><span className={s.short}>Esperan</span></span><strong className={view.waiting.length ? s.statAlert : ""}>{view.waiting.length}</strong></div>
        <div className={`${s.stat} ${s.statOff}`}><span>Fuera de turno</span><strong>{off}</strong></div>
      </div>

      <div className={s.main}>
        <div className={s.mapBox}>
          <OpsFleetMap bases={mapBases} drivers={mapDrivers} />
          <div className={s.legend} aria-hidden="true">
            <span><i className={s.dotBase} />Base</span>
            <span><i className={s.dotOk} />Disponible</span>
            <span><i className={s.dotBusy} />En entrega</span>
            <span><i className={s.dotPaused} />En pausa</span>
          </div>
          <p className={s.updated}>Se actualiza cada 15 segundos</p>
          {inShift === 0 && (
            <div className={s.mapEmpty} role="status">
              <strong>Nadie de tu flota está en turno</strong>
              <span>Cuando un repartidor empiece su turno, aparece aquí.</span>
            </div>
          )}
        </div>

        <section className={s.card} aria-labelledby="fleet-waiting-title">
          <div className={s.cardHead}>
            <h2 id="fleet-waiting-title">Esperan repartidor</h2>
            <p>
              {view.waiting.length === 0
                ? "No hay envíos esperando."
                : inShift === 0
                  ? "Nadie de tu flota está en turno. Puedes asignarlos a mano a un repartidor activo."
                  : "Nadie los aceptó todavía. Asígnalos a quien está disponible."}
            </p>
          </div>
          {view.waiting.map((w) => (
            <div key={w.id} className={s.waitRow}>
              <div className={s.waitTop}>
                <strong>Pedido #{w.orderNumber}</strong>
                {!single && <span className={s.chip}>{baseName(w.base)}</span>}
                <span className={s.waitAgo}>{w.createdAt ? `Hace ${ago(w.createdAt, now)}` : ""}</span>
              </div>
              {w.address && <p className={s.waitAddress}>{w.address}</p>}
              {canAssign && (
                <button type="button" className={s.primary} onClick={() => { setDone(""); setAssigning(w); }}>
                  <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M19 8v6M22 11h-6" /></svg>
                  Asignar repartidor
                </button>
              )}
            </div>
          ))}
        </section>
      </div>

      <section className={s.card} aria-labelledby="fleet-drivers-title">
        <div className={s.cardHead}>
          <h2 id="fleet-drivers-title">Repartidores</h2>
          <p>Solo quien está en turno y disponible recibe envíos nuevos. Fuera de turno no vemos su ubicación.</p>
        </div>
        {view.drivers.length === 0 ? (
          <p className={s.empty}>Todavía no tienes repartidores en esta base.</p>
        ) : (
          <ul className={s.rows}>
            {view.drivers.map((d) => {
              const state = d.shift.state;
              return (
                <li key={d.id} className={`${s.row} ${single ? s.rowSingle : ""}`}>
                  <strong className={s.name}>{d.displayName}</strong>
                  {!single && <span className={s.base}>{d.bases.map(baseName).join(", ")}</span>}
                  <span className={`${s.chip} ${state === "AVAILABLE" ? s.chipOk : ""}`}>{STATE_LABEL[state]}</span>
                  <span className={s.detail}>{detail(d, now)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {assigning && (
        <AssignDialog
          delivery={assigning}
          baseName={baseName(assigning.base)}
          base={fleet.bases.find((b) => b.code === assigning.base) ?? null}
          drivers={fleet.drivers.filter((d) => d.bases.includes(assigning.base) && d.shift.state !== "ON_DELIVERY")}
          onClose={() => setAssigning(null)}
          onDone={(text) => {
            setAssigning(null);
            setDone(text);
            setRevision((v) => v + 1);
          }}
        />
      )}
    </div>
  );
}

function AssignDialog({
  delivery,
  baseName,
  base,
  drivers,
  onClose,
  onDone,
}: {
  delivery: Waiting;
  baseName: string;
  base: Fleet["bases"][number] | null;
  drivers: Driver[];
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const origin = base && base.latitude !== null && base.longitude !== null ? { latitude: base.latitude, longitude: base.longitude } : null;
  const withDistance = drivers.map((d) => ({ d, m: origin && d.position ? meters(d.position, origin) : null }));
  const ready = withDistance
    .filter((x) => x.d.shift.state === "AVAILABLE")
    .sort((a, b) => (a.m ?? Infinity) - (b.m ?? Infinity));
  const later = withDistance.filter((x) => x.d.shift.state !== "AVAILABLE");
  const [picked, setPicked] = useState<string>(ready[0]?.d.id ?? later[0]?.d.id ?? "");

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const pickedName = drivers.find((d) => d.id === picked)?.displayName;

  async function confirm() {
    if (!picked || busy) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/ops/fleet/deliveries/${encodeURIComponent(delivery.id)}/assignment`, {
        method: "PATCH",
        body: JSON.stringify({ driverId: picked }),
      });
      onDone(`Asignaste el pedido #${delivery.orderNumber} a ${pickedName}.`);
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }

  const option = ({ d, m }: { d: Driver; m: number | null }) => (
    <label key={d.id} className={`${s.option} ${picked === d.id ? s.optionOn : ""}`}>
      <input type="radio" name="fleet-driver" value={d.id} checked={picked === d.id} onChange={() => setPicked(d.id)} disabled={busy} />
      <span className={s.optionText}>
        <strong>{d.displayName}</strong>
        <span>{d.shift.state === "AVAILABLE" ? (m !== null ? distanceText(m) : "Sin ubicación todavía") : STATE_LABEL[d.shift.state]}</span>
      </span>
    </label>
  );

  return (
    <dialog ref={ref} className={s.dialog} aria-labelledby="fleet-assign-title" onClose={onClose} onCancel={(e) => { if (busy) e.preventDefault(); }}>
      <h2 id="fleet-assign-title">Asignar el pedido #{delivery.orderNumber}</h2>
      <p className={s.dialogHelp}>Sale de {baseName}. Primero ves a quien está disponible más cerca.</p>
      {error && <p role="alert" className={s.error}>{error}</p>}
      {drivers.length === 0 ? (
        <p className={s.dialogHelp}>No hay repartidores libres en {baseName}.</p>
      ) : (
        <div className={s.options} role="radiogroup" aria-label="Repartidor">
          {ready.length > 0 && <p className={s.group}>Disponibles</p>}
          {ready.map(option)}
          {later.length > 0 && <p className={s.group}>Fuera de turno o en pausa: lo verá al abrir su app</p>}
          {later.map(option)}
        </div>
      )}
      <div className={s.actions}>
        <button type="button" className={s.secondary} disabled={busy} onClick={() => ref.current?.close()}>Cancelar</button>
        <button type="button" className={s.primary} disabled={busy || !picked} aria-busy={busy} onClick={() => void confirm()}>
          {busy ? "Asignando…" : pickedName ? `Asignar a ${pickedName}` : "Asignar"}
        </button>
      </div>
    </dialog>
  );
}
