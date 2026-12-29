"use client";

import { Fragment, useState } from "react";

import { platformApi, type DriverAccountToReview, type DriverCutRow, type PayoutOverview, type RefundCutRow, type PayoutRow, type PlatformOperator, type TenantSettlements } from "../_lib/platform-api";
import { Card, Loading, ReasonPanel, useLoad } from "./platform-billing";
import { platformError } from "./platform-errors";
import { ReconciliationTab } from "./platform-reconciliation";
import { Icon, longDate, money, s } from "./platform-ui";

const STATE: Record<PayoutRow["state"], [string, string]> = {
  READY: ["Por depositar", ""],
  IN_BATCH: ["Por depositar", ""],
  ACCOUNT_PENDING: ["Cuenta en revisión", ""],
  ACCOUNT_REJECTED: ["Cuenta rechazada", s.chipBad],
  NO_ACCOUNT: ["Sin cuenta bancaria", s.chipBad],
};
const DRIVER_STATE: Record<DriverCutRow["state"], [string, string]> = {
  READY: ["Por depositar", ""],
  IN_BATCH: ["Por depositar", ""],
  ACCOUNT_PENDING: ["Cuenta en revisión", ""],
  NO_ACCOUNT: ["Sin cuenta bancaria", s.chipBad],
  CASH_OWED: ["Debe efectivo", s.chipBad],
};
const hhmm = (at: string) => new Date(at).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit", hour12: false });
function downloadCsv(data: TenantSettlements) {
  const cell = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  const rows = [["Día", "Pedido", "Productos", "Canal", "Ventas", "Comisión", "Neto"], ...data.orders.map((o) => [o.date, `#${o.orderNumber}`, o.summary, o.live ? "En vivo" : "Tienda", o.sales.toFixed(2), o.commission.toFixed(2), o.net.toFixed(2)])];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  a.download = `saldo-${data.today}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
const typeName = (t: string) => (t === "CHECKING" ? "cuenta corriente" : "caja de ahorro");

/** Design LQ1 `Plataforma, negocio, saldo por depositar` (byXkB). */
export function SettlementCard({ tenantId }: { tenantId: string }) {
  const [data, , error] = useLoad(() => platformApi.getTenantSettlements(tenantId), [tenantId]);
  if (!data) return <Card title="Saldo por depositar"><Loading error={error} what="el saldo" /></Card>;
  const a = data.account;
  const accountValue = !a ? "Sin registrar" : a.status === "CONFIRMED" ? `${a.bank}, terminada en ${a.lastDigits}` : a.status === "PENDING" ? "En revisión" : "Rechazada";
  return (
    <Card title="Saldo por depositar" help="Lo cobrado con QR menos la comisión. Se deposita cada día en la cuenta bancaria del negocio.">
      <div className={s.facts}>
        <div>
          <p className={s.factLabel}>Saldo por depositar</p>
          <p className={s.factValue}>{money(data.balance)}</p>
          <p className={s.help}>{!data.owedSince ? "Nada pendiente" : data.owedSince < data.today ? `Ventas del ${longDate(data.owedSince)} al ${longDate(data.today)}` : `Ventas de hoy, ${longDate(data.today)}`}</p>
        </div>
        <div>
          <p className={s.factLabel}>Cuenta bancaria</p>
          <p className={s.factValue} style={a?.status === "CONFIRMED" ? { fontSize: 16 } : { color: "var(--primario-texto)" }}>{accountValue}</p>
          <p className={s.help}>{!a ? "El negocio la registra en Administración" : a.status === "REJECTED" ? a.rejectReason : a.holderName}</p>
        </div>
      </div>
      {data.days.length > 0 && (
        <div style={{ overflowX: "auto" }}>
          <table className={s.innerTable}>
            <thead><tr><th>Día</th><th className={s.num}>Pedidos</th><th className={s.num}>Ventas</th><th className={s.num}>Comisión</th><th className={s.num}>Neto</th><th>Estado</th></tr></thead>
            <tbody>
              {data.days.slice(0, 7).map((d) => (
                <tr key={d.date}>
                  <td>{d.date === data.today ? `Hoy, ${longDate(d.date)}` : longDate(d.date)}</td>
                  <td className={s.num}>{d.orders}</td>
                  <td className={s.num}>{money(d.sales)}</td>
                  <td className={s.num}>{money(d.commission)}</td>
                  <td className={s.num}>{money(d.net)}</td>
                  <td><span className={`${s.chip} ${d.status === "PAID" ? s.chipOk : s.chipMuted}`}>{d.status === "PAID" ? "Depositado" : "Por depositar"}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className={s.band} style={{ borderTop: "1px solid var(--linea)", alignItems: "center" }}>
        <p className={s.help} style={{ flex: 1 }}>{data.days.length ? `Desde el ${longDate(data.days[data.days.length - 1].date)} la comisión se descuenta en cada venta.` : "La comisión de las ventas con QR se descuenta en cada venta."} Lo anterior sigue en Comisiones.</p>
        <button type="button" className={`${s.btn} ${s.btnOutline}`} disabled={!data.orders.length} onClick={() => downloadCsv(data)}>Descargar CSV</button>
      </div>
    </Card>
  );
}

/** «Depósitos»: tabs «Corte del día» (LQ2) and «Conciliación» (LQ3, design B8jqJP). */
export function PayoutsPage({ operator }: { operator: PlatformOperator }) {
  const [tab, setTab] = useState<"cut" | "reconciliation">("cut");
  const head = (
    <>
      <div className={s.pageHead}>
        <div>
          <h1 className={s.title}>{tab === "cut" ? "Depósitos" : "Conciliación"}</h1>
          <p className={s.subtitle}>{tab === "cut" ? "Lo que FastPay deposita cada mañana a los negocios por sus ventas con QR del día anterior." : "Compara lo que FastPay registró con el extracto del BCP, día por día."}</p>
        </div>
      </div>
      <div className={s.tabs} role="tablist" aria-label="Depósitos">
        {([["cut", "Corte del día"], ["reconciliation", "Conciliación"]] as const).map(([k, l]) => (
          <button key={k} type="button" role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls="payouts-tabpanel" className={s.tab} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
    </>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      {head}
      <div id="payouts-tabpanel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "cut" ? <CutTab operator={operator} onReconcile={() => setTab("reconciliation")} /> : <ReconciliationTab onGoToCut={() => setTab("cut")} />}
      </div>
    </div>
  );
}

/** Design LQ2 `Plataforma, depósitos del día` (R3Va8). */
function CutTab({ operator, onReconcile }: { operator: PlatformOperator; onReconcile: () => void }) {
  const [data, setData, error] = useLoad(() => platformApi.getPayouts(), []);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<PayoutOverview["accountsToReview"][number] | null>(null);
  const [fixing, setFixing] = useState<DriverAccountToReview | null>(null);
  const [photosOf, setPhotosOf] = useState<string | null>(null);

  async function act(run: () => Promise<PayoutOverview | void>) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const r = await run();
      setData(r ?? (await platformApi.getPayouts(data?.cutDate)));
    } catch (e) {
      setNotice(platformError(e));
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <Loading error={error} what="los depósitos" />;
  const b = data.batch;
  const rows: PayoutRow[] = b ? [...b.items, ...data.open] : data.open;
  const ready = rows.filter((r) => r.state === "READY" || r.state === "IN_BATCH");
  const held = rows.filter((r) => r.state !== "READY" && r.state !== "IN_BATCH");
  const sum = (rs: PayoutRow[], k: "amount" | "commission" | "sales") => rs.reduce((t, r) => t + r[k], 0);
  const drivers: DriverCutRow[] = b ? [...(b.drivers ?? []), ...(data.drivers ?? [])] : (data.drivers ?? []);
  const driversReady = drivers.filter((r) => r.state === "READY" || r.state === "IN_BATCH");
  const driversHeld = drivers.filter((r) => r.state !== "READY" && r.state !== "IN_BATCH" && r.amount > 0);
  const dsum = (rs: DriverCutRow[]) => rs.reduce((t, r) => t + Math.max(r.amount, 0), 0);
  const who = (biz: number, drv: number, tail: string) => `${biz} ${biz === 1 ? "negocio" : "negocios"}${drv ? ` y ${drv} ${drv === 1 ? "repartidor" : "repartidores"}` : ""} ${tail}`;
  // LQ5: returns FastPay transfers to customers (Pencil WBuKW); always paid, the money is already held.
  const refunds: RefundCutRow[] = b ? [...(b.refunds ?? []), ...(data.refunds ?? [])] : (data.refunds ?? []);
  const rsum = refunds.reduce((t, r) => t + r.amount, 0);
  const refundRow = (r: RefundCutRow) => (
    <tr key={r.refundId}>
      <td>{r.customerName}, devolución del #{r.orderNumber}</td>
      <td className={s.help}>{r.account}</td>
      <td className={s.num}>—</td>
      <td className={s.num}>—</td>
      <td className={s.num}>{money(r.amount)}</td>
      <td><span className={`${s.chip} ${b?.status === "PAID" && r.state === "IN_BATCH" ? s.chipOk : s.chipMuted}`}>{b?.status === "PAID" && r.state === "IN_BATCH" ? "Depositado" : "Por depositar"}</span></td>
    </tr>
  );
  const listOf = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}` : xs[0]);
  const mineFirst = b?.firstApproval.byId === operator.userId;
  const canApprove = ready.length + driversReady.length + refunds.length > 0 && (!b || (b.status === "APPROVING" && !mineFirst));
  const approval = !b
    ? "Nadie aprobó este corte todavía."
    : b.status === "APPROVING"
      ? `Aprobado por ${b.firstApproval.by} a las ${hhmm(b.firstApproval.at)}. Falta una segunda aprobación${mineFirst ? " de otra persona" : ""}.`
      : b.status === "APPROVED"
        ? `Aprobado por ${b.firstApproval.by} y ${b.secondApproval?.by}.${b.downloadedAt ? " Archivo descargado." : ""}`
        : `Depositado el ${longDate(b.paidAt!)}.`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      {notice && (
        <div role="alert" className={`${s.notice} ${s.bad}`} style={{ alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ flex: 1 }}>{notice}</span>
          {/concilia/i.test(notice) && <button type="button" className={`${s.btn} ${s.btnOutline}`} onClick={onReconcile}>Ir a conciliación</button>}
        </div>
      )}

      {(data.accountsToReview.length > 0 || !!data.driverAccountsToReview?.length) && (
        <section className={s.attention} aria-labelledby="accounts-review">
          <h2 id="accounts-review" className={s.attentionHead}><Icon name="alert" size={20} />Cuentas por revisar</h2>
          {data.accountsToReview.map((a) => (
            <div key={a.tenantId} className={s.attentionRow}>
              <div style={{ flex: 1 }}>
                <p style={{ fontSize: 15, fontWeight: 600 }}>{a.tenantName}</p>
                <p className={s.help} style={{ fontSize: 14 }}>{a.bank}, {typeName(a.accountType)} {a.accountNumber}, a nombre de {a.holderName}, CI o NIT {a.holderDocument}. Registrada {a.updatedAt.slice(0, 10) === data.today ? "hoy" : `el ${longDate(a.updatedAt)}`} a las {hhmm(a.updatedAt)}.</p>
              </div>
              <button type="button" className={`${s.btn} ${s.btnOutline}`} disabled={busy} onClick={() => setRejecting(a)}>Pedir corrección</button>
              <button type="button" className={s.btnPrimary} disabled={busy} onClick={() => void act(async () => { await platformApi.reviewBankAccount(a.tenantId, a.updatedAt, "CONFIRM"); })}>Confirmar cuenta</button>
            </div>
          ))}
          {data.driverAccountsToReview?.map((a) => (
            <div key={a.driverId} className={s.attentionRow} style={{ flexWrap: "wrap" }}>
              <div style={{ flex: 1 }}>
                <p style={{ fontSize: 15, fontWeight: 600 }}>{a.driverName}, repartidor de {a.tenantName}</p>
                <p className={s.help} style={{ fontSize: 14 }}>{a.bank}, {typeName(a.accountType)} {a.accountNumber}, a nombre de {a.holderName}, CI {a.holderDocument} {a.documentIssuedIn}. Fotos del carnet adjuntas. Registrada {a.submittedAt.slice(0, 10) === data.today ? "hoy" : `el ${longDate(a.submittedAt)}`} a las {hhmm(a.submittedAt)}.</p>
              </div>
              <button type="button" className={`${s.btn} ${s.btnOutline}`} aria-expanded={photosOf === a.driverId} onClick={() => setPhotosOf((v) => (v === a.driverId ? null : a.driverId))}>{photosOf === a.driverId ? "Ocultar fotos" : "Ver fotos del carnet"}</button>
              <button type="button" className={`${s.btn} ${s.btnOutline}`} disabled={busy} onClick={() => setFixing(a)}>Pedir corrección</button>
              <button type="button" className={s.btnPrimary} disabled={busy} onClick={() => void act(async () => { await platformApi.reviewDriverAccount(a.driverId, a.submittedAt, "CONFIRM"); })}>Confirmar cuenta</button>
              {photosOf === a.driverId && (
                <div style={{ flexBasis: "100%", display: "flex", gap: 12, flexWrap: "wrap" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- private photo from the API */}
                  <img src={platformApi.driverDocumentUrl(a.driverId, a.frontDocumentId)} alt={`Frente del carnet de ${a.driverName}`} style={{ maxWidth: 360, width: "100%", borderRadius: 12, border: "1px solid var(--linea)" }} />
                  {/* eslint-disable-next-line @next/next/no-img-element -- private photo from the API */}
                  <img src={platformApi.driverDocumentUrl(a.driverId, a.backDocumentId)} alt={`Reverso del carnet de ${a.driverName}`} style={{ maxWidth: 360, width: "100%", borderRadius: 12, border: "1px solid var(--linea)" }} />
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      <Card title={`Ventas del ${longDate(data.cutDate)}, para depositar el ${longDate(data.today)}`} help="El corte se hizo a las 23:59. Solo entran pagos con QR confirmados por el BCP.">
        <div className={s.facts}>
          <div><p className={s.factLabel}>A depositar</p><p className={s.factValue}>{money(sum(ready, "amount") + dsum(driversReady) + rsum)}</p><p className={s.help}>{refunds.length ? listOf([`${ready.length} ${ready.length === 1 ? "negocio" : "negocios"}`, ...(driversReady.length ? [`${driversReady.length} ${driversReady.length === 1 ? "repartidor" : "repartidores"}`] : []), `${refunds.length} ${refunds.length === 1 ? "devolución a un cliente" : "devoluciones a clientes"}`]) : who(ready.length, driversReady.length, "con cuenta confirmada")}</p></div>
          <div><p className={s.factLabel}>Sin depositar</p><p className={s.factValue}>{money(sum(held, "amount") + dsum(driversHeld))}</p><p className={s.help}>{who(held.length, driversHeld.length, "sin depositar")}</p></div>
          <div><p className={s.factLabel}>Comisión FastPay</p><p className={s.factValue}>{money(sum(rows, "commission"))}</p><p className={s.help}>De {money(sum(rows, "sales"))} en ventas con QR{refunds.length ? ", ya restadas las devoluciones" : ""}</p></div>
        </div>
        {rows.length + drivers.length + refunds.length === 0 ? (
          <div className={s.cardBody}><p className={s.help}>No hay ventas con QR por depositar en este corte.</p></div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className={s.innerTable}>
              <thead><tr><th>Negocio, repartidor o cliente</th><th>Cuenta</th><th className={s.num}>Ventas</th><th className={s.num}>Comisión</th><th className={s.num}>A depositar</th><th>Estado</th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const [label, chip] = b?.status === "PAID" && r.state === "IN_BATCH" ? ["Depositado", s.chipOk] : STATE[r.state];
                  const first = rows.findIndex((x) => x.tenantId === r.tenantId) === rows.indexOf(r);
                  return (
                    <Fragment key={r.tenantId + r.state}>
                    <tr>
                      <td style={{ fontWeight: 600 }}>{r.tenantName}</td>
                      <td className={s.help}>{r.account ?? "Sin cuenta"}</td>
                      <td className={s.num}>{money(r.sales)}</td>
                      <td className={s.num}>{money(r.commission)}</td>
                      <td className={s.num}>{money(r.amount)}</td>
                      <td><span className={`${s.chip} ${chip || s.chipMuted}`}>{label}</span></td>
                    </tr>
                    {first && refunds.filter((x) => x.tenantId === r.tenantId).map(refundRow)}
                    </Fragment>
                  );
                })}
                {drivers.map((r) => {
                  const [label, chip] = b?.status === "PAID" && r.state === "IN_BATCH" ? ["Depositado", s.chipOk] : DRIVER_STATE[r.state];
                  return (
                    <tr key={r.driverId + r.state}>
                      <td>{r.driverName}, repartidor de {r.tenantName}</td>
                      <td className={s.help}>{r.account ?? "Sin cuenta"}</td>
                      <td className={s.num}>—</td>
                      <td className={s.num}>—</td>
                      <td className={s.num}>{money(Math.max(r.amount, 0))}</td>
                      <td><span className={`${s.chip} ${chip || s.chipMuted}`} title={r.state === "CASH_OWED" ? `Debe ${money(r.owed)} de efectivo. Su pago espera a que lo rinda.` : `${money(r.earnings)} por envíos${r.cash ? `, menos ${money(r.cash)} de efectivo` : ""}`}>{label}</span></td>
                    </tr>
                  );
                })}
                {refunds.filter((x) => !rows.some((r) => r.tenantId === x.tenantId)).map(refundRow)}
              </tbody>
            </table>
          </div>
        )}
        <div className={s.band} style={{ borderTop: "1px solid var(--linea)", alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 260 }}>
            <p style={{ fontWeight: 600 }}>{approval}</p>
            <p className={s.help}>Antes, el día debe estar conciliado con el extracto del BCP. Se necesitan dos personas distintas. Después se descarga el archivo para el BCP y, hecho el depósito, se marca como depositado.</p>
          </div>
          {b?.status !== "PAID" && (
            <>
              <button type="button" className={s.btnPrimary} disabled={busy || !canApprove} onClick={() => void act(() => platformApi.approvePayout(data.cutDate))}>Aprobar corte</button>
              {b?.status === "APPROVED" ? (
                <a className={`${s.btn} ${s.btnOutline}`} href={platformApi.payoutFileUrl(data.cutDate)} onClick={() => setTimeout(() => void platformApi.getPayouts(data.cutDate).then(setData), 1500)}>Descargar archivo para el BCP</a>
              ) : (
                <button type="button" className={s.btn} disabled>Descargar archivo para el BCP</button>
              )}
              <button type="button" className={s.btn} disabled={busy || b?.status !== "APPROVED" || !b?.downloadedAt} onClick={() => void act(() => platformApi.markPayoutPaid(data.cutDate))}>Marcar como depositado</button>
            </>
          )}
        </div>
      </Card>

      {data.recent.length > 0 && (
        <Card title="Cortes anteriores">
          <table className={s.innerTable}>
            <thead><tr><th>Ventas del</th><th className={s.num}>Negocios</th><th className={s.num}>Monto</th><th>Estado</th></tr></thead>
            <tbody>
              {data.recent.map((r) => (
                <tr key={r.cutDate}>
                  <td>{longDate(r.cutDate)}</td>
                  <td className={s.num}>{r.businesses}</td>
                  <td className={s.num}>{money(r.amount)}</td>
                  <td><span className={`${s.chip} ${r.status === "PAID" ? s.chipOk : s.chipMuted}`}>{r.status === "PAID" ? "Depositado" : "Por depositar"}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {rejecting && (
        <ReasonPanel
          title={`Pedir corrección de la cuenta de ${rejecting.tenantName}`}
          help="El negocio verá el motivo y podrá corregir la cuenta. Sus ventas siguen guardadas."
          action="Pedir corrección"
          danger
          onClose={() => setRejecting(null)}
          onConfirm={async (reason) => { await platformApi.reviewBankAccount(rejecting.tenantId, rejecting.updatedAt, "REJECT", reason); setRejecting(null); setData(await platformApi.getPayouts(data.cutDate)); }}
        />
      )}
      {fixing && (
        <ReasonPanel
          title={`Pedir corrección a ${fixing.driverName}`}
          help="El repartidor ve el motivo en su app y corrige ese dato. Sus ganancias siguen guardadas."
          action="Pedir corrección"
          fields={DRIVER_FIELDS}
          onClose={() => setFixing(null)}
          onConfirm={async (reason, field) => { await platformApi.reviewDriverAccount(fixing.driverId, fixing.submittedAt, "CORRECTION", field, reason); setFixing(null); setData(await platformApi.getPayouts(data.cutDate)); }}
        />
      )}
    </div>
  );
}

const DRIVER_FIELDS = [
  { value: "BANK_ACCOUNT", label: "Número de cuenta" },
  { value: "HOLDER", label: "Titular de la cuenta" },
  { value: "DOCUMENT", label: "Carnet de identidad" },
  { value: "FRONT_PHOTO", label: "Foto del frente del carnet" },
  { value: "BACK_PHOTO", label: "Foto del reverso del carnet" },
];
