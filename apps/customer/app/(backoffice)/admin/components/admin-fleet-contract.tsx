"use client";
import { useEffect, useState } from "react";

import { apiRequest } from "@/lib/flash-api";
import { askConfirm } from "../../../_shared/confirm-dialog";
import { formatMoney } from "@/lib/money";
import s from "./admin-fleet.module.css";

type TariffZone = { code: string; name: string; fee: number; etaMin: number; etaMax: number };
type Fleet = { id: string; name: string; description: string | null; drivers: number; zones: string[]; fromFee: number; tariff: TariffZone[] };
type Contract = {
  id: string;
  status: "REQUESTED" | "ACTIVE";
  fleet: { id: string; name: string };
  tariff: TariffZone[];
  newTariff: TariffZone[] | null;
  needsTariffAcceptance: boolean;
  requestedAt: string;
  respondedAt: string | null;
  month: { total: number; byFleet: number };
};

const BASE = "/api/v1/staff/fleet-contracts";
const bs = (n: number) => formatMoney(n);
const initials = (name: string) =>
  name.split(/\s+/).filter((w) => w.length > 0).slice(0, 2).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || name.slice(0, 2).toUpperCase();
const hm = (iso: string) => new Date(iso).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit", hour12: false });
const day = (iso: string) => new Date(iso).toLocaleDateString("es-BO", { day: "numeric", month: "long" });
const message = (e: unknown) => (e instanceof Error && e.message ? e.message : "No pudimos completar la acción. Inténtalo otra vez.");

function TariffTable({ zones, previous }: { zones: TariffZone[]; previous?: TariffZone[] }) {
  return (
    <table className={s.table}>
      <thead><tr><th scope="col">Zona</th><th scope="col">Tarifa</th><th scope="col">Tiempo</th></tr></thead>
      <tbody>
        {zones.map((z) => {
          const before = previous?.find((p) => p.code === z.code);
          const changed = previous && (!before || before.fee !== z.fee);
          return (
            <tr key={z.code}>
              <th scope="row">{z.name}</th>
              <td className={changed ? s.changed : ""}>{bs(z.fee)}</td>
              <td>{z.etaMin} a {z.etaMax} min</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * E4 store side of «¿Quién lleva tus pedidos?» (Pencil fastpay-web V6: NPuR9 elegir empresa, PNv3f solicitud
 * enviada, E4Zot empresa contratada). One contract per branch; the store's own drivers get each delivery first.
 */
export default function AdminFleetContract({ branchName, directory, onContract }: { branchName: string; directory: boolean; onContract: (has: boolean) => void }) {
  const [contract, setContract] = useState<Contract | null | undefined>(undefined);
  const [fleets, setFleets] = useState<Fleet[] | null>(null);
  const [picked, setPicked] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let alive = true;
    apiRequest<{ contract: Contract | null }>(`${BASE}/mine`).then(
      (r) => {
        if (!alive) return;
        setContract(r.contract);
        onContract(!!r.contract);
        if (!r.contract)
          apiRequest<{ fleets: Fleet[] }>(`${BASE}/directory`).then(
            (d) => { if (alive) { setFleets(d.fleets); setPicked((p) => p || d.fleets[0]?.id || ""); } },
            (e: unknown) => { if (alive) setError(message(e)); },
          );
      },
      (e: unknown) => { if (alive) { setError(message(e)); setContract(null); } },
    );
    return () => { alive = false; };
  }, [revision, onContract]);

  async function act(path: string, body: unknown, done: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`${BASE}/${path}`, { method: "POST", body: JSON.stringify(body ?? {}) });
      setNotice(done);
      setRevision((v) => v + 1);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  if (contract === undefined) return directory ? <p role="status" className={s.muted}>Cargando…</p> : null;

  const feedback = (
    <>
      {error && <p role="alert" className={s.bad}>{error}</p>}
      {notice && <p role="status" className={s.ok}>{notice}</p>}
    </>
  );

  if (contract) {
    const name = contract.fleet.name;
    const pending = contract.status === "REQUESTED";
    const newTariff = contract.needsTariffAcceptance ? contract.newTariff : null;
    return (
      <div className={s.grid}>
        <div className={s.col}>
          {feedback}
          <div className={s.contract}>
            <div className={s.contractHead}>
              <span className={s.logo} aria-hidden="true">{initials(name)}</span>
              <span className={s.grow}>
                <strong className={s.name}>{name}</strong>
                <span className={s.help}>
                  {pending
                    ? `Enviaste la solicitud ${new Date(contract.requestedAt).toDateString() === new Date().toDateString() ? "hoy" : `el ${day(contract.requestedAt)}`} a las ${hm(contract.requestedAt)}. Te avisamos cuando responda.`
                    : `Lleva tus envíos desde el ${day(contract.respondedAt ?? contract.requestedAt)}`}
                </span>
              </span>
              <span className={`${s.chip} ${pending ? "" : newTariff ? s.chipAlert : s.chipOk}`}>
                {pending ? "Solicitud enviada" : newTariff ? "Tarifa nueva" : "Activo"}
              </span>
            </div>
            <dl className={s.facts}>
              <div><dt>Cómo se reparten</dt><dd>{pending ? "Mientras espera, tus envíos siguen con tus repartidores" : `Primero tus repartidores en turno, después ${name}`}</dd></div>
              {!pending && <div><dt>Envíos este mes</dt><dd>{contract.month.total} envíos, {contract.month.byFleet} por {name}</dd></div>}
            </dl>
            <div className={s.actions}>
              <button type="button" className={s.btn} disabled={busy} onClick={async () => {
                if (await askConfirm(pending
                  ? { title: `¿Cancelar la solicitud a ${name}?`, ok: "Cancelar solicitud", cancel: "Volver", danger: true }
                  : { title: `¿Terminar el contrato con ${name}?`, body: "Los envíos que ya lleva se terminan de entregar.", ok: "Terminar contrato", cancel: "Volver", danger: true }))
                  void act(pending ? "mine/cancel" : "mine/end", null, pending ? "Cancelaste la solicitud." : "Terminaste el contrato.");
              }}>
                {pending ? "Cancelar solicitud" : "Terminar contrato"}
              </button>
            </div>
          </div>
        </div>
        <div className={s.panel}>
          <h3 className={s.panelTitle}>{newTariff ? `Tarifa nueva de ${name}` : name}</h3>
          <p className={s.help}>
            {newTariff
              ? `Mientras no la aceptes, tus envíos siguen yendo a tus repartidores y no pasan a ${name}.`
              : `Entrega con la app de FastPay: tu cliente ve «Envío por ${name}».`}
          </p>
          <h4 className={s.subTitle}>{pending ? "Tarifa que aceptas al contratar" : `Su tarifa desde ${branchName}`}</h4>
          <TariffTable zones={newTariff ?? contract.tariff} previous={newTariff ? contract.tariff : undefined} />
          <p className={s.help}>Lo que cobra la empresa por cada envío. El costo que paga tu cliente lo sigues fijando tú.</p>
          {newTariff && (
            <>
              <button type="button" className={s.btnPrimary} disabled={busy} aria-busy={busy} onClick={() => void act("mine/accept-tariff", null, "Aceptaste la tarifa nueva.")}>
                Aceptar la tarifa nueva
              </button>
              <p className={s.small}>Si no te conviene, puedes terminar el contrato.</p>
            </>
          )}
        </div>
      </div>
    );
  }

  // Closed: only what just happened with the contract is worth showing.
  if (!directory) return error || notice ? feedback : null;
  const fleet = fleets?.find((f) => f.id === picked) ?? null;
  return (
    <div className={s.grid}>
      <div className={s.col}>
        <div>
          <h3 className={s.name}>Empresas de envíos de tu ciudad</h3>
          <p className={s.help}>Elige una para ver su tarifa. La empresa recibe tu solicitud y la acepta o la rechaza.</p>
        </div>
        {feedback}
        {fleets === null ? (
          <p role="status" className={s.muted}>Cargando…</p>
        ) : fleets.length === 0 ? (
          <p className={s.muted}>Todavía no hay empresas de envíos de FastPay cerca de tu sucursal.</p>
        ) : (
          <div className={s.list} role="radiogroup" aria-label="Empresa de envíos">
            {fleets.map((f) => (
              <label key={f.id} className={`${s.company} ${picked === f.id ? s.companyOn : ""}`}>
                <input type="radio" name="fleet" value={f.id} checked={picked === f.id} onChange={() => setPicked(f.id)} className="sr-only" />
                <span className={s.logo} aria-hidden="true">{initials(f.name)}</span>
                <span className={s.grow}>
                  <strong className={s.name}>{f.name}</strong>
                  <span className={s.help}>{f.zones.join(", ")}. {f.drivers} {f.drivers === 1 ? "repartidor" : "repartidores"}</span>
                </span>
                <span className={s.price}><small>desde</small><strong>{bs(f.fromFee)}</strong></span>
              </label>
            ))}
          </div>
        )}
      </div>
      {fleet && (
        <div className={s.panel}>
          <h3 className={s.panelTitle}>{fleet.name}</h3>
          <p className={s.help}>{fleet.description ? `${fleet.description} ` : ""}Entrega con la app de FastPay: tu cliente ve «Envío por {fleet.name}».</p>
          <h4 className={s.subTitle}>Su tarifa desde {branchName}</h4>
          <TariffTable zones={fleet.tariff} />
          <p className={s.help}>Lo que cobra la empresa por cada envío. El costo que paga tu cliente lo sigues fijando tú.</p>
          <div className={s.how}>
            <strong>Cómo se reparten tus envíos</strong>
            <span>Primero se ofrecen a tus repartidores en turno. Si nadie lo acepta en 3 minutos, o no hay nadie en turno, pasa a {fleet.name}.</span>
          </div>
          <button type="button" className={s.btnPrimary} disabled={busy} aria-busy={busy} onClick={() => void act("request", { fleetId: fleet.id }, `Enviaste la solicitud a ${fleet.name}.`)}>
            Enviar solicitud a {fleet.name}
          </button>
          <p className={s.small}>Al enviarla aceptas esta tarifa para {branchName}. Puedes terminar el contrato cuando quieras.</p>
        </div>
      )}
    </div>
  );
}
