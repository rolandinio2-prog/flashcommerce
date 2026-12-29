"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "react-qr-code";

import {
  changeSellerPlan,
  createPlanPayment,
  getPlanPayment,
  getSellerPlan,
  simulatePlanPaymentPaid,
  type PlanPayment,
  type SellerPlan,
  type SellerPlanOption,
} from "@/lib/flash-api";
import s from "./admin-plan.module.css";

const day = new Intl.DateTimeFormat("es-BO", { day: "numeric", month: "long", timeZone: "UTC" });
const fmt = (d: string) => day.format(new Date(d.slice(0, 10) + "T00:00:00Z"));
const bs = (n: number) => `Bs ${Number.isInteger(n) ? n : n.toFixed(2)}`;
const message = (e: unknown) => (e instanceof Error ? e.message : "No pudimos completar la acción. Inténtalo de nuevo.");

/** Plan code to its products (COMMERCE, DELIVERY, LIVE), from Mi plan; null on an older API without them. */
type PlanProducts = Record<string, string[]> | null;
const productsOf = (p: SellerPlan | null): PlanProducts =>
  p && p.plans.every((x) => x.products) ? Object.fromEntries(p.plans.map((x) => [x.code, x.products ?? []])) : null;
const addsDeliveryTo = (products: PlanProducts, from: string, to: string) =>
  Boolean(products && !products[from]?.includes("DELIVERY") && products[to]?.includes("DELIVERY"));

/**
 * A4 «Mi plan» (design V4: MbQhP, u1H7b, W3acxO, xQeev, LJqqO, t7RRY) and
 * V6 «Mi plan, activar repartidores FastPay (computadora)» (yCD7H).
 * `openDrivers`: opened from «Activar» in Envíos, so it shows the same upgrade card at once.
 */
export default function AdminPlan({ onPaid, onPaymentPaid, openDrivers = false, titled = true }: { /** `false` when the page already says «Mi plan». */ titled?: boolean; onPaid?: () => void; onPaymentPaid?: () => void; openDrivers?: boolean } = {}) {
  const [plan, setPlan] = useState<SellerPlan | null>(null);
  const [payment, setPaymentState] = useState<PlanPayment | null>(null);
  const setPayment = useCallback((p: PlanPayment | null) => {
    setPaymentState(p);
    if (p?.status === "PAID") onPaymentPaid?.();
  }, [onPaymentPaid]);
  const [confirm, setConfirm] = useState<SellerPlanOption | null>(null);
  // V6: moving up while the month is paid, active as soon as the difference is paid.
  const [upgradeTo, setUpgradeTo] = useState<SellerPlanOption | null>(null);
  const [needPhone, setNeedPhone] = useState(false);
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  const upgradeHeading = useRef<HTMLHeadingElement | null>(null);
  const title = useRef<HTMLHeadingElement | null>(null);
  // Opened from «Activar» in Envíos there is no button to go back to: the title takes the focus.
  const cancel = () => { setConfirm(null); (opener.current ?? title.current)?.focus(); };

  useEffect(() => {
    const ctrl = new AbortController();
    getSellerPlan(ctrl.signal).then((p) => {
      setPlan(p);
      // Opened from «Activar» in Envíos: show the card of the cheapest plan that adds the drivers.
      if (openDrivers) {
        const prod = productsOf(p);
        const target = p.plans
          .filter((x) => addsDeliveryTo(prod, p.planCode, x.code))
          .sort((a, b) => a.monthlyPrice - b.monthlyPrice)[0];
        // In the free trial (or with the month over) there is no difference to pay: ask to change the plan.
        if (target && p.upgrades?.[target.code]) setUpgradeTo(target);
        else if (target && target.code !== p.nextPlanCode) setConfirm(target);
      }
    }, (e: unknown) => { if (!ctrl.signal.aborted) setError(message(e)); });
    return () => ctrl.abort();
  }, [openDrivers]);

  // Which plan brings FastPay drivers comes from the plan's products, never from its code;
  // the offer only exists while the current plan lacks DELIVERY (and the products are known).
  const products = productsOf(plan);
  const addsDrivers = (code: string) => Boolean(plan && addsDeliveryTo(products, plan.planCode, code));

  useEffect(() => { if (upgradeTo) upgradeHeading.current?.focus(); }, [upgradeTo]);

  async function run<T>(fn: () => Promise<T>, then: (v: T) => void) {
    setBusy(true);
    setError(null);
    try { then(await fn()); } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }

  async function pay(upgrade?: SellerPlanOption) {
    setBusy(true);
    setError(null);
    try {
      setPayment(await createPlanPayment(phone.trim() || undefined, upgrade?.code));
      setNeedPhone(false);
    } catch (e) {
      const m = message(e);
      if (/celular/.test(m)) setNeedPhone(true);
      setError(m);
    } finally {
      setBusy(false);
    }
  }

  if (payment) {
    return <PaymentView payment={payment} onUpdate={setPayment} onRetry={() => void pay(payment.kind === "UPGRADE" ? upgradeTo ?? undefined : undefined)} busy={busy} error={error}
      paidBackLabel={onPaid ? "Volver a Pedidos" : "Volver a Mi plan"}
      onSimulate={plan?.canSimulatePayment ? () => void run(() => simulatePlanPaymentPaid(payment.id), setPayment) : undefined}
      onBack={() => { if (payment.status === "PAID" && onPaid) { onPaid(); return; } setPayment(null); setUpgradeTo(null); void getSellerPlan().then(setPlan); }} />;
  }
  if (!plan) return error ? <p className={s.error} role="alert">{error}</p> : <p className={s.muted}>Cargando…</p>;

  const current = plan.plans.find((p) => p.code === plan.planCode);
  const next = plan.plans.find((p) => p.code === (plan.nextPlanCode ?? plan.planCode)) ?? current;
  if (!current || !next) return <p className={s.error} role="alert">No encontramos tu plan. Escríbenos para revisarlo.</p>;
  const suspended = plan.state === "SUSPENDED" || plan.state === "OVERDUE";
  const chip = suspended ? "Suspendida" : plan.trial ? "Prueba gratis" : plan.state === "GRACE" ? "Pago vencido" : "Al día";
  const nextPay = fmt(plan.nextPeriod.from);
  // E6 (design Q513m): a delivery company's plan caps its drivers, counting the invitations.
  const fleet = current.kind === "FLEET";

  let detail: string;
  if (suspended) detail = `Tu pago venció el ${fmt(plan.paidUntil)}. ${fleet ? "Las tiendas no pueden pedirte envíos" : "Tus clientes no pueden comprar"} hasta que pagues ${bs(next.monthlyPrice)}.`;
  else if (plan.trial) detail = `Gratis hasta el ${fmt(plan.paidUntil)}. Desde ese día, ${bs(next.monthlyPrice)} al mes.`;
  else if (plan.state === "GRACE") detail = `Tu pago venció el ${fmt(plan.paidUntil)}. Paga ${bs(next.monthlyPrice)} para que tu ${fleet ? "empresa siga recibiendo envíos" : "tienda siga abierta"}.`;
  else detail = `Pagado hasta el ${fmt(plan.paidUntil)}. Desde el ${nextPay}, ${bs(next.monthlyPrice)} al mes.`;
  const payNote = suspended ? fleet ? "Al pagar, vuelves a recibir envíos en el momento." : "Al pagar, tu tienda vuelve a abrir en el momento." : `Si pagas ahora, tu ${plan.trial ? "primer" : "próximo"} mes empieza el ${nextPay}.`;
  const hasUpgrades = Boolean(plan.upgrades && Object.keys(plan.upgrades).length);

  return (
    <section className={s.page} aria-labelledby="plan-title">
      <h2 id="plan-title" ref={title} tabIndex={-1} className={titled ? s.title : "sr-only"}>{titled ? "Mi plan" : "Tu plan de hoy"}</h2>

      <div className={s.layout}>
        <div className={s.side}>
          <div className={`${s.current} ${suspended ? s.currentBad : ""}`}>
            <div className={s.currentRow}>
              <span className={s.currentMuted}>Tu plan</span>
              <span className={`${s.chip} ${suspended ? s.chipBad : ""}`}>{chip}</span>
            </div>
            <p className={s.planName}>{current.name}</p>
            <p className={s.currentDetail}>{fleet && current.maxDrivers != null && plan.drivers !== undefined && <><span className={s.num}>{plan.drivers} de {current.maxDrivers}</span> repartidores. </>}{detail}</p>
            {plan.nextPlanCode && plan.nextPlanCode !== plan.planCode && <p className={s.currentDetail}>Desde tu próximo pago pasas al plan {next.name}.</p>}
            {needPhone && !upgradeTo && (
              <div className={`${s.field} ${s.fieldDark}`}>
                <label htmlFor="plan-phone">Tu número de celular</label>
                <input id="plan-phone" className={s.input} inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
            )}
            <button type="button" className={s.payPlan} disabled={busy} aria-busy={busy} onClick={() => void pay()}>
              <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM20 14v.01M14 20h.01M17 17h4v4h-4" /></svg>Pagar mi plan
            </button>
            <p className={s.currentSmall}>{payNote}</p>
            {error && !upgradeTo && !confirm && <p className={s.errorDark} role="alert">{error}</p>}
          </div>

          <div className={s.paymentsCard}>
            <h3 className={s.cardTitle}>Tus pagos</h3>
            {plan.payments.length === 0 ? (
              <p className={s.muted}>Todavía no hiciste pagos. Tu primer pago vence el {fmt(plan.paidUntil)}.</p>
            ) : (
              <ul className={s.payments}>
                {plan.payments.map((p) => (
                  <li key={p.paidAt}>{fmt(p.paidAt)}: <span className={s.num}>{bs(p.amount)}</span>, plan {p.planName}, pagado con QR.</li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className={s.main}>
          <h3 className={s.subtitle}>Cambiar de plan</h3>
          <ul className={s.plans}>
            {plan.plans.map((p) => {
              const mine = p.code === (plan.nextPlanCode ?? plan.planCode);
              const upgrade = !mine && p.code !== plan.planCode ? plan.upgrades?.[p.code] : undefined;
              return (
                <li key={p.code} className={s.plan}>
                  <div className={s.planText}>
                    <p className={s.planHead}><strong>{p.name}</strong> <span className={s.price}>{bs(p.monthlyPrice)} al mes</span></p>
                    <p className={s.muted}>{p.description}</p>
                    {p.maxDrivers != null && <p className={s.muted}>Hasta {p.maxDrivers} repartidores.</p>}
                  </div>
                  {mine ? <span className={s.mine}>Tu plan</span> : upgrade ? (
                    <button type="button" className={s.activate} disabled={busy} aria-expanded={upgradeTo?.code === p.code} aria-controls="upgrade-card"
                      onClick={() => { setUpgradeTo(p); setConfirm(null); setError(null); }} aria-label={`Activar ${p.name} ahora`}>Activar ahora</button>
                  ) : (
                    <button type="button" className={s.change} disabled={busy} onClick={(e) => { opener.current = e.currentTarget; setUpgradeTo(null); setConfirm(p); }} aria-label={`Cambiar a ${p.name}`}>Cambiar</button>
                  )}
                </li>
              );
            })}
          </ul>
          <p className={s.small}>{hasUpgrades
            ? "Subir de plan se activa al pagar la diferencia. Bajar de plan corre desde tu próximo pago."
            : "Al cambiar de plan, el nuevo precio corre desde tu próximo pago."}{fleet && " Para bajar de plan, tu flota debe caber en el nuevo límite."}</p>

          {/* Design V6 `Mi plan, activar repartidores FastPay` (yCD7H). */}
          {upgradeTo && plan.upgrades?.[upgradeTo.code] && (() => {
            const q = plan.upgrades[upgradeTo.code];
            const after = fmt(new Date(Date.parse(q.to.slice(0, 10) + "T00:00:00Z") + 86400000).toISOString());
            return (
              <section id="upgrade-card" className={s.upgrade} aria-labelledby="upgrade-title">
                <h3 id="upgrade-title" ref={upgradeHeading} tabIndex={-1} className={s.upgradeTitle}>{addsDrivers(upgradeTo.code) ? "Activar repartidores FastPay" : `Activar ${upgradeTo.name}`}</h3>
                <p className={s.muted}>Se activan apenas pagues. Pagas solo la diferencia por los días que ya tienes pagados.</p>
                <dl className={s.upgradeRows}>
                  <div><dt>Diferencia de plan</dt><dd>{bs(q.difference)} al mes</dd></div>
                  <div><dt>Días que quedan, del {fmt(q.from)} al {fmt(q.to)}</dt><dd>{q.daysLeft > q.monthDays ? `${q.daysLeft} días` : `${q.daysLeft} de ${q.monthDays}`}</dd></div>
                  <div className={s.upgradeTotal}><dt>Pagas hoy</dt><dd>{bs(q.amount)}</dd></div>
                </dl>
                <p className={s.muted}>Desde el {after} pagas {bs(upgradeTo.monthlyPrice)} al mes por {upgradeTo.name}.</p>
                {needPhone && (
                  <div className={s.field}>
                    <label htmlFor="upgrade-phone">Tu número de celular</label>
                    <input id="upgrade-phone" className={s.input} inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
                  </div>
                )}
                {error && <p className={s.error} role="alert">{error}</p>}
                <button type="button" className={s.payUpgrade} disabled={busy} aria-busy={busy} onClick={() => void pay(upgradeTo)}>Pagar <span className={s.num}>{bs(q.amount)}</span> con QR y activar</button>
                <button type="button" className={s.back} onClick={() => { setUpgradeTo(null); setError(null); }}>Cancelar</button>
              </section>
            );
          })()}

          {confirm && (
            <div className={s.confirm} role="alertdialog" aria-modal="false" aria-labelledby="plan-confirm" onKeyDown={(e) => { if (e.key === "Escape") cancel(); }}>
              <p id="plan-confirm"><strong>Cambiar a {confirm.name}: {bs(confirm.monthlyPrice)} al mes desde tu próximo pago</strong></p>
              {plan.trial && <p className={s.muted}>{addsDrivers(confirm.code) ? "Incluye repartidores FastPay. " : ""}Se activa al confirmar y sigues con tu prueba gratis hasta el {fmt(plan.paidUntil)}.</p>}
              <div className={s.actions}>
                <button type="button" className={s.secondary} onClick={cancel}>Cancelar</button>
                <button type="button" className={s.primary} disabled={busy} autoFocus onClick={() => void run(() => changeSellerPlan(confirm.code), (p) => { setPlan(p); setConfirm(null); })}>Confirmar cambio</button>
              </div>
              {error && <p className={s.error} role="alert">{error}</p>}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function PaymentView({ payment, onUpdate, onRetry, onBack, onSimulate, busy, error, paidBackLabel }: {
  payment: PlanPayment; onUpdate: (p: PlanPayment) => void; onRetry: () => void; onBack: () => void; onSimulate?: () => void; busy: boolean; error: string | null;
  /** Accessible name of the paid screen's arrow: where onBack really goes (Pedidos when the suspended store reopens). */
  paidBackLabel: string;
}) {
  const [left, setLeft] = useState(() => Math.max(0, Date.parse(payment.expiresAt) - Date.now()));
  const qrRef = useRef<HTMLDivElement>(null);
  const open = payment.status === "CREATED" && left > 0;

  useEffect(() => {
    if (payment.status !== "CREATED") return;
    const tick = setInterval(() => setLeft(Math.max(0, Date.parse(payment.expiresAt) - Date.now())), 1000);
    const poll = setInterval(() => { void getPlanPayment(payment.id).then(onUpdate, () => undefined); }, 4000);
    return () => { clearInterval(tick); clearInterval(poll); };
  }, [payment.id, payment.status, payment.expiresAt, onUpdate]);

  if (payment.status === "PAID") {
    return (
      <section className={`${s.page} ${s.paid}`} aria-labelledby="paid-title">
        {/* xQeev: top bar with the arrow and «Mi plan». */}
        <div className={`${s.payHead} ${s.paidHead}`}>
          <button type="button" className={s.backIcon} onClick={onBack} aria-label={paidBackLabel}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
          </button>
          <p className={s.payTitle}>Mi plan</p>
        </div>
        <span className={s.paidIcon} aria-hidden="true">
          <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-4" /></svg>
        </span>
        <h2 id="paid-title" className={s.bigTitle}>Recibimos tu pago</h2>
        <p className={s.paidDetail}>{payment.kind === "UPGRADE"
          ? `Pagaste ${bs(payment.amount)}. Tu plan ${payment.planName} ya está activo.`
          : `Pagaste ${bs(payment.amount)}. Tu plan ${payment.planName} está activo hasta el ${fmt(payment.periodTo)}.`}</p>
        {payment.email && <p className={s.muted}>Te enviamos el comprobante a {payment.email}.</p>}
        <div className={s.bottom}>
          <button type="button" className={s.primary} onClick={onBack}>Volver a Mi plan</button>
        </div>
      </section>
    );
  }

  const mm = Math.floor(left / 60000);
  const ss = Math.floor((left % 60000) / 1000).toString().padStart(2, "0");

  function download() {
    const svg = qrRef.current?.querySelector("svg");
    const img = qrRef.current?.querySelector("img");
    const a = document.createElement("a");
    a.download = "qr-mi-plan.png";
    if (img) { a.href = img.src; a.click(); return; }
    if (!svg) return;
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" }));
    const image = new Image();
    image.onload = () => {
      const c = document.createElement("canvas");
      c.width = 600; c.height = 600;
      const g = c.getContext("2d")!;
      g.fillStyle = "#fff"; g.fillRect(0, 0, 600, 600); g.drawImage(image, 40, 40, 520, 520);
      URL.revokeObjectURL(url);
      a.href = c.toDataURL("image/png"); a.click();
    };
    image.src = url;
  }

  return (
    <section className={s.page} aria-labelledby="pay-title">
      {/* u1H7b / W3acxO: top bar with the back arrow, the title and the plan under it. */}
      <div className={s.payHead}>
        <button type="button" className={s.backIcon} onClick={onBack} aria-label="Volver a Mi plan">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
        </button>
        <div>
          <h2 id="pay-title" className={s.payTitle}>Pagar mi plan</h2>
          <p className={s.small}>{payment.planName}</p>
        </div>
      </div>
      <div className={s.card}>
        <p className={s.amount}>{bs(payment.amount)}</p>
        <p className={s.payDetail}>{payment.kind === "UPGRADE"
          ? `Diferencia para activar ${payment.planName}, del ${fmt(payment.periodFrom)} al ${fmt(payment.periodTo)}.`
          : `Un mes del plan ${payment.planName}, del ${fmt(payment.periodFrom)} al ${fmt(payment.periodTo)}.`}</p>
        <div className={`${s.qrFrame} ${open ? "" : s.qrOld}`}><div ref={qrRef} className={s.qr}>
          {payment.qrContentType === "IMAGE_BASE64" && payment.qrPayload
            // eslint-disable-next-line @next/next/no-img-element -- QR image returned by the bank
            ? <img src={`data:${payment.qrMimeType};base64,${payment.qrPayload}`} alt="QR de pago del plan" />
            : payment.qrPayload ? <QRCode value={payment.qrPayload} size={220} title="QR de pago del plan" style={{ width: "100%", height: "auto" }} />
            : <span className={s.qrEmpty} aria-hidden="true" />}
        </div></div>
        {open ? (
          <>
            <p className={s.timer}><svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></svg>Este QR vale por <span className={s.num}>{mm}:{ss}</span></p>
            <p className={s.waiting} role="status"><span className={s.dot} aria-hidden="true" />Esperando tu pago</p>
          </>
        ) : <p className={s.timer} role="status"><svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></svg>Este QR venció. Genera otro para pagar.</p>}
      </div>
      <ol className={s.steps}>
        <li>Abre la app de tu banco y elige pagar con QR.</li>
        <li>Escanea este código o descárgalo y súbelo.</li>
        <li>Al pagar, esta pantalla se actualiza sola.</li>
      </ol>
      {error && <p className={s.error} role="alert">{error}</p>}
      <div className={s.bottom}>
        {open
          ? <button type="button" className={s.download} onClick={download}><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" /></svg>Descargar QR</button>
          : <button type="button" className={`${s.primary} ${s.withIcon}`} disabled={busy} aria-busy={busy} onClick={onRetry}><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M8 16H3v5" /></svg>Generar otro QR</button>}
        {open && onSimulate && (
          <button type="button" className={s.secondary} disabled={busy} onClick={onSimulate}>Simular pago (solo pruebas)</button>
        )}
      </div>
    </section>
  );
}
