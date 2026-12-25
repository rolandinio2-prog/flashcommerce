"use client";
import { useEffect, useState } from "react";

import { apiRequest } from "@/lib/flash-api";
import { formatMoney } from "@/lib/money";
import s from "./admin-fleet.module.css";

type FleetAdmin = {
  profile: { listed: boolean; base: { id: string; name: string | null } };
  tariff: { code: string; name: string; fee: number; etaMin: number; etaMax: number }[];
  requests: { id: string; store: string; branch: string; requestedAt: string }[];
  clients: { id: string; store: string; branch: string; monthDeliveries: number; tariffAccepted: boolean }[];
};

const BASE = "/api/v1/staff/fleet-contracts";
const message = (e: unknown) => (e instanceof Error && e.message ? e.message : "No pudimos completar la acción. Inténtalo otra vez.");
const hm = (iso: string) => new Date(iso).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit", hour12: false });
function when(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return `hoy a las ${hm(iso)}`;
  if (d.toDateString() === yesterday.toDateString()) return "ayer";
  return `el ${d.toLocaleDateString("es-BO", { day: "numeric", month: "long" })}`;
}

/**
 * E4 fleet side (Pencil fastpay-web V6: l3t55 «tiendas que te contratan»): requests to accept or reject,
 * clients, the directory switch and the tariff (the zones of the base).
 */
export default function AdminFleetClients({ onEditZones }: { onEditZones: () => void }) {
  const [data, setData] = useState<FleetAdmin | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let alive = true;
    apiRequest<FleetAdmin>(`${BASE}/fleet`).then(
      (r) => { if (alive) setData(r); },
      (e: unknown) => { if (alive) setError(message(e)); },
    );
    return () => { alive = false; };
  }, [revision]);

  async function run(fn: () => Promise<unknown>, done: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
      setNotice(done);
      setRevision((v) => v + 1);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  if (!data) return error ? <p role="alert" className={s.bad}>{error}</p> : <p role="status" className={s.muted}>Cargando…</p>;

  const respond = (id: string, store: string, accept: boolean) =>
    run(() => apiRequest(`${BASE}/fleet/${encodeURIComponent(id)}/${accept ? "accept" : "reject"}`, { method: "POST", body: "{}" }),
      accept ? `Ahora llevas los envíos de ${store}.` : `Rechazaste la solicitud de ${store}.`);

  return (
    <div className={s.grid}>
      <section className={s.card} aria-labelledby="fleet-clients-title">
        <div>
          <h2 id="fleet-clients-title" className={s.panelTitle}>Tiendas que te contratan</h2>
          <p className={s.help}>Sus envíos entran a tu despacho cuando sus propios repartidores no los toman. Cobras tu tarifa por zona.</p>
        </div>
        {error && <p role="alert" className={s.bad}>{error}</p>}
        {notice && <p role="status" className={s.ok}>{notice}</p>}
        <div>
          <h3 className={s.subTitle}>Solicitudes nuevas</h3>
          {data.requests.length === 0 ? (
            <p className={s.muted}>No tienes solicitudes nuevas.</p>
          ) : (
            <ul className={s.rows}>
              {data.requests.map((r) => (
                <li key={r.id} className={s.requestRow}>
                  <span className={s.grow}>
                    <strong className={s.name}>{r.store}</strong>
                    <span className={s.help}>{r.branch}. Aceptó tu tarifa {when(r.requestedAt)}</span>
                  </span>
                  <button type="button" className={s.btn} disabled={busy} aria-busy={busy} onClick={() => void respond(r.id, r.store, false)}>Rechazar</button>
                  <button type="button" className={s.btnPrimary} disabled={busy} aria-busy={busy} onClick={() => void respond(r.id, r.store, true)}>Aceptar</button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3 className={s.subTitle}>Clientes</h3>
          {data.clients.length === 0 ? (
            <p className={s.muted}>Todavía no tienes tiendas clientes.</p>
          ) : (
            <ul className={s.rows}>
              {data.clients.map((c) => (
                <li key={c.id} className={s.clientRow}>
                  <span className={s.grow}>
                    <strong className={s.name}>{c.store}</strong>
                    <span className={s.help}>{c.branch}</span>
                  </span>
                  <span className={s.help}>{c.monthDeliveries === 0 ? "Sin envíos todavía" : `${c.monthDeliveries} ${c.monthDeliveries === 1 ? "envío" : "envíos"} este mes`}</span>
                  <span className={`${s.chip} ${c.tariffAccepted ? s.chipOk : ""}`}>{c.tariffAccepted ? "Activo" : "Tarifa nueva sin aceptar"}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className={s.panel} aria-labelledby="fleet-directory-title">
        <button
          type="button" role="switch" aria-checked={data.profile.listed} disabled={busy || data.tariff.length === 0}
          className={s.switchRow}
          onClick={() => void run(() => apiRequest(`${BASE}/fleet/profile`, { method: "PUT", body: JSON.stringify({ listed: !data.profile.listed }) }),
            data.profile.listed ? "Ya no apareces en el directorio." : "Ahora apareces en el directorio.")}
        >
          <span className={s.grow}>
            <strong id="fleet-directory-title" className={s.name}>Aparecer en el directorio</strong>
            <span className={s.help}>
              {data.tariff.length === 0 ? "Primero crea tus zonas de envío: son tu tarifa." : "Las tiendas de tu ciudad te encuentran y te mandan solicitudes."}
            </span>
          </span>
          <span className={`${s.switch} ${data.profile.listed ? s.switchOn : ""}`} aria-hidden="true" />
        </button>
        <div>
          <h3 className={s.subTitle}>Tu tarifa</h3>
          <p className={s.help}>Es la de tus zonas de envío{data.profile.base.name ? `, medida desde ${data.profile.base.name}` : ""}. Si la cambias, cada tienda tiene que aceptarla de nuevo.</p>
        </div>
        {data.tariff.length > 0 && (
          <ul className={s.tariffList}>
            {data.tariff.map((z) => <li key={z.code}>{z.name}: {formatMoney(z.fee)}</li>)}
          </ul>
        )}
        <button type="button" className={s.btn} onClick={onEditZones}>Editar zonas y tarifa</button>
      </section>
    </div>
  );
}
