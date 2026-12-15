"use client";

import { useEffect, useState } from "react";

import { getFirstSteps, type FirstSteps } from "@/lib/flash-api";
import s from "./admin-first-steps.module.css";

type Go = (section: "store" | "products" | "payouts" | "plan") => void;

const dateFmt = new Intl.DateTimeFormat("es-BO", { day: "numeric", month: "long", timeZone: "UTC" });

const svg = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

/**
 * A2 «Primeros pasos» (design/marketplace V2: HSxk6 celular, he2b0 cobros en revisión, WWYV8 computadora):
 * what a self-signup store still has to do to open. Only ADMIN (gated in admin-home-client).
 */
export default function AdminFirstSteps({ go, firstName, storeHref }: { go: Go; firstName: string; storeHref: string }) {
  const [data, setData] = useState<FirstSteps | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    // A failure here only hides the guide: Administración below still works.
    getFirstSteps(ctrl.signal).then(setData).catch(() => undefined);
    return () => ctrl.abort();
  }, []);

  if (!data?.selfSignup || data.done >= data.total) return null;
  const { steps, trial } = data;
  const payments = steps.payments;
  const reviewing = payments === "PENDING";
  const greeting = firstName.trim() ? `Hola, ${firstName.trim()}` : "Primeros pasos";

  return (
    <section className={s.panel} aria-labelledby="first-steps-title">
      <div className={s.head}>
        <div className={s.headText}>
          <h2 id="first-steps-title" className={s.title}>{greeting}</h2>
          <p className={s.progress}>
            {reviewing ? `${data.done} de ${data.total} pasos listos. Estamos revisando tus cobros.` : `${data.done} de ${data.total} pasos listos para abrir tu tienda.`}
          </p>
          <div className={s.bar} aria-hidden="true">
            {Array.from({ length: data.total }, (_, i) => (
              <span key={i} className={i < data.done ? s.on : reviewing && i === 2 ? s.wait : undefined} />
            ))}
          </div>
        </div>
        <a className={s.storeLink} href={storeHref} target="_blank" rel="noopener noreferrer">
          <svg {...svg} width="16" height="16" strokeWidth="2"><path d="M15 3h6v6M10 14L21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /></svg>
          Ver mi tienda<span className={s.vh}> (se abre en otra pestaña)</span>
        </a>
      </div>

      {trial && (
        <div className={s.trial}>
          <svg {...svg} width="22" height="22" strokeWidth="2" className={s.trialIcon}><path d="M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" /></svg>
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

      {/* WWYV8 lays the steps out as two independent columns (1-2 | 3-4); two lists keep each card's own height. */}
      <div className={s.steps}>
      <ol className={s.col}>
        <Step n={1} state={steps.personalized ? "done" : "todo"} title="Personaliza tu tienda"
          detail={steps.personalized ? "Listo: logo, color y portada." : "Sube tu logo, elige tu color y publica tu portada."}
          action={{ label: steps.personalized ? "Editar" : "Personalizar", primary: !steps.personalized, onClick: () => go("store") }} />
        <Step n={2} state={steps.products ? "done" : "todo"} title="Agrega tus productos"
          detail={steps.products ? `Listo: tienes ${steps.productCount} ${steps.productCount === 1 ? "producto" : "productos"} a la venta.` : "Carga tus productos con foto y precio."}
          action={steps.products ? undefined : { label: "Agregar productos", primary: true, onClick: () => go("products") }} />
      </ol>
      <ol className={s.col} start={3}>
        <Step n={3} state={payments === "VERIFIED" ? "done" : reviewing ? "pending" : "todo"}
          title={reviewing ? "Activa tus cobros: en revisión" : "Activa tus cobros"}
          detail={reviewing ? "Estamos revisando tus datos. Te avisaremos por correo, normalmente en menos de un día." : payments === "CORRECTION" ? "Revisa lo que te pedimos corregir y vuelve a enviarlo." : payments === "VERIFIED" ? "Listo: ya puedes cobrar con QR." : "Sube tu CI o NIT y la cuenta bancaria donde quieres recibir tus ventas."}
          action={payments === "PENDING" || payments === "VERIFIED" ? undefined : { label: "Activar cobros", primary: true, onClick: () => go("payouts") }} />
        <Step n={4} state={steps.marketplace ? "done" : "locked"} title="Aparece en el marketplace"
          detail="Cuando tus cobros estén activos, tu tienda aparece en FastPay y puedes cobrar con QR." />
      </ol>
      </div>
    </section>
  );
}

type StepState = "done" | "todo" | "pending" | "locked";

function Step({ n, state, title, detail, action }: {
  n: number; state: StepState; title: string; detail: string;
  action?: { label: string; primary: boolean; onClick: () => void };
}) {
  return (
    <li className={`${s.step} ${s[state]}`}>
      <span className={s.mark} aria-hidden="true">
        {state === "done" ? <svg {...svg} width="18" height="18" strokeWidth="3"><path d="M5 12l5 5 9-10" /></svg>
          : state === "pending" ? <svg {...svg} width="18" height="18" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></svg>
          : state === "locked" ? <svg {...svg} width="16" height="16" strokeWidth="2"><path d="M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4" /></svg>
          : n}
      </span>
      <div className={s.text}>
        <h3>{title}<span className={s.vh}>{state === "done" ? " (listo)" : state === "locked" ? " (bloqueado)" : ""}</span></h3>
        <p>{detail}</p>
        {action && <button type="button" className={action.primary ? s.primary : s.secondary} onClick={action.onClick}>{action.label}</button>}
      </div>
    </li>
  );
}
