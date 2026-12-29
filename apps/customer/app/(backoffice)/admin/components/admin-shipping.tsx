"use client";

import { useEffect, useState } from "react";
import {
  FlashApiError,
  getShippingSettings,
  saveShippingSettings,
  type ShippingSettings,
} from "../../../../lib/flash-api";
import { formatMoney } from "../../../../lib/money";
import s from "./admin.module.css";

type Row = { code: string; name: string; price: string; eta: string; enabled: boolean };

function message(cause: unknown, fallback: string) {
  if (cause instanceof FlashApiError) {
    if ([401, 403].includes(cause.status)) return "La sesión venció o no tienes permiso. Inicia sesión como administrador.";
    if ([400, 409].includes(cause.status) && cause.message) return cause.message;
  }
  return fallback;
}

const rowsOf = (v: ShippingSettings): Row[] =>
  v.cities.map((c) => ({ code: c.code, name: c.name, price: c.price === null ? "" : String(c.price), eta: c.eta ?? "", enabled: c.enabled }));

/**
 * Design V5 `Administración, envíos a otras ciudades` (q6Z2u): switch shipping by courier on, set a price
 * and a delivery time per city, turn off the cities the shop does not serve, and say how it dispatches.
 */
export default function AdminShipping() {
  const [data, setData] = useState<ShippingSettings | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [carrier, setCarrier] = useState("");
  const [dispatchEta, setDispatchEta] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [bulk, setBulk] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    getShippingSettings(controller.signal)
      .then((v) => { setData(v); setRows(rowsOf(v)); setEnabled(v.enabled); setCarrier(v.carrier ?? ""); setDispatchEta(v.dispatchEta ?? ""); })
      .catch((cause) => { if (!controller.signal.aborted) setError(message(cause, "No pudimos cargar los envíos. Vuelve a cargar la página.")); });
    return () => controller.abort();
  }, []);

  const set = (code: string, patch: Partial<Row>) => {
    setRows((rs) => rs.map((r) => (r.code === code ? { ...r, ...patch } : r)));
    setNotice("");
  };

  async function save(nextEnabled = enabled) {
    if (busy) return;
    const cities: { code: string; price: number; eta: string; enabled: boolean }[] = [];
    for (const r of rows) {
      if (!r.enabled && r.price.trim() === "" && r.eta.trim() === "") continue;
      const price = Number(r.price.replace(",", "."));
      if (r.price.trim() === "" || !(price >= 0)) { setError(`Escribe el precio del envío a ${r.name} en Bs.`); return; }
      if (!r.eta.trim()) { setError(`Escribe en cuánto llega a ${r.name}, por ejemplo 1 a 2 días.`); return; }
      cities.push({ code: r.code, price, eta: r.eta.trim(), enabled: r.enabled });
    }
    setBusy(true); setError(""); setNotice("");
    try {
      const v = await saveShippingSettings({ enabled: nextEnabled, carrier: carrier.trim() || null, dispatchEta: dispatchEta.trim() || null, cities });
      setData(v); setRows(rowsOf(v)); setEnabled(v.enabled);
      setNotice("Envíos guardados.");
    } catch (cause) {
      setError(message(cause, "No se guardó. Revisa tu conexión y vuelve a intentar."));
    } finally {
      setBusy(false);
    }
  }

  if (!data) return (
    <section className={s.card}>
      {error ? <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p> : <p role="status" className={s.help}>Cargando envíos…</p>}
    </section>
  );

  const active = rows.filter((r) => r.enabled);
  const off = rows.filter((r) => !r.enabled && r.price.trim() !== "");
  const preview = active.filter((r) => r.price.trim() !== "" && r.eta.trim() !== "");

  return (
    <div className={`${s.grid} ${s.gridDelivery}`}>
      <section className={s.card} aria-labelledby="shipping-title">
        <div className={s.cardHead}>
          <h2 id="shipping-title" className={s.cardTitle}>Envío a otras ciudades</h2>
          <p className={s.help}>Tus clientes de otras ciudades ven «Otra ciudad» al pedir. Pagan todo con QR antes de que despaches, y recogen en la oficina de la empresa de encomiendas con su carnet.</p>
        </div>

        <button type="button" role="switch" aria-checked={enabled} className={`${s.deliveryToggle} ${enabled ? s.deliveryToggleOn : ""}`} disabled={busy}
          onClick={() => void save(!enabled)}>
          <span className={s.grow}>
            <strong className={s.itemName}>Enviar a otras ciudades</strong>
            <span className={s.help}>{enabled ? `Encendido. ${active.length === 1 ? "1 ciudad activa" : `${active.length} ciudades activas`}.` : "Apagado. Tus clientes no ven «Otra ciudad»."}</span>
          </span>
          <span className={`${s.switch} ${enabled ? s.switchOn : ""}`} aria-hidden="true" />
        </button>

        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
        {notice && <p role="status" className={`${s.notice} ${s.ok}`}>{notice}</p>}

        <div>
          <h3 className={`${s.itemName} ${s.subTitle}`}>Ciudades y precios</h3>
          <p className={s.help}>El precio es lo que cobras por el envío. Apaga las ciudades a las que no envías.</p>
        </div>

        {/* Design V5 UX v2 «Administración, envíos a otras ciudades v2» (MPSBX): one price for every active city. */}
        <div className={s.bulkBar}>
          <label htmlFor="ship-bulk" className={s.itemName}>¿Mismo precio para todas?</label>
          <input id="ship-bulk" className={s.input} style={{ width: 96 }} inputMode="decimal" placeholder="Bs 25" value={bulk} disabled={busy}
            onChange={(e) => setBulk(e.target.value)} />
          <button type="button" className={s.btn} disabled={busy || !(Number(bulk.replace(",", ".")) >= 0) || bulk.trim() === ""}
            onClick={() => { setRows((rs) => rs.map((r) => (r.enabled ? { ...r, price: bulk.trim() } : r))); setNotice(""); }}>
            Aplicar a las activas
          </button>
        </div>

        <div className={`${s.tableWrap} ${s.phoneCards}`}>
          <table className={s.table}>
            <thead><tr><th>Ciudad</th><th>Envío (Bs)</th><th>Llega en</th><th>Activa</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.code} className={r.enabled ? "" : s.itemMuted}>
                  <td className={s.itemName}>{r.name}</td>
                  <td data-label="Envío (Bs)"><input className={s.input} style={{ width: 96 }} inputMode="decimal" value={r.price} disabled={busy}
                    aria-label={`Precio del envío a ${r.name}, en Bs`} onChange={(e) => set(r.code, { price: e.target.value })} /></td>
                  <td data-label="Llega en"><input className={s.input} style={{ width: 140 }} value={r.eta} disabled={busy} maxLength={40}
                    aria-label={`En cuánto llega a ${r.name}`} onChange={(e) => set(r.code, { eta: e.target.value })} /></td>
                  <td data-label="Activa">
                    {/* The whole cell is the touch target (44 px), the switch inside is 26 px tall. */}
                    <button type="button" role="switch" aria-checked={r.enabled} className={s.switchCell} disabled={busy}
                      aria-label={`${r.name}: ${r.enabled ? "activa" : "apagada"}`} onClick={() => set(r.code, { enabled: !r.enabled })}>
                      <span className={`${s.switch} ${r.enabled ? s.switchOn : ""}`} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {off.length > 0 && (
          <p className={s.help}>{off.map((r) => r.name).join(" y ")} {off.length > 1 ? "están apagadas" : "está apagada"}: los clientes de {off.map((r) => r.name).join(" y ")} no ven «Otra ciudad».</p>
        )}
        <div className={s.end}>
          <button type="button" className={s.btnPrimary} disabled={busy} onClick={() => void save()}>{busy ? "Guardando…" : "Guardar ciudades"}</button>
        </div>
      </section>

      <div className={s.shipSide}>
      <section className={s.card} aria-labelledby="ship-preview-title">
        <div className={s.cardHead}>
          <h2 id="ship-preview-title" className={s.cardTitle}>Así lo ven tus clientes</h2>
          <p className={s.help}>Al elegir «Otra ciudad» en el checkout.</p>
        </div>
        {enabled && preview.length > 0 ? (
          <ul className={s.shipPreview} aria-label="¿A qué ciudad lo enviamos?">
            <li className={s.help}><strong>¿A qué ciudad lo enviamos?</strong></li>
            {preview.slice(0, 3).map((r) => (
              <li key={r.code}><span><strong>{r.name}</strong><small>Llega en {r.eta.trim()}</small></span><strong className={s.tabular}>{formatMoney(Number(r.price.replace(",", ".")), "BOB")}</strong></li>
            ))}
            {preview.length > 3 && <li className={s.help}>Ver {preview.length - 3} {preview.length - 3 === 1 ? "ciudad" : "ciudades"} más</li>}
          </ul>
        ) : (
          <p className={s.help}>{enabled ? "Pon precio y plazo a una ciudad para que aparezca." : "Enciende «Enviar a otras ciudades» para que tus clientes vean esta opción."}</p>
        )}
      </section>
      <form noValidate className={s.card} aria-labelledby="dispatch-title" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className={s.cardHead}>
          <h2 id="dispatch-title" className={s.cardTitle}>Cómo despachas</h2>
          <p className={s.help}>Lo ven tus clientes al elegir su ciudad y en el seguimiento.</p>
        </div>
        <label className={s.label}>Empresa que usas
          <input className={s.input} value={carrier} onChange={(e) => setCarrier(e.target.value)} disabled={busy} maxLength={60} placeholder="Ej.: Trans Copacabana" />
          <span className={s.help}>Puedes cambiarla en cada envío.</span>
        </label>
        <label className={s.label}>Despachas en
          <input className={s.input} value={dispatchEta} onChange={(e) => setDispatchEta(e.target.value)} disabled={busy} maxLength={40} placeholder="Ej.: 24 a 48 horas" />
          <span className={s.help}>Desde que la clienta paga.</span>
        </label>
        <div className={s.end}>
          <button type="submit" className={s.btnPrimary} disabled={busy}>{busy ? "Guardando…" : "Guardar"}</button>
        </div>
      </form>
      </div>
    </div>
  );
}
