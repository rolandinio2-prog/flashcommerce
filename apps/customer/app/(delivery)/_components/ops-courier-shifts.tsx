"use client";
import { useEffect, useState } from "react";

import { apiRequest } from "../../../lib/flash-api";
import s from "./ops-courier-shifts.module.css";

type ShiftState = "AVAILABLE" | "ON_DELIVERY" | "PAUSED" | "OFF";

type Driver = {
  id: string;
  displayName: string;
  shift?: {
    state: ShiftState;
    inShift: boolean;
    startedAt: string | null;
    pausedAt: string | null;
    orderNumber: string | null;
    lastEndReason: string | null;
    lastEndedAt: string | null;
  };
};

type Waiting = { id: string; order: { orderNumber: string } };

const STATE_LABEL: Record<ShiftState, string> = {
  AVAILABLE: "Disponible",
  ON_DELIVERY: "En entrega",
  PAUSED: "En pausa",
  OFF: "Fuera de turno",
};

const hm = (iso: string) =>
  new Date(iso).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit", hour12: false });

function detail(d: Driver) {
  const sh = d.shift;
  if (!sh) return "";
  if (sh.state === "ON_DELIVERY") return sh.orderNumber ? `Lleva el pedido #${sh.orderNumber}` : "Está entregando un pedido de otra flota";
  if (sh.state === "AVAILABLE" && sh.startedAt) return `En turno desde las ${hm(sh.startedAt)}`;
  if (sh.state === "PAUSED" && sh.pausedAt) return `En pausa desde las ${hm(sh.pausedAt)}`;
  if (sh.lastEndReason === "NO_SIGNAL") return "Turno cerrado: sin ubicación durante 15 minutos";
  if (sh.lastEndedAt) return `Terminó su turno a las ${hm(sh.lastEndedAt)}`;
  return "No empezó turno hoy";
}

function message(e: unknown) {
  return e instanceof Error && e.message ? e.message : "No pudimos completar la acción. Inténtalo otra vez.";
}

/**
 * FastPay Envíos E2 in Ops › Envíos (Pencil P9w0Sw «nadie en turno», i1nAy «repartidores en turno»): who is in
 * shift, and a manual assignment when nobody is available. Auto-dispatch only offers deliveries to «Disponible».
 */
export default function OpsCourierShifts({ canAssign }: { canAssign: boolean }) {
  const [drivers, setDrivers] = useState<Driver[] | null>(null);
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [assigning, setAssigning] = useState(false);
  const [deliveryId, setDeliveryId] = useState("");
  const [driverId, setDriverId] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");

  useEffect(() => {
    let alive = true;
    const read = () =>
      Promise.all([
        apiRequest<{ drivers: Driver[] }>("/api/v1/ops/delivery-drivers"),
        apiRequest<{ deliveries: Waiting[] }>("/api/v1/ops/deliveries?status=WAITING_ASSIGNMENT"),
      ]).then(
        ([d, w]) => {
          if (!alive) return;
          setDrivers(d.drivers);
          setWaiting(w.deliveries);
          setError(null);
        },
        (e: unknown) => {
          if (alive) setError(message(e));
        },
      );
    void read();
    const timer = window.setInterval(() => void read(), 20_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [revision]);

  if (!drivers) return error ? <p role="alert" className={s.error}>{error}</p> : null;

  const anyAvailable = drivers.some((d) => d.shift?.state === "AVAILABLE");
  const assignable = drivers.filter((d) => d.shift?.state !== "ON_DELIVERY");
  const first = waiting[0];
  const pickedDelivery = deliveryId || first?.id || "";
  const pickedDriver = driverId || assignable[0]?.id || "";

  async function assign(event: React.FormEvent) {
    event.preventDefault();
    if (!pickedDelivery || !pickedDriver || busy) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/ops/deliveries/${encodeURIComponent(pickedDelivery)}/assignment`, {
        method: "PATCH",
        body: JSON.stringify({ driverId: pickedDriver }),
      });
      const order = waiting.find((w) => w.id === pickedDelivery)?.order.orderNumber;
      const name = drivers?.find((d) => d.id === pickedDriver)?.displayName;
      setDone(`Asignaste el pedido #${order} a ${name}.`);
      setAssigning(false);
      setDeliveryId("");
      setDriverId("");
      setRevision((v) => v + 1);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={s.wrap}>
      {done && <p role="status" className={s.done}>{done}</p>}
      {error && <p role="alert" className={s.error}>{error}</p>}
      {first && !anyAvailable && (
        <div className={s.alert} role="status">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM17 8l5 5M22 8l-5 5" /></svg>
          <div className={s.alertText}>
            <strong>Nadie de tu flota está en turno</strong>
            <p>
              {waiting.length === 1 ? `El pedido #${first.order.orderNumber} espera repartidor.` : `${waiting.length} pedidos esperan repartidor.`}{" "}
              {canAssign && assignable.length > 0
                ? `${waiting.length === 1 ? "Asígnalo" : "Asígnalos"} a mano a un repartidor activo o pide a alguien que empiece su turno.`
                : "Pide a alguien que empiece su turno."}
            </p>
          </div>
          {canAssign && assignable.length > 0 && !assigning && (
            <button type="button" className={s.primary} onClick={() => { setDone(""); setAssigning(true); }}>
              Asignar repartidor
            </button>
          )}
        </div>
      )}
      {assigning && first && (
        <form className={s.assign} onSubmit={assign}>
          <label>
            <span>Pedido</span>
            <select value={pickedDelivery} onChange={(e) => setDeliveryId(e.target.value)} disabled={busy}>
              {waiting.map((w) => <option key={w.id} value={w.id}>#{w.order.orderNumber}</option>)}
            </select>
          </label>
          <label>
            <span>Repartidor</span>
            <select value={pickedDriver} onChange={(e) => setDriverId(e.target.value)} disabled={busy}>
              {assignable.map((d) => <option key={d.id} value={d.id}>{d.displayName}, {STATE_LABEL[d.shift?.state ?? "OFF"].toLowerCase()}</option>)}
            </select>
          </label>
          <div className={s.assignActions}>
            <button type="submit" className={s.primary} disabled={busy} aria-busy={busy}>{busy ? "Asignando…" : "Asignar"}</button>
            <button type="button" className={s.secondary} disabled={busy} onClick={() => setAssigning(false)}>Cancelar</button>
          </div>
        </form>
      )}
      <section className={s.card} aria-labelledby="ops-shift-title">
        <div className={s.cardHead}>
          <h2 id="ops-shift-title">Repartidores</h2>
          <p>Solo quien está en turno y disponible recibe envíos nuevos. Fuera de turno, la flota no ve su ubicación.</p>
        </div>
        {drivers.length === 0 ? (
          <p className={s.empty}>Todavía no tienes repartidores en esta sucursal.</p>
        ) : (
          <ul className={s.rows}>
            {drivers.map((d) => {
              const state = d.shift?.state ?? "OFF";
              return (
                <li key={d.id} className={s.row}>
                  <strong className={s.name}>{d.displayName}</strong>
                  <span className={`${s.chip} ${state === "AVAILABLE" ? s.chipOk : state === "OFF" ? s.chipOff : ""}`}>{STATE_LABEL[state]}</span>
                  <span className={s.detail}>{detail(d)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
