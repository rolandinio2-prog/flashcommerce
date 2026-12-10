"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

import type { OfferedService } from "../../../lib/flash-api";
import { defaultOfferedFor, servicesFor } from "../../../lib/offered-services";
import { type AdminPerson, type InitialAdmin, type PlatformProduct, type PriceList, type TenantDetail, platformApi } from "../_lib/platform-api";
import { addDays, addMonths, today } from "./platform-billing";
import { platformError } from "./platform-errors";
import { CATEGORY_LABEL, Credentials, Field, Icon, PRODUCT_LABEL, longDate, money, s } from "./platform-ui";

/* P4 «Nuevo negocio»: a five-step guided setup (design/platform, page «P4 Alta»). */

type Billing = "TRIAL" | "PAY_NOW" | "EXEMPT";
type Step = 1 | 2 | 3 | 4 | 5;

const STEPS: [Step, string, string][] = [
  [1, "Negocio", "Nombre, código y rubro"],
  [2, "Productos y cobro", "Qué contrata y cuánto paga"],
  [3, "Primera sucursal", "Dónde atiende"],
  [4, "Administrador", "Quién configura la tienda"],
  [5, "Revisar y crear", "Último vistazo"],
];
const PRODUCTS: [PlatformProduct, string][] = [
  ["COMMERCE", "Tienda, pedidos y caja"],
  ["DELIVERY", "Envíos con repartidores propios y seguimiento"],
  ["LIVE", "Transmisiones en vivo y videos de productos"],
];
const CODE = /^[A-Z0-9][A-Z0-9-]{1,29}$/;
const SUBDOMAIN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const DOMAIN = ".fastpay.com.bo";

const trialUntil = () => addDays(addMonths(today(), 1), -1);
const listJoin = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`);

interface Created {
  tenant: TenantDetail;
  admin: InitialAdmin | null;
  adminError: string | null;
  issues: string[];
}

export function NewBusinessWizard({ onCancel, onOpen }: { onCancel: () => void; onOpen: (id: string, pay: boolean) => void }) {
  const [step, setStep] = useState<Step>(1);
  const [reached, setReached] = useState<Step>(1);
  const [tried, setTried] = useState<Set<Step>>(new Set());
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [subdomain, setSubdomain] = useState("");
  const [subTouched, setSubTouched] = useState(false);
  const [category, setCategory] = useState<string | null>(null);
  const [products, setProducts] = useState<PlatformProduct[]>(["COMMERCE"]);
  // P5: null = the usual services for the rubro, until the operator changes one.
  const [chosen, setChosen] = useState<OfferedService[] | null>(null);
  const services = (chosen ?? defaultOfferedFor(category)).filter((k) =>
    servicesFor(category).some((x) => x.key === k) && (k !== "DELIVERY" || products.includes("DELIVERY")));
  const toggleService = (k: OfferedService) =>
    setChosen(services.includes(k) ? services.filter((x) => x !== k) : [...services, k]);
  const [billing, setBilling] = useState<Billing>("TRIAL");
  const [branchName, setBranchName] = useState("Sucursal Central");
  const [branchCode, setBranchCode] = useState("CENTRAL");
  const [admin, setAdmin] = useState<AdminPerson>({ firstName: "", lastName: "", identityDocument: "", phone: "", email: "" });
  const [prices, setPrices] = useState<PriceList | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Created | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    platformApi.getPrices().then(setPrices, () => undefined);
  }, []);
  useEffect(() => {
    heading.current?.focus();
  }, [step, created]);

  const monthly = products.reduce((n, p) => n + (prices?.prices[p] ?? 0), 0);
  const adminName = `${admin.firstName.trim()} ${admin.lastName.trim()}`.trim();

  const problems: Record<Step, Record<string, string>> = {
    1: {
      ...(!name.trim() ? { name: "Escribe el nombre del negocio." } : {}),
      ...(!CODE.test(code) ? { code: code ? "De 2 a 30 letras o números; puede llevar guion." : "Escribe el código." } : {}),
      ...(subdomain && !SUBDOMAIN.test(subdomain) ? { subdomain: "Solo minúsculas, números y guion." } : {}),
      ...(!category ? { category: "Elige el rubro." } : {}),
    },
    2: products.length ? {} : { products: "Elige al menos un producto." },
    3: {
      ...(!branchName.trim() ? { branchName: "Escribe el nombre de la sucursal." } : {}),
      ...(!CODE.test(branchCode) ? { branchCode: "De 2 a 30 letras o números; puede llevar guion." } : {}),
    },
    4: {
      ...(!admin.firstName.trim() ? { firstName: "Falta el nombre." } : {}),
      ...(!admin.lastName.trim() ? { lastName: "Falta el apellido." } : {}),
      ...(admin.email && !/^\S+@\S+\.\S+$/.test(admin.email) ? { email: "Revisa el correo." } : {}),
    },
    5: {},
  };
  const err = (st: Step, k: string) => (tried.has(st) ? problems[st][k] ?? null : null);

  const goTo = (st: Step) => { setStep(st); setError(null); };
  function next() {
    setTried((t) => new Set(t).add(step));
    if (Object.keys(problems[step]).length) return;
    const n = (step + 1) as Step;
    setReached((r) => (n > r ? n : r));
    goTo(n);
  }

  function toggleProduct(p: PlatformProduct) {
    setProducts((cur) => {
      if (cur.includes(p)) return p === "COMMERCE" ? [] : cur.filter((x) => x !== p);
      return p === "COMMERCE" ? [...cur, p] : Array.from(new Set<PlatformProduct>(["COMMERCE", ...cur, p]));
    });
  }

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const r = await platformApi.createTenant({
        code, name: name.trim(), branchCode, branchName: branchName.trim(), timezone: "America/La_Paz", products,
        admin: { ...admin, email: admin.email?.trim() || undefined, phone: admin.phone?.trim() || undefined, identityDocument: admin.identityDocument?.trim() || undefined },
      });
      const issues: string[] = [];
      const attempt = async (what: string, run: () => Promise<unknown>) => {
        try { await run(); } catch (e) { issues.push(`${what}: ${platformError(e)}`); }
      };
      let tenant: TenantDetail = r;
      if (subdomain) await attempt("El subdominio no se guardó", async () => { tenant = await platformApi.setSubdomain(r.id, subdomain); });
      if (category) await attempt("El rubro no se guardó", async () => { tenant = await platformApi.setCategory(r.id, category); });
      await attempt("Los servicios no se guardaron", async () => { tenant = await platformApi.setServices(r.id, services); });
      if (billing !== "EXEMPT")
        await attempt("El cobro no se configuró", () => platformApi.assignSubscription(r.id, {
          // «Registrar el primer pago ahora»: paid until yesterday, so the payment counts from today.
          paidUntil: billing === "TRIAL" ? trialUntil() : addDays(today(), -1),
          monthlyPriceOverride: null,
        }));
      setCreated({ tenant, admin: r.initialAdmin, adminError: r.adminError, issues });
    } catch (e) {
      setError(platformError(e));
    } finally {
      setBusy(false);
    }
  }

  const store = subdomain ? `${subdomain}${DOMAIN}` : null;
  const billingText = billing === "TRIAL" ? `Empieza con un mes de prueba hasta el ${longDate(trialUntil())}.` : billing === "PAY_NOW" ? "El primer pago se registra al crear." : "Exento de pago.";
  const summary: [string, string][] = [
    ["Negocio", name.trim() ? `${name.trim()}${code ? `, ${code}` : ""}` : "Falta"],
    ["Tienda", store ?? "Sin subdominio"],
    ["Productos", reached > 1 && products.length ? `${listJoin(products.map((p) => PRODUCT_LABEL[p]))}, ${money(monthly)} al mes` : "Falta elegir"],
    ["Primera sucursal", reached > 3 ? `${branchName.trim()}, ${branchCode}` : "Falta"],
    ["Administrador", reached > 4 ? adminName : tried.has(4) && problems[4].lastName ? "Falta el apellido" : "Falta"],
  ];

  const steps = (
    <nav aria-label="Pasos del alta">
      <ol className={s.steps}>
        {STEPS.map(([n, title, help]) => {
          const done = created || n < step;
          return (
            <li key={n}>
              <button type="button" className={s.step} aria-current={!created && n === step ? "step" : undefined} disabled={!!created || n > reached} onClick={() => goTo(n)}>
                <span className={`${s.stepNum} ${done ? s.stepDone : ""}`} aria-hidden="true">{done ? <Icon name="check" size={16} /> : n}</span>
                <span className={s.grow}>
                  <span className={s.stepTitle}>{title}</span>
                  <span className={s.help}>{help}</span>
                </span>
                {done && <span className={s.srOnly}>, listo</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );

  const intro = (
    <div className={s.wizardIntro}>
      <button type="button" className={s.back} onClick={onCancel}><Icon name="back" size={18} />Negocios</button>
      <h1 className={s.title}>{created ? "Negocio creado" : "Nuevo negocio"}</h1>
      <p className={s.help} style={{ fontSize: 14 }}>
        {created
          ? created.adminError || created.issues.length
            ? `El negocio quedó creado; falta terminar algunos pasos. Aparece en la lista${created.admin ? "" : " como «Sin terminar» hasta que tenga administrador"}.`
            : "Todo quedó guardado. Ya aparece en la lista de negocios."
          : "Unos 5 minutos. Puedes volver a cualquier paso antes de crear."}
      </p>
      {steps}
    </div>
  );

  if (created) {
    const { tenant, admin: cred, adminError, issues } = created;
    const pay = billing === "PAY_NOW" && !issues.some((i) => i.startsWith("El cobro"));
    const firstName = cred?.displayName.split(" ")[0] ?? "El administrador";
    const nextSteps = (
      <div className={s.stack} style={{ gap: 8 }}>
        <h2 className={s.cardTitle}>Lo que sigue</h2>
        <ol className={s.nextList}>
          <li>{firstName} entra a Administración con su usuario y elige su clave.</li>
          <li>Carga productos, fotos y su equipo.</li>
          <li>Personaliza la tienda en Administración, Tienda, y la publica.</li>
        </ol>
      </div>
    );
    return (
      <div className={s.wizard}>
        {intro}
        <section className={`${s.card} ${s.wizardMain}`} aria-labelledby="wizard-title">
          <div className={s.cardBody} style={{ gap: 24 }}>
            <div>
              <h2 id="wizard-title" ref={heading} tabIndex={-1} className={s.title} style={{ fontSize: 24 }}>Listo, {tenant.name} ya está en FastPay</h2>
              <p className={s.help} style={{ fontSize: 14, marginTop: 6 }}>
                {tenant.storeSubdomain ? `Su tienda está en ${tenant.storeSubdomain}${DOMAIN} y abre cuando tenga productos.` : "Todavía no tiene subdominio; lo asignas desde su detalle."}
              </p>
            </div>
            {(adminError || issues.length > 0) && (
              <div role="alert" className={`${s.notice} ${s.bad}`} style={{ flexDirection: "column", alignItems: "flex-start" }}>
                {adminError && <p>No se creó el administrador: {adminError} Agrégalo desde el detalle del negocio.</p>}
                {issues.map((i) => <p key={i}>{i}. Termínalo desde el detalle del negocio.</p>)}
              </div>
            )}
            {cred ? (
              <Credentials admin={cred} after={nextSteps} onDone={() => onOpen(tenant.id, pay)} />
            ) : (
              <>
                {nextSteps}
                <div className={s.actions}>
                  <button type="button" className={s.btnPrimary} onClick={() => onOpen(tenant.id, pay)}>{adminError ? "Agregar administrador" : "Ir al negocio"}</button>
                </div>
              </>
            )}
          </div>
        </section>
      </div>
    );
  }

  const setA = (k: keyof AdminPerson) => (e: { target: { value: string } }) => setAdmin((a) => ({ ...a, [k]: e.target.value }));
  const input = (st: Step, k: string, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input className={s.input} aria-invalid={!!err(st, k)} {...props} />
  );

  let body: ReactNode;
  if (step === 1)
    body = (
      <>
        <Field label="Nombre del negocio" error={err(1, "name")} help="Como lo conocen sus clientes. Se ve en la tienda.">
          {input(1, "name", { maxLength: 150, value: name, autoComplete: "off", onChange: (e) => setName(e.target.value) })}
        </Field>
        <div className={s.grid2}>
          <Field label="Código" error={err(1, "code")} help="De 2 a 30 letras o números; puedes usar guion. No se puede cambiar después.">
            {input(1, "code", {
              maxLength: 30, value: code, autoComplete: "off",
              onChange: (e) => {
                const v = e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "");
                setCode(v);
                if (!subTouched) setSubdomain(v.toLowerCase().replace(/^-+|-+$/g, ""));
              },
            })}
          </Field>
          <Field label="Subdominio de la tienda" error={err(1, "subdomain")} help="Minúsculas, números y guion.">
            <span className={s.affix}>
              {input(1, "subdomain", { maxLength: 63, value: subdomain, autoComplete: "off", onChange: (e) => { setSubTouched(true); setSubdomain(e.target.value.toLowerCase()); } })}
              <span className={s.affixText}>{DOMAIN}</span>
            </span>
          </Field>
        </div>
        <div className={s.field} role="group" aria-labelledby="category-label" aria-describedby="category-help">
          <span id="category-label">Rubro</span>
          <div className={s.optionGrid}>
            {Object.entries(CATEGORY_LABEL).map(([k, l]) => (
              <button key={k} type="button" className={s.option} aria-pressed={category === k} onClick={() => setCategory(k)}>{l}</button>
            ))}
          </div>
          {err(1, "category") ? <span id="category-help" className={s.fieldError}>{err(1, "category")}</span> : <span id="category-help" className={s.fieldHelp}>Sirve para ordenar el directorio de tiendas.</span>}
        </div>
      </>
    );
  else if (step === 2)
    body = (
      <>
        <fieldset className={s.fieldset} aria-describedby="products-help">
          <legend className={s.srOnly}>Productos contratados</legend>
          {PRODUCTS.map(([p, help]) => (
            <label key={p} className={s.choice}>
              <input type="checkbox" checked={products.includes(p)} onChange={() => toggleProduct(p)} />
              <span className={s.grow}>
                <span className={s.rowName} style={{ fontSize: 15 }}>{PRODUCT_LABEL[p]}</span>
                <span className={s.help}>{help}</span>
              </span>
              <span className={s.value}>{prices ? `${money(prices.prices[p])} al mes` : ""}</span>
            </label>
          ))}
          {err(2, "products") ? <span id="products-help" className={s.fieldError}>{err(2, "products")}</span> : <span id="products-help" className={s.fieldHelp}>Comercio es la base: Delivery y Live se suman a él.</span>}
        </fieldset>
        {/* Design P5 «Plataforma, nuevo negocio, paso 2 con servicios» (AA3lp): what the business offers, pre-checked by rubro. */}
        <fieldset className={s.fieldset} aria-describedby="services-help">
          <legend className={s.label}>¿Qué ofrece este negocio?</legend>
          <span className={s.fieldHelp}>{category ? `Marcamos lo habitual para el rubro ${CATEGORY_LABEL[category] ?? "elegido"}.` : "Marcamos lo habitual."} Lo que no marques no aparece en su tienda ni en su panel.</span>
          {servicesFor(category).map((x) => {
            const needsProduct = x.product === "DELIVERY" && !products.includes("DELIVERY");
            return (
              <label key={x.key} className={s.choice}>
                <input type="checkbox" checked={services.includes(x.key)} disabled={needsProduct} onChange={() => toggleService(x.key)} />
                <span className={s.grow}>
                  <span className={s.rowName} style={{ fontSize: 15 }}>{x.name}</span>
                  <span className={s.help}>{needsProduct ? "Necesita el producto Delivery." : x.help}</span>
                </span>
                {x.restaurantOnly && <span className={s.tag}>Solo Comida</span>}
                {x.product === "DELIVERY" && !needsProduct && <span className={s.tag}>Incluido en Delivery</span>}
              </label>
            );
          })}
          <span id="services-help" className={s.fieldHelp}>{category === "COMIDA" ? "Se puede cambiar después en la ficha del negocio." : "Si el rubro no es Comida, «Comer en el local» y «Reservas» no se muestran. Se puede cambiar después en la ficha del negocio."}</span>
        </fieldset>
        <div className={s.total}>
          <span className={s.rowName}>Monto mensual</span>
          <span className={s.totalValue}>{money(monthly)}</span>
        </div>
        <fieldset className={s.fieldset}>
          <legend className={s.label}>Cobro</legend>
          {([
            ["TRIAL", "Empieza con un mes de prueba", `Queda pagado hasta el ${longDate(trialUntil())}. El primer pago se registra después.`],
            ["PAY_NOW", "Registrar el primer pago ahora", "Al crear el negocio se abre «Registrar pago»."],
            ["EXEMPT", "Exento de pago", "Para negocios propios o acuerdos especiales."],
          ] as [Billing, string, string][]).map(([v, title, help]) => (
            <label key={v} className={s.choice}>
              <input type="radio" name="billing" checked={billing === v} onChange={() => setBilling(v)} />
              <span className={s.grow}>
                <span className={s.rowName} style={{ fontSize: 15 }}>{title}</span>
                <span className={s.help}>{help}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </>
    );
  else if (step === 3)
    body = (
      <>
        <p className={s.help} style={{ fontSize: 14 }}>El negocio empieza con una sucursal. Puede agregar más después.</p>
        <div className={s.grid2}>
          <Field label="Nombre de la sucursal" error={err(3, "branchName")}>
            {input(3, "branchName", { maxLength: 150, value: branchName, onChange: (e) => setBranchName(e.target.value) })}
          </Field>
          <Field label="Código de la sucursal" error={err(3, "branchCode")} help="Lo usa el personal para entrar. No se puede cambiar después.">
            {input(3, "branchCode", { maxLength: 30, value: branchCode, onChange: (e) => setBranchCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "")) })}
          </Field>
        </div>
        <Field label="Zona horaria" help="La hora con la que se cierran caja y reportes.">
          <input className={s.input} value="Hora de Bolivia" readOnly />
        </Field>
      </>
    );
  else if (step === 4)
    body = (
      <>
        <p className={s.help} style={{ fontSize: 14 }}>Es quien entra primero a Administración para cargar productos, equipo y la tienda. Al crear el negocio verás su usuario y una clave temporal.</p>
        <div className={s.grid2}>
          <Field label="Nombre" error={err(4, "firstName")}>{input(4, "firstName", { maxLength: 80, value: admin.firstName, autoComplete: "off", onChange: setA("firstName") })}</Field>
          <Field label="Apellido" error={err(4, "lastName")}>{input(4, "lastName", { maxLength: 80, value: admin.lastName, autoComplete: "off", onChange: setA("lastName") })}</Field>
          <Field label="Carnet de identidad (opcional)">{input(4, "ci", { maxLength: 40, value: admin.identityDocument ?? "", autoComplete: "off", onChange: setA("identityDocument") })}</Field>
          <Field label="Teléfono (opcional)">{input(4, "phone", { maxLength: 40, inputMode: "tel", value: admin.phone ?? "", autoComplete: "off", onChange: setA("phone") })}</Field>
        </div>
        <Field label="Correo (opcional)" error={err(4, "email")} help="Solo para avisos. No sirve para entrar.">
          {input(4, "email", { type: "email", maxLength: 160, value: admin.email ?? "", autoComplete: "off", onChange: setA("email") })}
        </Field>
      </>
    );
  else {
    const person = [adminName, admin.identityDocument?.trim() && `CI ${admin.identityDocument.trim()}`, admin.phone?.trim() && `teléfono ${admin.phone.trim()}`, admin.email?.trim()].filter(Boolean).join(", ");
    const rows: [Step, string, string][] = [
      [1, "Negocio", `${name.trim()}, código ${code}, rubro ${CATEGORY_LABEL[category ?? "OTROS"]}.${store ? ` Tienda en ${store}.` : " Sin subdominio por ahora."}`],
      [2, "Productos y cobro", `${listJoin(products.map((p) => PRODUCT_LABEL[p]))}, ${money(monthly)} al mes. ${billingText}`],
      [3, "Primera sucursal", `${branchName.trim()}, código ${branchCode}, hora de Bolivia.`],
      [4, "Administrador", `${person}.`],
    ];
    body = (
      <>
        <div className={s.list}>
          {rows.map(([st, title, text]) => (
            <div key={st} className={s.listRow}>
              <div className={s.grow}>
                <p className={s.label}>{title}</p>
                <p className={s.value}>{text}</p>
              </div>
              <button type="button" className={s.btnQuiet} aria-label={`Cambiar ${title.toLowerCase()}`} onClick={() => goTo(st)}>Cambiar</button>
            </div>
          ))}
        </div>
        <p className={s.help}>Primero se crean el negocio, su sucursal y su administrador; después, el subdominio, el rubro y el cobro. Si algo falla, el negocio queda creado y lo terminas desde su detalle.</p>
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      </>
    );
  }

  const titles: Record<Step, string> = { 1: "El negocio", 2: "Productos y cobro", 3: "Primera sucursal", 4: "Administrador del negocio", 5: "Revisa antes de crear" };
  const nextLabel: Record<Step, string> = { 1: "Seguir con productos", 2: "Seguir con la sucursal", 3: "Seguir con el administrador", 4: "Revisar", 5: busy ? "Creando…" : "Crear negocio" };

  return (
    <div className={s.wizard}>
      {intro}
      <form
        className={`${s.card} ${s.wizardMain}`}
        aria-labelledby="wizard-title"
        noValidate
        onSubmit={(e) => { e.preventDefault(); if (step === 5) void create(); else next(); }}
      >
        <div className={s.cardBody} style={{ gap: 20 }}>
          <div>
            <p className={s.label}>Paso {step} de 5</p>
            <h2 id="wizard-title" ref={heading} tabIndex={-1} className={s.title} style={{ fontSize: 24 }}>{titles[step]}</h2>
          </div>
          {body}
          <div className={s.panelFoot}>
            {step === 1
              ? <button type="button" className={s.btn} onClick={onCancel}>Cancelar</button>
              : <button type="button" className={s.btn} onClick={() => goTo((step - 1) as Step)}>Volver</button>}
            <button type="submit" className={s.btnPrimary} disabled={busy}>{nextLabel[step]}</button>
          </div>
        </div>
      </form>
      <aside className={s.summary} aria-labelledby="summary-title">
        <h2 id="summary-title" className={s.cardTitle}>Resumen</h2>
        <dl className={s.summaryList}>
          {summary.map(([k, v]) => (
            <div key={k}>
              <dt className={s.label}>{k}</dt>
              <dd className={v.startsWith("Falta") ? s.help : s.value}>{v}</dd>
            </div>
          ))}
        </dl>
      </aside>
    </div>
  );
}
