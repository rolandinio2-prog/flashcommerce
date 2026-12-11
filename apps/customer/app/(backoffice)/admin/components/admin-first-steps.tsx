"use client";

import { useEffect, useState } from "react";

import { getFirstSteps, type FirstSteps } from "@/lib/flash-api";
import s from "./admin-first-steps.module.css";

type Go = (section: "store" | "products" | "payouts" | "plan") => void;

const dateFmt = new Intl.DateTimeFormat("es-BO", { day: "numeric", month: "long", timeZone: "UTC" });

/** A2 «Primeros pasos» (design V2, HSxk6): what a new store still has to do to open. */
export default function AdminFirstSteps({ go }: { go: Go }) {
  const [data, setData] = useState<FirstSteps | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    getFirstSteps(ctrl.signal).then(setData).catch(() => undefined);
    return () => ctrl.abort();
  }, []);

  if (!data?.selfSignup || data.done >= data.total) return null;
  const { steps, trial } = data;
  const payments = steps.payments;

  return (
    <section className={s.panel} aria-labelledby="first-steps-title">
      <h2 id="first-steps-title" className={s.title}>Primeros pasos</h2>
      <p className={s.progress}>{data.done} de {data.total} pasos listos para abrir tu tienda.</p>
      <div className={s.bar} aria-hidden="true">
        {Array.from({ length: data.total }, (_, i) => <span key={i} className={i < data.done ? s.on : undefined} />)}
      </div>

      {trial && (
        <div className={s.trial}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" /></svg>
          <div className={s.trialText}>
            <strong>{trial.daysLeft === 1 ? "Te queda 1 día" : `Te quedan ${trial.daysLeft} días`} de prueba gratis</strong>
            <span>
              Plan {trial.planName}.
              {trial.paidUntil && trial.planPrice && ` Desde el ${dateFmt.format(new Date(trial.paidUntil + "T00:00:00Z"))}, Bs ${Number(trial.planPrice)} al mes.`}
            </span>
          </div>
          <button type="button" className={s.trialButton} onClick={() => go("plan")}>Ver mi plan</button>
        </div>
      )}

      <ol className={s.steps}>
        <Step n={1} done={steps.personalized} title="Personaliza tu tienda"
          detail={steps.personalized ? "Listo: tu tienda ya tiene su diseño publicado." : "Sube tu logo, elige tu color y publica tu portada."}
          action={{ label: steps.personalized ? "Editar" : "Personalizar", primary: !steps.personalized, onClick: () => go("store") }} />
        <Step n={2} done={steps.products} title="Agrega tus productos"
          detail={steps.products ? `Listo: tienes ${steps.productCount} ${steps.productCount === 1 ? "producto" : "productos"} a la venta.` : "Carga tus productos con foto y precio."}
          action={steps.products ? undefined : { label: "Agregar productos", primary: true, onClick: () => go("products") }} />
        <Step n={3} done={payments === "VERIFIED"} title="Activa tus cobros"
          detail={payments === "PENDING" ? "Estamos revisando tus datos. Te avisamos por correo." : payments === "CORRECTION" ? "Revisa lo que te pedimos corregir y vuelve a enviarlo." : "Sube tu CI o NIT y la cuenta bancaria donde quieres recibir tus ventas."}
          pending={payments === "PENDING"}
          action={payments === "PENDING" ? undefined : { label: "Activar cobros", primary: true, onClick: () => go("payouts") }} />
        <Step n={4} done={steps.marketplace} locked title="Aparece en el marketplace"
          detail="Cuando tus cobros estén activos, tu tienda aparece en FastPay y puedes cobrar con QR." />
      </ol>
    </section>
  );
}

function Step({ n, done, title, detail, action, locked, pending }: {
  n: number; done: boolean; title: string; detail: string; locked?: boolean; pending?: boolean;
  action?: { label: string; primary: boolean; onClick: () => void };
}) {
  const state = done ? s.done : pending ? s.pending : locked ? s.locked : s.todo;
  return (
    <li className={`${s.step} ${state}`}>
      <span className={s.mark} aria-hidden="true">
        {done ? <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5 9-10" /></svg>
          : locked ? <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4" /></svg>
          : n}
      </span>
      <div className={s.text}>
        <h3>{title}<span className={s.vh}>{done ? " (listo)" : pending ? " (en revisión)" : ""}</span></h3>
        <p>{detail}</p>
        {action && <button type="button" className={action.primary ? s.primary : s.secondary} onClick={action.onClick}>{action.label}</button>}
      </div>
    </li>
  );
}
