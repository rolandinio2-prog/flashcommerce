"use client";

import AdminFleetContract from "./admin-fleet-contract";
import { askConfirm } from "../../../_shared/confirm-dialog";
import { useEffect, useState } from "react";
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
import { NavIcon } from "../../ops/components/ops-strip";
import { AdminPanel } from "./admin-shell";
import a from "./admin-shell.module.css";
import d from "./admin-delivery.module.css";
import s from "./admin.module.css";

type Form = { id: string | null; custom: boolean; name: string; radiusKm: string; fee: string; minimumOrder: string; etaMin: string; etaMax: string };
const EMPTY: Form = { id: null, custom: false, name: "", radiusKm: "", fee: "", minimumOrder: "", etaMin: "", etaMax: "" };
const bs = (v: number) => formatMoney(v, "BOB");
const km = (v: number) => `${v} km`;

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
  if (radiusKm !== null && !(radiusKm >= 0.5 && radiusKm <= 30)) return { error: { field: "radiusKm", text: "El radio va de 0.5 a 30 km." } };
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

/** «Hasta dónde llegas» (dUsro): the radius zones drawn to scale around the branch (not a street map). */
function ZoneMap({ zones }: { zones: StaffDeliveryZone[] }) {
  const circles = zones.filter((z) => z.radiusKm !== null).sort((x, y) => y.radiusKm! - x.radiusKm!);
  const scale = 125 / Math.max(1, ...circles.map((z) => z.radiusKm!));
  return (
    <figure className={d.map}>
      <svg viewBox="0 0 320 290" role="img" aria-label={circles.length ? `Alcance desde la sucursal: ${circles.slice().reverse().map((z) => `${z.name}, ${km(z.radiusKm!)}${z.active ? "" : ", apagada"}`).join("; ")}.` : "Todavía no hay zonas."}>
        <rect width="320" height="290" className={d.land} />
        {[60, 226].map((y) => <rect key={y} y={y} width="320" height="10" className={d.street} />)}
        {[52, 252].map((x) => <rect key={x} x={x} width="10" height="290" className={d.street} />)}
        {circles.map((z) => <circle key={z.id} cx="160" cy="145" r={z.radiusKm! * scale} className={z.active ? s.zoneOn : s.zoneOff} />)}
        <rect x="142" y="127" width="36" height="36" rx="12" className={s.zonePin} />
        <path d="M151 141h18M152 141l2-5h12l2 5v12h-16z" className={s.zonePinIcon} strokeWidth="2" strokeLinejoin="round" />
      </svg>
      {circles.length > 0 && <ul className={s.zoneLegend}>{circles.slice().reverse().map((z) => <li key={z.id}><span className={`${s.zoneDot} ${z.active ? s.zoneDotOn : ""}`} aria-hidden="true" />{z.name}, {km(z.radiusKm!)}</li>)}</ul>}
    </figure>
  );
}

/** T8 «Envíos, En tu ciudad» (dUsro): switch the branch's delivery on and keep its zones. */
export default function AdminDeliveryZones({ onOpenLocation, onOpenPlan }: { onOpenLocation: () => void; onOpenPlan?: () => void }) {
  const [data, setData] = useState<StaffDeliveryZones | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState<FieldError | null>(null);
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  // The directory of delivery companies opens from its card; a contract is always in sight.
  const [companies, setCompanies] = useState(false);
  const [hasContract, setHasContract] = useState(false);
  const [reload, setReload] = useState(0);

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
  }

  async function save() {
    if (!form) return;
    const current = form.id ? data?.zones.find((z) => z.id === form.id) : null;
    const parsed = toInput(form, current ? current.active : true);
    if ("error" in parsed) { setFormError(parsed.error); return; }
    const ok = await run(
      () => (form.id ? updateStaffDeliveryZone(form.id, parsed.input) : createStaffDeliveryZone(parsed.input)),
      form.id ? "Zona guardada." : "Zona creada.",
      true,
    );
    if (ok) setForm(null);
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
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => { setForm((f) => f && { ...f, [k]: e.target.value }); setFormError(null); };
  const fieldError = (k: keyof Form) => (formError?.field === k ? formError.detail ?? formError.text : null);
  const field = (k: keyof Form, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => {
    const err = fieldError(k);
    return (
      <label className={s.label}>{label}
        <input className={s.input} value={(form?.[k] as string) ?? ""} onChange={set(k)} disabled={busy} inputMode="decimal"
          aria-invalid={err ? true : undefined} aria-describedby={err ? `zone-${k}-error` : undefined} {...props} />
        {err && <span id={`zone-${k}-error`} className={s.fieldError}>{err}</span>}
      </label>
    );
  };
  const switchOn = data.deliveryEnabled && hasLocation;
  const offZones = data.zones.filter((z) => !z.active && z.radiusKm !== null);
  const reach = Math.max(0, ...data.zones.filter((z) => z.active && z.radiusKm !== null).map((z) => z.radiusKm!));

  const carriers = [...(storeOnly
    ? [
        { key: "store", on: true, name: "Tu delivery", text: "Yango, PedidosYa o tus motos. Tú lo contratas y te quedas con el envío.", tag: "Incluido en tu plan" },
        { key: "fastpay", on: false, name: "Repartidores FastPay", text: `Te asignamos un repartidor y tu cliente lo sigue en el mapa. ${driversPrice === null ? "" : `${bs(driversPrice)} más al mes. `}Puedes seguir usando tu delivery.`, tag: null },
      ]
    : [
        { key: "fastpay", on: true, name: "Repartidores FastPay", text: "Te asignamos un repartidor y tu cliente lo sigue en el mapa.", tag: "Incluido en tu plan" },
        { key: "store", on: false, name: "Tu delivery", text: "Cuando no hay repartidores, envía un pedido con Yango, PedidosYa o tus motos desde Pedidos.", tag: "Por pedido" },
      ]
  ), { key: "fleet", on: false, name: "Una empresa de envíos", text: "Una empresa de tu ciudad lleva tus pedidos con su tarifa por zona. Tu cliente lo sigue en el mapa.", tag: "Sin costo extra" }];

  return (
    <div className={a.stack}>
      <button
        type="button" role="switch" aria-checked={switchOn}
        className={`${d.toggle} ${switchOn ? d.toggleOn : ""}`}
        disabled={busy || (!hasLocation && !data.deliveryEnabled)}
        onClick={() => void run(() => setStaffDeliveryEnabled(!data.deliveryEnabled), data.deliveryEnabled ? "Delivery apagado." : "Delivery encendido.")}
      >
        <span className={s.grow}>
          <strong>Hacer envíos a domicilio</strong>
          <span>
            {!hasLocation ? "Apagado." : !data.deliveryEnabled ? "Apagado. Tus clientes no ven Delivery." : !activeZones ? "Encendido, pero los clientes todavía no ven Delivery." : data.originAddress ? `Encendido. Sale desde ${data.originAddress}.` : "Encendido."}
          </span>
        </span>
        <span className={`${s.switch} ${switchOn ? s.switchOn : ""}`} aria-hidden="true" />
      </button>
      {!hasLocation && (
        <div className={d.hint}>
          <p>Primero marca la ubicación de la sucursal: desde ahí se miden las zonas.</p>
          <button type="button" className={a.button} onClick={onOpenLocation}>Ir a Ubicación</button>
        </div>
      )}
      {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      {notice && <p role="status" className={`${s.notice} ${s.ok}`}>{notice}</p>}

      <section className={s.card} aria-labelledby="carrier-title">
        <h2 id="carrier-title" className={s.cardTitle}>¿Quién lleva tus pedidos?</h2>
        <ul className={d.carriers}>
          {carriers.map((m) => (
            <li key={m.key} data-on={m.on || undefined}>
              <p className={d.carrierName}><span className={d.mark} aria-hidden="true" /><strong>{m.name}</strong>{m.on && <span className="sr-only"> (lo que usas ahora)</span>}</p>
              <p className={s.help}>{m.text}</p>
              <div className={d.carrierFoot}>
                {m.tag && <span className={s.carrierTag}>{m.tag}</span>}
                {m.key === "fleet" && !hasContract && <button type="button" className={a.button} aria-expanded={companies} onClick={() => setCompanies(!companies)}>{companies ? "Ocultar empresas" : "Ver empresas"}</button>}
                {!m.tag && onOpenPlan && <button type="button" className={a.button} onClick={onOpenPlan}>Activar</button>}
              </div>
            </li>
          ))}
        </ul>
        {/* E4: contract with a delivery company (Pencil NPuR9, PNv3f, E4Zot). */}
        <AdminFleetContract branchName="esta sucursal" directory={companies} onContract={setHasContract} />
      </section>

      <div className={d.zonesGrid}>
        <section className={s.card} aria-labelledby="zones-title">
          <div className={d.zonesHead}>
            <div><h2 id="zones-title" className={s.cardTitle}>Zonas de envío</h2><p className={s.help}>Si dos zonas se cruzan, vale la más cercana.</p></div>
            <button type="button" className={data.zones.length ? a.button : a.dark} disabled={busy || !hasLocation} onClick={() => edit(null)}><NavIcon name="plus" size={18} />Nueva zona</button>
          </div>
          {data.zones.length === 0 ? <p className={s.help}>Crea al menos una zona para recibir pedidos con delivery.</p> : (
            <ul className={d.zones}>
              {data.zones.map((z) => (
                <li key={z.id} data-off={!z.active || undefined}>
                  <div className={s.grow}><p className={d.zoneName}>{z.name}</p><p className={s.help}>{z.radiusKm === null ? "Área propia" : `Hasta ${km(z.radiusKm)}`}, {z.etaMin} a {z.etaMax} min</p></div>
                  <div className={d.zoneFee}><p className={d.zoneName}>{bs(z.fee)}</p><p>{z.minimumOrder > 0 ? `Pedido mínimo ${bs(z.minimumOrder)}` : "Sin pedido mínimo"}</p></div>
                  <button type="button" role="switch" aria-checked={z.active} className={s.switchCell} disabled={busy}
                    aria-label={`Zona ${z.name}: ${z.active ? "activa" : "apagada"}`}
                    onClick={() => void run(() => updateStaffDeliveryZone(z.id, { ...asInput(z), active: !z.active }), z.active ? `Zona ${z.name} apagada.` : `Zona ${z.name} activa.`)}>
                    <span className={`${s.switch} ${z.active ? s.switchOn : ""}`} aria-hidden="true" />
                  </button>
                  <RowMenu label={`Más acciones de la zona ${z.name}`} items={[
                    { label: "Editar", icon: "pencil", disabled: busy, onSelect: () => edit(z) },
                    { label: "Eliminar", icon: "trash", danger: true, disabled: busy, onSelect: async () => {
                      if (await askConfirm({ title: `¿Eliminar la zona ${z.name}?`, body: "Los clientes de esa zona dejarán de ver Delivery.", ok: "Eliminar zona", cancel: "Volver", danger: true }))
                        void run(() => deleteStaffDeliveryZone(z.id), `Zona ${z.name} eliminada.`);
                    } },
                  ]} />
                </li>
              ))}
            </ul>
          )}
          {offZones.length > 0 && (
            <p className={s.help}>
              {offZones.map((z) => z.name).join(" y ")} {offZones.length > 1 ? "están apagadas" : "está apagada"}:{" "}
              {reach > 0 ? `los clientes a más de ${km(reach)} no ven Delivery.` : "los clientes no ven Delivery hasta que actives una zona."}
            </p>
          )}
        </section>
        <section className={s.card} aria-labelledby="delivery-map-title">
          <h2 id="delivery-map-title" className={s.cardTitle}>Hasta dónde llegas</h2>
          <ZoneMap zones={data.zones} />
          <p className={s.help}>Las zonas sombreadas están activas.</p>
        </section>
      </div>

      {form && (
        <AdminPanel title={form.id ? `Editar ${data.zones.find((z) => z.id === form.id)?.name ?? "zona"}` : "Nueva zona"} detail="Se aplica a los pedidos nuevos. Los que ya están en camino no cambian." busy={busy} onClose={() => { setForm(null); setFormError(null); }}
          actions={<>
            <button type="button" className={a.button} disabled={busy} onClick={() => { setForm(null); setFormError(null); }}>Cancelar</button>
            <button type="submit" form="zone-form" className={a.dark} disabled={busy || !hasLocation} aria-busy={busy}>{busy ? "Guardando…" : "Guardar zona"}</button>
          </>}>
          <form id="zone-form" noValidate className={a.stack} onSubmit={(e) => { e.preventDefault(); void save(); }}>
            {field("name", "Nombre", { inputMode: "text", maxLength: 60, placeholder: "Ej.: Cerca" })}
            {form.custom && <p className={s.help}>Esta zona tiene un área propia: solo cambian sus montos y tiempos.</p>}
            {!form.custom && field("radiusKm", "Radio (km)")}
            <div className={a.pair}>
              {field("fee", "Tarifa (Bs)")}
              {field("minimumOrder", "Mínimo (Bs)")}
              {field("etaMin", "Desde (min)", { inputMode: "numeric" })}
              {field("etaMax", "Hasta (min)", { inputMode: "numeric" })}
            </div>
            {formError && <p role="alert" className={`${s.notice} ${s.bad}`}>{formError.text}</p>}
          </form>
        </AdminPanel>
      )}
    </div>
  );
}
