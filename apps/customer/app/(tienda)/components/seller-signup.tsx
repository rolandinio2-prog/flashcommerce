"use client";

import { useEffect, useState } from "react";

import {
  type BusinessCategory,
  checkSignupSubdomain,
  getSignupPlans,
  type SignupKind,
  type SignupPlanCode,
  type SignupPlans,
  startSignup,
  type SubdomainCheck,
} from "../../../lib/flash-api";
import { Icon } from "./fp-icons";
import { RUBROS } from "./marketplace-rubros";
import { LEGAL } from "../../../lib/legal";
import s from "./signup.module.css";
import { radioGroupKeys, radioTabIndex } from "@/lib/radio-group";

/* V1 «Crear mi tienda» (design/signup/PLAN.md): plan, business, account, then «Revisa tu correo».
   E6 (design/envios/PLAN.md, Pencil GsUx5, XjfHa): «Una empresa de envíos» picks a fleet plan and its base. */

type Step = 1 | 2 | 3 | 4;
const FEATURES: Record<SignupPlanCode, string[]> = {
  TIENDA: ["Catálogo y pedidos", "Cobro con QR", "Tu tienda con tus colores, logo y portada"],
  TIENDA_ENVIOS: ["Todo lo del plan Tienda", "Repartidores propios", "El cliente sigue su pedido en el mapa"],
  COMPLETO: ["Todo lo del plan Tienda + Envíos", "Vivos en YouTube o Facebook", "Subastas con tiempo y puja mínima"],
  FLOTA_CHICA: ["App del repartidor, monitor y mapa", "Zonas y tarifa por zona", "Tiendas que te contratan y liquidaciones"],
  FLOTA_MEDIANA: ["Todo lo de Flota chica"],
  FLOTA_GRANDE: ["Todo lo de Flota chica"],
};
const DEFAULT_PLAN: Record<SignupKind, SignupPlanCode> = { STORE: "TIENDA_ENVIOS", FLEET: "FLOTA_MEDIANA" };
const RUBRO_ORDER: BusinessCategory[] = ["COMIDA", "ROPA", "TECNOLOGIA", "ELECTRODOMESTICOS", "BELLEZA", "HOGAR", "FARMACIA", "MERCADO", "OTROS"];
const CITIES = ["Santa Cruz de la Sierra", "La Paz", "El Alto", "Cochabamba", "Sucre", "Tarija", "Oruro", "Potosí", "Trinidad", "Cobija"];
const DOMAIN = ".fastpay.com.bo";
const bs = (n: number) => `Bs ${Number.isInteger(n) ? n : n.toFixed(2)}`;
const longDate = (d: Date) => new Intl.DateTimeFormat("es-BO", { day: "numeric", month: "long", timeZone: "America/La_Paz" }).format(d);
const toSubdomain = (name: string) =>
  name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 40);
const message = (e: unknown) => (e instanceof Error ? e.message : "No se pudo continuar. Revisa la conexión y vuelve a intentarlo.");

export default function SellerSignup() {
  const [catalog, setCatalog] = useState<SignupPlans | null>(null);
  const [trialEnd, setTrialEnd] = useState("");
  const [step, setStep] = useState<Step>(1);
  const [kind, setKind] = useState<SignupKind>("STORE");
  const [plan, setPlan] = useState<SignupPlanCode>("TIENDA_ENVIOS");
  const [baseAddress, setBaseAddress] = useState("");
  const fleet = kind === "FLEET";
  const [businessName, setBusinessName] = useState("");
  // CV1: the header of the sale receipts. Every store has a NIT.
  const [legalName, setLegalName] = useState("");
  const [taxId, setTaxId] = useState("");
  const [category, setCategory] = useState<BusinessCategory | null>(null);
  const [city, setCity] = useState(CITIES[0]);
  const [address, setAddress] = useState<string | null>(null);
  const [check, setCheck] = useState<SubdomainCheck | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ email: string; devConfirmUrl?: string } | null>(null);

  useEffect(() => {
    const c = new AbortController();
    getSignupPlans(c.signal).then((r) => { setCatalog(r); setTrialEnd(longDate(new Date(Date.now() + r.trialDays * 86_400_000))); }, () => undefined);
    return () => c.abort();
  }, []);

  const subdomain = address ?? toSubdomain(businessName);
  useEffect(() => {
    if (!subdomain || fleet) return;
    const c = new AbortController();
    const t = window.setTimeout(() => {
      checkSignupSubdomain(subdomain, c.signal).then(setCheck, () => undefined);
    }, 350);
    return () => { c.abort(); window.clearTimeout(t); };
  }, [subdomain, fleet]);
  const plans = catalog?.plans.filter((p) => (p.kind ?? "STORE") === kind) ?? [];
  function chooseKind(k: SignupKind) { setKind(k); setPlan(DEFAULT_PLAN[k]); setError(null); }
  const current = check && check.subdomain === subdomain ? check : null;

  const chosen = catalog?.plans.find((p) => p.code === plan);
  const passwordOk = password.length >= 8 && /[A-Za-z]/.test(password) && /\d/.test(password);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
  const taxIdOk = /^\d{5,15}$/.test(taxId);
  const step2Ok = fleet
    ? businessName.trim().length > 1 && baseAddress.trim().length > 4
    : businessName.trim().length > 1 && legalName.trim().length > 1 && taxIdOk && !!category && !!current?.available;
  const step3Ok = firstName.trim() && lastName.trim() && emailOk && passwordOk;
  const [termsError, setTermsError] = useState(false);
  const emailError = error && /correo/i.test(error) ? error : null;

  async function submit() {
    if ((!fleet && !category) || !step3Ok) return;
    if (!terms) { setTermsError(true); return; }
    setBusy(true); setError(null);
    try {
      const who = { firstName: firstName.trim(), lastName: lastName.trim(), email: email.trim(), password, acceptTerms: terms };
      const r = fleet
        ? await startSignup({ plan, kind, businessName: businessName.trim(), city, baseAddress: baseAddress.trim(), ...who })
        : await startSignup({ plan, kind, businessName: businessName.trim(), legalName: legalName.trim(), taxId, category: category!, city, subdomain, ...who });
      setSent(r); setStep(4);
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }

  if (step === 4 && sent) return <SentScreen fleet={fleet} email={sent.email} devConfirmUrl={sent.devConfirmUrl} onChangeEmail={() => { setStep(3); setSent(null); }} />;

  return (
    <main className={s.page}>
      <header className={s.bar}>
        <div className={s.barInner}>
          {step > 1 ? (
            <button type="button" className={s.back} aria-label="Volver al paso anterior" onClick={() => { setError(null); setStep((step - 1) as Step); }}><Icon name="back" size={22} /></button>
          ) : (
            <a href="/tiendas" className={s.back} aria-label="Volver al marketplace"><Icon name="back" size={22} /></a>
          )}
          <a href="/tiendas" className={s.brand}>FastPay</a>
          <div className={s.titles}>
            <p className={s.barTitle}>Crear mi negocio</p>
            <p className={s.barStep}>Paso {step} de 3</p>
          </div>
          <div className={s.progress} role="progressbar" aria-label="Avance" aria-valuemin={1} aria-valuemax={3} aria-valuenow={step}>
            {[1, 2, 3].map((i) => <span key={i} className={i <= step ? s.done : ""} />)}
          </div>
        </div>
      </header>

      {step === 1 && (
        <section className={s.content} aria-labelledby="step-title">
          <div className={s.kinds} role="radiogroup" aria-label="Qué vas a crear" onKeyDown={radioGroupKeys}>
            {(["STORE", "FLEET"] as const).map((k, i) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} tabIndex={radioTabIndex(kind === k, i, true)} className={s.kind} onClick={() => chooseKind(k)}>{k === "STORE" ? "Una tienda" : "Una empresa de envíos"}</button>
            ))}
          </div>
          <h1 id="step-title" className={s.title}>{fleet ? "Elige el plan de tu flota" : "Elige tu plan"}</h1>
          <p className={s.trial}><Icon name="sparkles" size={18} />{catalog ? `${catalog.trialDays === 30 ? "El primer mes es gratis" : `Los primeros ${catalog.trialDays} días son gratis`}. ${fleet ? "FastPay no cobra por envío: pagas solo tu plan." : "Puedes cambiar de plan cuando quieras."}` : "Cargando planes…"}</p>
          <div className={s.plans} role="radiogroup" aria-label="Planes" onKeyDown={radioGroupKeys}>
            {plans.map((p, i) => (
              <button key={p.code} type="button" role="radio" aria-checked={plan === p.code} tabIndex={radioTabIndex(plan === p.code, i, plans.some((x) => x.code === plan))} className={s.plan} onClick={() => setPlan(p.code)}>
                <span className={s.planHead}>
                  <span className={s.radio} aria-hidden="true">{plan === p.code && <Icon name="check" size={16} />}</span>
                  <span className={s.planName}>{p.name}</span>
                  <span className={s.price}><strong>{bs(p.monthlyPrice)}</strong> al mes</span>
                </span>
                <span className={s.planFor}>{p.description}</span>
                <span className={s.features}>{(FEATURES[p.code] ?? []).map((f) => <span key={f}><Icon name="check" size={16} />{f}</span>)}</span>
              </button>
            ))}
          </div>
          <div className={s.actions}><button type="button" className={s.primary} disabled={!catalog || !plans.some((x) => x.code === plan)} onClick={() => setStep(2)}>Continuar</button></div>
        </section>
      )}

      {step === 2 && (
        <section className={s.content} aria-labelledby="step-title">
          <h1 id="step-title" className={s.title}>{fleet ? "Tu empresa de envíos" : "Tu negocio"}</h1>
          <form className={s.form} onSubmit={(e) => { e.preventDefault(); if (step2Ok) setStep(3); }}>
            <label className={s.field}><span>{fleet ? "Nombre de la empresa" : "Nombre del negocio"}</span>
              <input value={businessName} maxLength={150} autoComplete="organization" onChange={(e) => setBusinessName(e.target.value)} placeholder={fleet ? "El Correcaminos" : "Boutique Lisbeth"} />
            </label>
            {fleet ? (
              <>
                <label className={s.field}><span>Ciudad</span>
                  <select value={city} onChange={(e) => setCity(e.target.value)}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select>
                </label>
                <label className={s.field}><span>Dirección de tu base</span>
                  <input value={baseAddress} maxLength={200} autoComplete="street-address" onChange={(e) => setBaseAddress(e.target.value)} placeholder="Av. San Martín 1450, Equipetrol" />
                </label>
              </>
            ) : (<>
            <div className={s.legalData}>
              <label className={s.field}><span>Razón social</span>
                <input aria-label="Razón social" value={legalName} maxLength={150} autoComplete="off" aria-describedby="legal-name-help" onChange={(e) => setLegalName(e.target.value)} />
                <span id="legal-name-help" className={s.help}>Como figura en tu NIT.</span>
              </label>
              <label className={s.field}><span>NIT</span>
                <input aria-label="NIT" value={taxId} maxLength={15} inputMode="numeric" autoComplete="off" aria-invalid={taxId.length > 0 && taxId.length < 5} aria-describedby="tax-id-help" onChange={(e) => setTaxId(e.target.value.replace(/\D/g, ""))} />
                <span id="tax-id-help" className={taxId && !taxIdOk ? s.bad : s.help}>{taxId && !taxIdOk ? "El NIT lleva solo números, de 5 a 15." : "Sale en los comprobantes de tus ventas."}</span>
              </label>
            </div>
            <fieldset className={s.field}><legend>Rubro</legend>
              <div className={s.chips}>
                {RUBRO_ORDER.map((c) => <button key={c} type="button" aria-pressed={category === c} className={s.chip} onClick={() => setCategory(c)}>{RUBROS[c].label}</button>)}
              </div>
            </fieldset>
            <label className={s.field}><span>Ciudad</span>
              <select value={city} onChange={(e) => setCity(e.target.value)}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select>
            </label>
            <label className={s.field}><span>Dirección de tu tienda</span>
              <span className={s.address}>
                <input value={subdomain} maxLength={40} aria-describedby="address-state" onChange={(e) => setAddress(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} placeholder="minegocio" />
                <span className={s.domain}>{DOMAIN}</span>
              </span>
              <span id="address-state" role="status" className={current?.available ? s.ok : current ? s.bad : s.help}>
                {!subdomain ? "Es el enlace que compartes con tus clientes." : !current ? "Revisando…" : current.available ? <><Icon name="check" size={16} />Disponible</> : <>{current.problem}{current.suggestion && <> Prueba <button type="button" className={s.link} onClick={() => setAddress(current.suggestion!)}>{current.suggestion}</button>.</>}</>}
              </span>
            </label>
            </>)}
            <div className={s.actions}><button type="button" className={s.secondaryDesk} onClick={() => setStep(1)}>Volver</button><button type="submit" className={s.primary} disabled={!step2Ok}>Continuar</button></div>
          </form>
        </section>
      )}

      {step === 3 && (
        <section className={s.content} aria-labelledby="step-title">
          <h1 id="step-title" className={s.title}>Tu cuenta</h1>
          <p className={s.lead}>Con estos datos entras a administrar {businessName.trim()}.</p>
          <form className={s.form} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <div className={s.row}>
              <label className={s.field}><span>Tu nombre</span><input value={firstName} maxLength={80} autoComplete="given-name" onChange={(e) => setFirstName(e.target.value)} /></label>
              <label className={s.field}><span>Tu apellido</span><input value={lastName} maxLength={80} autoComplete="family-name" onChange={(e) => setLastName(e.target.value)} /></label>
            </div>
            <label className={s.field}><span>Correo</span>
              <input type="email" value={email} maxLength={160} autoComplete="email" aria-invalid={(!!email && !emailOk) || !!emailError} aria-describedby="email-help" onChange={(e) => { setEmail(e.target.value); if (emailError) setError(null); }} />
              <span id="email-help" className={emailError ? s.bad : s.help}>{emailError ?? "Te enviaremos un enlace para confirmarlo."}</span>
            </label>
            <label className={s.field}><span>Contraseña</span>
              <span className={s.address}>
                <input aria-label="Contraseña" type={showPassword ? "text" : "password"} value={password} maxLength={128} autoComplete="new-password" aria-invalid={!!password && !passwordOk} onChange={(e) => setPassword(e.target.value)} />
                <button type="button" className={s.eye} aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"} onClick={() => setShowPassword(!showPassword)}><Icon name={showPassword ? "eyeOff" : "eye"} size={20} /></button>
              </span>
              <span className={s.help}>Al menos 8 caracteres, con letras y números.</span>
            </label>
            {chosen && (
              <div className={s.summary}>
                <p className={s.summaryTitle}>Plan {chosen.name}</p>
                <p className={s.summaryText}>Gratis hasta el {trialEnd}. Después {bs(chosen.monthlyPrice)} al mes.</p>
              </div>
            )}
            <label className={s.terms}>
              <input type="checkbox" checked={terms} aria-describedby={termsError ? "terms-error" : undefined} onChange={(e) => { setTerms(e.target.checked); setTermsError(false); }} />
              <span>Acepto los Términos y la Política de privacidad.</span>
            </label>
            {!LEGAL.draft && <p className={s.legal}><a href="/terminos" target="_blank" rel="noopener">Términos</a><a href="/privacidad" target="_blank" rel="noopener">Política de privacidad</a></p>}
            {termsError && !terms && <p id="terms-error" role="alert" className={s.bad}>{fleet ? "Para crear tu empresa, acepta los Términos." : "Para crear tu tienda, acepta los Términos."}</p>}
            {error && !emailError && <p role="alert" className={s.error}>{error}</p>}
            <div className={s.actions}><button type="button" className={s.secondaryDesk} onClick={() => setStep(2)}>Volver</button><button type="submit" className={s.primary} disabled={!step3Ok || busy}>{busy ? "Creando…" : fleet ? "Crear mi empresa" : "Crear mi tienda"}</button></div>
          </form>
        </section>
      )}
    </main>
  );
}

function SentScreen({ fleet, email, devConfirmUrl, onChangeEmail }: { fleet: boolean; email: string; devConfirmUrl?: string; onChangeEmail: () => void }) {
  return (
    <main className={s.page}>
      <header className={s.bar}><div className={s.barInner}><a href="/tiendas" className={s.brand}>FastPay</a></div></header>
      <section className={`${s.content} ${s.center}`} aria-labelledby="sent-title">
        <span className={s.mailIcon} aria-hidden="true"><Icon name="mail" size={34} /></span>
        <h1 id="sent-title" className={`${s.title} ${s.titleBig}`}>Revisa tu correo</h1>
        <p className={s.lead}>Enviamos un enlace a {email}. Ábrelo para confirmar tu correo y entrar a {fleet ? "tu empresa" : "tu tienda"}.</p>
        <div className={s.next}>
          <p className={s.summaryTitle}>Cuando entres podrás</p>
          {fleet ? (<>
            <p><Icon name="sparkles" size={20} />Marcar tu base y crear tus zonas con su tarifa</p>
            <p><Icon name="grid" size={20} />Invitar a tus repartidores por su celular</p>
            <p><Icon name="qr" size={20} />Activar tus cobros para que las tiendas te contraten</p>
          </>) : (<>
            <p><Icon name="sparkles" size={20} />Personalizar tu tienda: logo, colores y portada</p>
            <p><Icon name="grid" size={20} />Agregar tus productos con fotos</p>
            <p><Icon name="qr" size={20} />Activar los cobros con QR</p>
          </>)}
        </div>
        <p className={s.note}>¿No llegó? Mira en Spam o Promociones. El enlace vale por 24 horas.</p>
        {devConfirmUrl && <a className={s.link} href={devConfirmUrl.replace(/^https?:\/\/[^/]+/, "")}>Abrir el enlace de prueba</a>}
        <button type="button" className={s.secondary} onClick={onChangeEmail}>Cambiar el correo</button>
      </section>
    </main>
  );
}
