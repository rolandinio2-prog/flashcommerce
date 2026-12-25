"use client";

import AdminFleetContract from "./admin-fleet-contract";
import { useEffect, useRef, useState } from "react";
import {
  FlashApiError,
  createStaffDeliveryZone,
  deleteStaffDeliveryZone,
  getSellerPlan,
  getStaffDeliveryZones,
  setStaffDeliveryEnabled,
  updateStaffDeliveryZone,
  type StaffDeliveryZone,
  type StaffDeliveryZoneInput,
  type StaffDeliveryZones,
} from "../../../../lib/flash-api";
import { formatMoney } from "../../../../lib/money";
import { RowMenu } from "./admin-catalog-setup";
import s from "./admin.module.css";

type Form = { id: string | null; custom: boolean; name: string; radiusKm: string; fee: string; minimumOrder: string; etaMin: string; etaMax: string };
const EMPTY: Form = { id: null, custom: false, name: "", radiusKm: "", fee: "", minimumOrder: "", etaMin: "", etaMax: "" };
const bs = (v: number) => formatMoney(v, "BOB");
const km = (v: number) => `${String(v).replace(".", ",")} km`;

function message(cause: unknown, fallback: string) {
  if (cause instanceof FlashApiError) {
    if ([401, 403].includes(cause.status)) return "La sesión venció o no tienes permiso. Inicia sesión como administrador.";
    if ([400, 409].includes(cause.status) && cause.message) return cause.message;
  }
  return fallback;
}

/** Form text to the API body; null with the reason when something is missing or out of range. */
type FieldError = { field: keyof Form | null; text: string; detail?: string };
function toInput(f: Form, active: boolean): { input: StaffDeliveryZoneInput } | { error: FieldError } {
  const num = (v: string) => (v.trim() === "" ? NaN : Number(v.replace(",", ".")));
  const name = f.name.trim();
  if (name.length < 2) return { error: { field: "name", text: "Escribe un nombre para la zona." } };
  const radiusKm = f.custom ? null : num(f.radiusKm);
  if (radiusKm !== null && !(radiusKm >= 0.5 && radiusKm <= 30)) return { error: { field: "radiusKm", text: "El radio va de 0,5 a 30 km." } };
  const fee = num(f.fee), minimumOrder = num(f.minimumOrder), etaMin = num(f.etaMin), etaMax = num(f.etaMax);
  if (!(fee >= 0)) return { error: { field: "fee", text: "Escribe la tarifa en Bs (0 si no cobras)." } };
  if (!(minimumOrder >= 0)) return { error: { field: "minimumOrder", text: "Escribe el pedido mínimo en Bs (0 si no pides mínimo)." } };
  if (!Number.isInteger(etaMin) || etaMin < 1) return { error: { field: "etaMin", text: "Escribe el tiempo en minutos enteros." } };
  if (!Number.isInteger(etaMax)) return { error: { field: "etaMax", text: "Escribe el tiempo en minutos enteros." } };
  if (etaMax <= etaMin) return { error: { field: "etaMax", text: "No se guardó la zona: el tiempo «hasta» debe ser mayor que «desde». Corrígelo y vuelve a guardar.", detail: `Debe ser mayor que ${etaMin}.` } };
  return { input: { name, radiusKm, fee, minimumOrder, etaMin, etaMax, active } };
}

const asInput = (z: StaffDeliveryZone): StaffDeliveryZoneInput =>
  ({ name: z.name, radiusKm: z.radiusKm, fee: z.fee, minimumOrder: z.minimumOrder, etaMin: z.etaMin, etaMax: z.etaMax, active: z.active });

/** Design W5 «Hasta dónde llegas»: the radius zones drawn to scale around the branch (not a street map). */
function ZoneMap({ zones }: { zones: StaffDeliveryZone[] }) {
  const circles = zones.filter((z) => z.radiusKm !== null).sort((a, b) => b.radiusKm! - a.radiusKm!);
  const max = Math.max(1, ...circles.map((z) => z.radiusKm!));
  const scale = 130 / max;
  return (
    <figure className={s.zoneMap} aria-label="Alcance de las zonas alrededor de la sucursal">
      <svg viewBox="0 0 412 300" role="img" aria-hidden="true">
        {[140, 230].map((y) => <rect key={y} x="0" y={y} width="412" height="10" className={s.zoneStreet} />)}
        {[90, 200, 330].map((x) => <rect key={x} x={x} y="0" width="10" height="300" className={s.zoneStreet} />)}
        {circles.map((z) => (
          <circle key={z.id} cx="206" cy="150" r={z.radiusKm! * scale} className={z.active ? s.zoneOn : s.zoneOff} />
        ))}
        <rect x="188" y="132" width="36" height="36" rx="12" className={s.zonePin} />
        <path d="M197 146h18M198 146l2-5h12l2 5v12h-16z" className={s.zonePinIcon} strokeWidth="2" strokeLinejoin="round" />
      </svg>
      {circles.length > 0 && (
        <ul className={s.zoneLegend}>
          {circles.slice().reverse().map((z) => (
            <li key={z.id}><span className={`${s.zoneDot} ${z.active ? s.zoneDotOn : ""}`} aria-hidden="true" />{z.name} {km(z.radiusKm!)}{z.active ? "" : " (apagada)"}</li>
          ))}
        </ul>
      )}
    </figure>
  );
}

/** W5 Administración › Delivery: switch the branch's delivery on and keep its zones. */
export default function AdminDeliveryZones({ onOpenLocation, onOpenPlan }: { onOpenLocation: () => void; onOpenPlan?: () => void }) {
  const [data, setData] = useState<StaffDeliveryZones | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState<FieldError | null>(null);
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState<Form>(EMPTY);
  const [reload, setReload] = useState(0);
  const nameInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    getStaffDeliveryZones(controller.signal)
      .then((v) => { setData(v); setError(""); })
      .catch((cause) => { if (!controller.signal.aborted) setError(message(cause, "No pudimos cargar el delivery. Vuelve a cargar.")); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [reload]);

  async function run(action: () => Promise<StaffDeliveryZones>, done: string, onForm = false) {
    if (busy) return false;
    setBusy(true); setError(""); setFormError(null); setNotice("");
    try {
      setData(await action());
      setNotice(done);
      return true;
    } catch (cause) {
      const text = message(cause, "No se guardó. Revisa tu conexión y vuelve a intentar.");
      if (onForm) setFormError({ field: null, text }); else setError(text);
      return false;
    } finally {
      setBusy(false);
    }
  }

  function edit(z: StaffDeliveryZone | null) {
    setFormError(null); setNotice("");
    setForm(z ? { id: z.id, custom: z.radiusKm === null, name: z.name, radiusKm: z.radiusKm === null ? "" : String(z.radiusKm), fee: String(z.fee), minimumOrder: String(z.minimumOrder), etaMin: String(z.etaMin), etaMax: String(z.etaMax) } : EMPTY);
    requestAnimationFrame(() => nameInput.current?.focus());
  }

  async function save() {
    const current = form.id ? data?.zones.find((z) => z.id === form.id) : null;
    const parsed = toInput(form, current ? current.active : true);
    if ("error" in parsed) { setFormError(parsed.error); return; }
    const ok = await run(
      () => (form.id ? updateStaffDeliveryZone(form.id, parsed.input) : createStaffDeliveryZone(parsed.input)),
      form.id ? "Zona guardada." : "Zona creada.",
      true,
    );
    if (ok) setForm(EMPTY);
  }

  // V6: what the FastPay drivers add to the month: the cheapest plan that brings them, from Mi plan.
  const [driversPrice, setDriversPrice] = useState<number | null>(null);
  const storeOnly = data?.platformDelivery === false;
  useEffect(() => {
    if (!storeOnly) return;
    const ctrl = new AbortController();
    getSellerPlan(ctrl.signal).then((p) => {
      const now = p.plans.find((x) => x.code === p.planCode);
      const prices = p.plans.filter((x) => x.products?.includes("DELIVERY")).map((x) => x.monthlyPrice);
      const more = now && prices.length ? Math.min(...prices) - now.monthlyPrice : 0;
      setDriversPrice(more > 0 ? more : null);
    }, () => undefined);
    return () => ctrl.abort();
  }, [storeOnly]);

  if (loading) return <section className={s.card}><p role="status" className={s.help}>Cargando delivery…</p></section>;
  if (!data) return (
    <section className={s.card}>
      <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>
      <div><button type="button" className={s.btn} onClick={() => { setLoading(true); setReload((v) => v + 1); }}>Volver a cargar</button></div>
    </section>
  );

  const hasLocation = data.origin !== null;
  const activeZones = data.zones.filter((z) => z.active).length;
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => { setForm((f) => ({ ...f, [k]: e.target.value })); setFormError(null); };
  const fieldError = (k: keyof Form) => (formError?.field === k ? formError.detail ?? formError.text : null);
  const field = (k: keyof Form, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => {
    const err = fieldError(k);
    return (
      <label className={s.label}>{label}
        <input className={s.input} value={form[k] as string} onChange={set(k)} disabled={busy} inputMode="decimal"
          aria-invalid={err ? true : undefined} aria-describedby={err ? `zone-${k}-error` : undefined} {...props} />
        {err && <span id={`zone-${k}-error`} className={s.fieldError}>{err}</span>}
      </label>
    );
  };
  const switchOn = data.deliveryEnabled && hasLocation;
  const offZones = data.zones.filter((z) => !z.active && z.radiusKm !== null);
  const reach = Math.max(0, ...data.zones.filter((z) => z.active && z.radiusKm !== null).map((z) => z.radiusKm!));

  return (
    <div className={`${s.grid} ${s.gridDelivery}`}>
      <section className={s.card} aria-labelledby="delivery-title">
        <div className={s.cardHead}>
          <h2 id="delivery-title" className={s.cardTitle}>Delivery a domicilio</h2>
          <p className={s.help}>
            {data.platformDelivery === false
              ? "Tus clientes ven «Delivery» al confirmar el pedido cuando está encendido y hay al menos una zona activa. Pagan con QR antes de que despaches."
              : "Tus clientes ven «Delivery» al confirmar el pedido cuando está encendido y hay al menos una zona activa."}
          </p>
        </div>

        {/* Design V6 `Administración, delivery con tu propio delivery` (rvLBw): who carries the orders. */}
        <div className={s.carrierModes} role="group" aria-labelledby="carrier-title">
          <h3 id="carrier-title" className={s.itemName}>¿Quién lleva tus pedidos?</h3>
          {[...(data.platformDelivery === false
            ? [
                { key: "store", on: true, name: "Tu delivery", text: "Yango, PedidosYa o tus motos. Tú lo contratas y te quedas con el envío.", tag: "Incluido en tu plan" },
                { key: "fastpay", on: false, name: "Repartidores FastPay", text: `Te asignamos un repartidor y tu cliente lo sigue en el mapa. ${driversPrice === null ? "" : `${bs(driversPrice)} más al mes. `}Puedes seguir usando tu delivery.`, tag: null },
              ]
            : [
                { key: "fastpay", on: true, name: "Repartidores FastPay", text: "Te asignamos un repartidor y tu cliente lo sigue en el mapa.", tag: "Incluido en tu plan" },
                { key: "store", on: false, name: "Tu delivery", text: "Cuando no hay repartidores, envía un pedido con Yango, PedidosYa o tus motos desde Pedidos.", tag: "Por pedido" },
              ]
          ), { key: "fleet", on: false, name: "Una empresa de envíos", text: "Una empresa de tu ciudad lleva tus pedidos con su tarifa por zona. Tu cliente lo sigue en el mapa.", tag: "Sin costo extra" }].map((m) => (
            <div key={m.key} className={`${s.carrierMode} ${m.on ? s.carrierModeOn : ""}`}>
              <span className={`${s.carrierRadio} ${m.on ? s.carrierRadioOn : ""}`} aria-hidden="true" />
              <span className={s.grow}>
                <strong className={s.itemName}>{m.name}{m.on && <span className="sr-only"> (lo que usas ahora)</span>}</strong>
                <span className={s.help}>{m.text}</span>
              </span>
              {m.tag ? <span className={s.carrierTag}>{m.tag}</span>
                : onOpenPlan && <button type="button" className={s.btn} onClick={onOpenPlan}>Activar</button>}
            </div>
          ))}
          {/* E4: contract with a delivery company (Pencil NPuR9, PNv3f, E4Zot). */}
          <AdminFleetContract branchName="esta sucursal" />
        </div>

        <button
          type="button" role="switch" aria-checked={switchOn}
          className={`${s.deliveryToggle} ${switchOn ? s.deliveryToggleOn : ""}`}
          disabled={busy || (!hasLocation && !data.deliveryEnabled)}
          onClick={() => void run(() => setStaffDeliveryEnabled(!data.deliveryEnabled), data.deliveryEnabled ? "Delivery apagado." : "Delivery encendido.")}
        >
          <span className={s.grow}>
            <strong className={s.itemName}>Hacer envíos a domicilio</strong>
            <span className={s.help}>
              {!hasLocation ? "Apagado." : !data.deliveryEnabled ? "Apagado. Tus clientes no ven Delivery." : !activeZones ? "Encendido, pero los clientes todavía no ven Delivery." : data.originAddress ? `Encendido. Sale desde ${data.originAddress}.` : "Encendido."}
            </span>
          </span>
          <span className={`${s.switch} ${switchOn ? s.switchOn : ""}`} aria-hidden="true" />
        </button>

        {!hasLocation && (
          <div className={`${s.notice} ${s.row}`} style={{ background: "var(--fondo)" }}>
            <span className={s.grow}>Primero marca la ubicación de la sucursal: desde ahí se miden las zonas.</span>
            <button type="button" className={s.btn} onClick={onOpenLocation}>Ir a Ubicación</button>
          </div>
        )}
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
        {notice && <p role="status" className={`${s.notice} ${s.ok}`}>{notice}</p>}

        <div className={s.row}>
          <div className={s.grow}>
            <h3 className={s.itemName} style={{ fontSize: 16 }}>Zonas de envío</h3>
            <p className={s.help}>Cada zona es un radio alrededor de la sucursal. Si dos se cruzan, vale la más cercana.</p>
          </div>
          {data.zones.length > 0 && <button type="button" className={s.btn} disabled={busy || !hasLocation} onClick={() => edit(null)}>Nueva zona</button>}
        </div>

        {data.zones.length === 0 ? (
          <div className={s.emptyZones}>
            <p className={s.itemName} style={{ fontWeight: 400 }}>Crea al menos una zona para recibir pedidos con delivery.</p>
            <button type="button" className={s.btnPrimary} disabled={busy || !hasLocation} onClick={() => edit(null)}>Nueva zona</button>
          </div>
        ) : (
          <div className={s.tableWrap}>
            <table className={s.table}>
              <thead><tr><th>Zona</th><th>Radio</th><th>Tarifa</th><th>Mínimo</th><th>Tiempo</th><th>Activa</th><th><span className="sr-only">Acciones</span></th></tr></thead>
              <tbody>
                {data.zones.map((z) => (
                  <tr key={z.id} className={z.active ? "" : s.itemMuted}>
                    <td className={s.itemName}>{z.name}</td>
                    <td>{z.radiusKm === null ? "Área propia" : km(z.radiusKm)}</td>
                    <td>{bs(z.fee)}</td>
                    <td>{bs(z.minimumOrder)}</td>
                    <td>{z.etaMin}–{z.etaMax} min</td>
                    <td>
                      <button type="button" role="switch" aria-checked={z.active} className={s.switchCell} disabled={busy}
                        aria-label={`Zona ${z.name}: ${z.active ? "activa" : "apagada"}`}
                        onClick={() => void run(() => updateStaffDeliveryZone(z.id, { ...asInput(z), active: !z.active }), z.active ? `Zona ${z.name} apagada.` : `Zona ${z.name} activa.`)}>
                        <span className={`${s.switch} ${z.active ? s.switchOn : ""}`} aria-hidden="true" />
                      </button>
                    </td>
                    <td>
                      <div className={s.rowActions}>
                        <RowMenu label={`Más acciones de la zona ${z.name}`} items={[
                          { label: "Editar", icon: "pencil", disabled: busy, onSelect: () => edit(z) },
                          { label: "Eliminar", icon: "trash", danger: true, disabled: busy, onSelect: () => {
                            if (window.confirm(`¿Eliminar la zona ${z.name}? Los clientes de esa zona dejarán de ver Delivery.`))
                              void run(() => deleteStaffDeliveryZone(z.id), `Zona ${z.name} eliminada.`);
                          } },
                        ]} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {offZones.length > 0 && (
          <p className={s.help}>
            {offZones.map((z) => z.name).join(" y ")} {offZones.length > 1 ? "están apagadas" : "está apagada"}:{" "}
            {reach > 0 ? `los clientes a más de ${km(reach)} no ven Delivery.` : "los clientes no ven Delivery hasta que actives una zona."}
          </p>
        )}
      </section>

      <div className={s.grid}>
        <section className={s.card} aria-labelledby="delivery-map-title">
          <div className={s.cardHead}>
            <h2 id="delivery-map-title" className={s.cardTitle}>Hasta dónde llegas</h2>
            <p className={s.help}>Cada círculo es una zona. Las zonas sombreadas están activas.</p>
          </div>
          <ZoneMap zones={data.zones} />
        </section>

        {(
          <form noValidate className={s.card} aria-labelledby="zone-form-title" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <div className={s.cardHead}>
              <h2 id="zone-form-title" className={s.cardTitle}>{form.id ? `Editar ${data.zones.find((z) => z.id === form.id)?.name ?? "zona"}` : "Nueva zona"}</h2>
              <p className={s.help}>Se aplica a los pedidos nuevos. Los que ya están en camino no cambian.</p>
            </div>
            <label className={s.label}>Nombre
              <input ref={nameInput} className={s.input} value={form.name} onChange={set("name")} disabled={busy} maxLength={60} placeholder="Ej.: Cerca"
                aria-invalid={fieldError("name") ? true : undefined} aria-describedby={fieldError("name") ? "zone-name-error" : undefined} />
              {fieldError("name") && <span id="zone-name-error" className={s.fieldError}>{fieldError("name")}</span>}
            </label>
            <div className={s.formRow2}>
              {form.custom ? <p className={s.help}>Esta zona tiene un área propia: solo cambian sus montos y tiempos.</p> : field("radiusKm", "Radio (km)")}
              {field("fee", "Tarifa (Bs)")}
            </div>
            <div className={s.formRow3}>
              {field("minimumOrder", "Mínimo (Bs)")}
              {field("etaMin", "Desde (min)", { inputMode: "numeric" })}
              {field("etaMax", "Hasta (min)", { inputMode: "numeric" })}
            </div>
            {formError && <p role="alert" className={`${s.notice} ${s.bad}`}>{formError.text}</p>}
            <div className={s.end}>
              <button type="button" className={s.btn} disabled={busy} onClick={() => { setForm(EMPTY); setFormError(null); }}>Cancelar</button>
              <button type="submit" className={s.btnPrimary} disabled={busy || !hasLocation}>{busy ? "Guardando…" : "Guardar zona"}</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

