"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";

import {
  type AdminPerson,
  type InitialAdmin,
  type PlatformOperator,
  type PlatformProduct,
  type PriceList,
  type TenantDetail,
  type TenantStatus,
  type TenantSummary,
  platformApi,
} from "../_lib/platform-api";
import { CommissionsCard, PricesPage, ProductsCard, ReasonPanel, SidePanel, StoreCard, SubscriptionCard, type SubscriptionPanel, Card } from "./platform-billing";
import { platformError } from "./platform-errors";
import {
  BUSINESS_STATE, type BusinessState, CATEGORY_LABEL, Credentials, Field, Icon, Menu, PRODUCT_LABEL, businessState, initials, longDate, money, s,
} from "./platform-ui";

const message = platformError;
type View = { page: "list" } | { page: "prices" } | { page: "new" } | { page: "business"; id: string };

function readView(): View {
  if (typeof window === "undefined") return { page: "list" };
  const q = new URLSearchParams(window.location.search);
  const id = q.get("negocio");
  if (id) return { page: "business", id };
  if (q.get("ver") === "precios") return { page: "prices" };
  if (q.get("ver") === "nuevo") return { page: "new" };
  return { page: "list" };
}
function writeView(v: View) {
  const q = v.page === "business" ? `?negocio=${v.id}` : v.page === "prices" ? "?ver=precios" : v.page === "new" ? "?ver=nuevo" : "";
  window.history.pushState(null, "", `${window.location.pathname}${q}`);
}

/* ------------------------------------------------------------------ shell */

function TopBar({ operator, page, go, onLogout }: { operator: PlatformOperator; page: View["page"]; go: (v: View) => void; onLogout: () => void }) {
  const nav: [View, string, boolean][] = [
    [{ page: "list" }, "Negocios", page !== "prices"],
    [{ page: "prices" }, "Precios", page === "prices"],
  ];
  return (
    <header className={s.top}>
      <div className={s.brand}>
        <span className={s.mark} aria-hidden="true"><Icon name="zap" size={18} /></span>
        <span className={s.brandName}>FastPay</span>
        <span className={s.brandArea}>Plataforma</span>
      </div>
      <nav className={s.nav} aria-label="Consola">
        {nav.map(([v, label, on]) => (
          <button key={label} type="button" className={s.navItem} aria-current={on ? "page" : undefined} onClick={() => go(v)}>{label}</button>
        ))}
      </nav>
      <div className={s.account}>
        <span>{operator.displayName}</span>
        <button type="button" className={s.btn} onClick={onLogout}>Salir</button>
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ P1: businesses */

function attentionText(t: TenantSummary): { detail: string; action: string } | null {
  const state = businessState(t);
  if (state === "GRACE" && t.subscription)
    return { detail: `Venció el ${longDate(t.paidUntil!)} y debe ${money(t.monthlyAmount)}. Si no paga, se suspende el ${longDate(t.subscription.suspendsOn)}.`, action: "Registrar pago" };
  if (state === "INCOMPLETE" && !t.hasAdmin)
    return { detail: "Falta el primer administrador. Sin él, nadie puede entrar a configurar la tienda.", action: "Terminar alta" };
  if (state === "INCOMPLETE")
    return { detail: "No tiene productos contratados.", action: "Terminar alta" };
  if (t.commissionDue > 0)
    return { detail: `Tiene ${money(t.commissionDue)} en comisiones por cobrar.`, action: "Ver comisiones" };
  return null;
}

function subscriptionDetail(t: TenantSummary, state: BusinessState) {
  if (state === "INCOMPLETE") return t.hasAdmin ? "Sin productos contratados" : "Falta el primer administrador";
  if (state === "EXEMPT") return "No se cobra";
  if (t.status !== "ACTIVE" && !t.subscription) return "Suspendido a mano";
  if (!t.subscription || !t.paidUntil) return "";
  const { state: sub, daysLeft, suspendsOn } = t.subscription;
  if (sub === "ACTIVE") return `Pagado hasta el ${longDate(t.paidUntil)}`;
  if (sub === "DUE_SOON") return `Vence en ${daysLeft} ${daysLeft === 1 ? "día" : "días"}, el ${longDate(t.paidUntil)}`;
  if (sub === "GRACE") return `Se suspende el ${longDate(suspendsOn)}`;
  return `Venció el ${longDate(t.paidUntil)}`;
}

const FILTERS: BusinessState[] = ["OK", "DUE_SOON", "GRACE", "SUSPENDED", "INCOMPLETE", "EXEMPT"];

function BusinessesPage({ go, onPay }: { go: (v: View) => void; onPay: (id: string) => void }) {
  const [tenants, setTenants] = useState<TenantSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<BusinessState | null>(null);
  const [query, setQuery] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let alive = true;
    platformApi.listTenants().then((r) => { if (alive) { setTenants(r.tenants); setError(null); } }, (e: unknown) => alive && setError(message(e)));
    return () => {
      alive = false;
    };
  }, [revision]);

  const withState = useMemo(() => (tenants ?? []).map((t) => ({ t, state: businessState(t) })), [tenants]);
  const attention = withState.map(({ t }) => ({ t, a: attentionText(t) })).filter((x) => x.a);
  const q = query.trim().toLocaleLowerCase();
  const visible = withState.filter(({ t, state }) => (!filter || state === filter)
    && (!q || `${t.name} ${t.code} ${t.storeSubdomain ?? ""}`.toLocaleLowerCase().includes(q)));
  const count = (f: BusinessState) => withState.filter((x) => x.state === f).length;

  const header = (subtitle: string) => (
    <div className={s.pageHead}>
      <div className={s.grow}>
        <h1 className={s.title}>Negocios</h1>
        <p className={s.subtitle}>{subtitle}</p>
      </div>
      <button type="button" className={s.btnPrimary} onClick={() => go({ page: "new" })}><Icon name="plus" size={18} />Nuevo negocio</button>
    </div>
  );

  if (error && !tenants)
    return (
      <>
        {header("Vuelve a cargar para ver los negocios.")}
        <div role="alert" className={`${s.notice} ${s.bad}`} style={{ alignItems: "center", borderRadius: 20, padding: "16px 24px" }}>
          <Icon name="alert" />
          <span className={s.grow}>No pudimos cargar los negocios. Revisa tu conexión y vuelve a intentar.</span>
          <button type="button" className={s.btnOutline} style={{ borderColor: "var(--primario-texto)", color: "var(--primario-texto)" }} onClick={() => setRevision((r) => r + 1)}>Reintentar</button>
        </div>
      </>
    );
  if (!tenants) return <>{header("Cargando…")}<p role="status" className={s.help}>Cargando negocios…</p></>;
  if (!tenants.length)
    return (
      <>
        {header("Todavía no hay negocios en FastPay.")}
        <div className={s.empty}>
          <span className={s.emptyIcon}><Icon name="store" size={26} /></span>
          <h2 className={s.cardTitle}>Da de alta el primer negocio</h2>
          <p className={s.help} style={{ maxWidth: 460, fontSize: 14 }}>Con «Nuevo negocio» eliges sus productos, creas su primer administrador y le das un subdominio.</p>
        </div>
      </>
    );

  return (
    <>
      {header(`${tenants.length} ${tenants.length === 1 ? "negocio" : "negocios"} en FastPay.${attention.length ? ` ${attention.length} ${attention.length === 1 ? "necesita" : "necesitan"} algo de ti.` : ""}`)}
      {attention.length > 0 && (
        <section className={s.attention} aria-labelledby="attention-title">
          <h2 id="attention-title" className={s.attentionHead}><Icon name="alert" />Necesitan atención</h2>
          {attention.map(({ t, a }) => (
            <div key={t.id} className={s.attentionRow}>
              <div className={s.grow}>
                <p className={s.rowName}>{t.name}</p>
                <p className={s.rowDetail}>{a!.detail}</p>
              </div>
              <button type="button" className={s.btnOutline} onClick={() => (a!.action === "Registrar pago" ? onPay(t.id) : go({ page: "business", id: t.id }))}>
                {a!.action}
              </button>
            </div>
          ))}
        </section>
      )}
      <div className={s.toolbar}>
        <div className={s.filters} role="group" aria-label="Estado">
          <button type="button" className={s.filter} aria-pressed={filter === null} onClick={() => setFilter(null)}>Todos <span>{tenants.length}</span></button>
          {FILTERS.filter((f) => count(f) > 0).map((f) => (
            <button key={f} type="button" className={s.filter} aria-pressed={filter === f} onClick={() => setFilter(filter === f ? null : f)}>
              {BUSINESS_STATE[f].filter} <span>{count(f)}</span>
            </button>
          ))}
        </div>
        <label className={s.searchBox}>
          <Icon name="search" size={18} />
          <input type="search" className={s.search} aria-label="Buscar negocio" placeholder="Nombre, código o subdominio" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>
      <div className={s.tableWrap}>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Negocio</th><th className={s.wideOnly}>Rubro</th><th>Productos</th><th className={`${s.num} ${s.wideOnly}`}>Sucursales</th>
              <th>Suscripción</th><th className={s.num}>Mensual</th><th><span className="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            {visible.map(({ t, state }) => (
              <tr key={t.id}>
                <td>
                  <button type="button" className={s.rowLink} onClick={() => go({ page: "business", id: t.id })}>
                    <span className={s.avatar} aria-hidden="true">{initials(t.name)}</span>
                    <span>
                      <span className={s.rowName} style={{ display: "block" }}>{t.name}</span>
                      <span className={s.meta}>{t.code}, {t.storeSubdomain ? `${t.storeSubdomain}.fastpay.com.bo` : "Sin subdominio"}</span>
                    </span>
                  </button>
                </td>
                <td className={s.wideOnly}>{CATEGORY_LABEL[t.businessCategory ?? "OTROS"] ?? "Otros"}</td>
                <td><div className={s.chips}>{t.products.length ? t.products.map((p) => <span key={p} className={`${s.chip} ${s.chipSoft}`}>{PRODUCT_LABEL[p]}</span>) : <span className={s.meta}>Ninguno</span>}</div></td>
                <td className={`${s.num} ${s.wideOnly}`}>{t.branchCount}</td>
                <td>
                  <span className={`${s.chip} ${BUSINESS_STATE[state].chip}`}>{BUSINESS_STATE[state].label}</span>
                  <p className={s.meta} style={{ marginTop: 4 }}>{subscriptionDetail(t, state)}</p>
                </td>
                <td className={s.num}>{money(t.monthlyAmount)}</td>
                <td className={s.num}>
                  <Menu label={`Más acciones de ${t.name}`} button={<Icon name="more" />} items={[
                    { label: "Ver detalle", onSelect: () => go({ page: "business", id: t.id }) },
                    ...(t.subscription ? [{ label: "Registrar pago", onSelect: () => onPay(t.id) }] : []),
                  ]} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!visible.length && <p className={s.help} style={{ padding: 24 }}>Ningún negocio coincide con la búsqueda.</p>}
      </div>
      <p className={s.help}>Después del vencimiento hay 7 días de gracia; al día siguiente el negocio se suspende solo. El monto mensual es la suma de los productos contratados.</p>
    </>
  );
}

/* ------------------------------------------------------------------ P2: business detail */

const STATUS_LABEL: Record<TenantStatus, string> = { ACTIVE: "Activo", SUSPENDED: "Suspendido", INACTIVE: "Dado de baja" };
const ACTION_TEXT: Record<string, (d: Record<string, unknown>) => string> = {
  TENANT_CREATED: () => "creó el negocio",
  INITIAL_ADMIN_CREATED: () => "creó el primer administrador",
  TENANT_STATUS_CHANGED: (d) => `cambió el estado a ${STATUS_LABEL[d.status as TenantStatus]?.toLowerCase() ?? "otro"}${typeof d.reason === "string" ? `: ${d.reason}` : ""}`,
  TENANT_PRODUCTS_CHANGED: () => "cambió los productos contratados",
  PAYMENT_RECORDED: (d) => `registró un pago de ${money(Number(d.amount ?? 0))}`,
  PAYMENT_VOIDED: (d) => `anuló un pago${typeof d.reason === "string" ? `: ${d.reason}` : ""}`,
  SUBSCRIPTION_ASSIGNED: () => "cambió la fecha o el monto de la suscripción",
  SUBSCRIPTION_EXEMPTED: () => "dejó el negocio exento",
  TENANT_AUTO_SUSPENDED: () => "se suspendió solo por falta de pago",
  TENANT_AUTO_REACTIVATED: () => "se reactivó solo al registrar el pago",
  BUSINESS_CATEGORY_CHANGED: () => "cambió el rubro",
  STORE_SUBDOMAIN_CHANGED: () => "cambió el subdominio",
};
const activity = (e: TenantDetail["audit"][number]) => {
  const text = ACTION_TEXT[e.action]?.(e.details ?? {}) ?? e.action.toLowerCase().replace(/_/g, " ");
  return e.actor ? `${e.actor} ${text}` : `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
};

const emptyAdmin: AdminPerson = { firstName: "", lastName: "", identityDocument: "", phone: "", email: "" };

function AdminForm({ submitLabel, onSubmit }: { submitLabel: string; onSubmit: (admin: AdminPerson) => Promise<void> }) {
  const [admin, setAdmin] = useState<AdminPerson>(emptyAdmin);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof AdminPerson) => (e: { target: { value: string } }) => setAdmin((a) => ({ ...a, [k]: e.target.value }));
  return (
    <form
      style={{ display: "flex", flexDirection: "column", gap: 20, flex: 1 }}
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        onSubmit(admin).catch((err: unknown) => { setError(message(err)); setBusy(false); });
      }}
    >
      <div className={s.grid2}>
        <Field label="Nombre"><input className={s.input} required maxLength={80} value={admin.firstName} onChange={set("firstName")} /></Field>
        <Field label="Apellido"><input className={s.input} required maxLength={80} value={admin.lastName} onChange={set("lastName")} /></Field>
        <Field label="Carnet de identidad"><input className={s.input} maxLength={40} value={admin.identityDocument ?? ""} onChange={set("identityDocument")} /></Field>
        <Field label="Teléfono (opcional)"><input className={s.input} maxLength={40} value={admin.phone ?? ""} onChange={set("phone")} /></Field>
      </div>
      <Field label="Correo (opcional)" help="Solo para avisos. No sirve para entrar."><input className={s.input} type="email" maxLength={160} value={admin.email ?? ""} onChange={set("email")} /></Field>
      {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      <div className={s.panelFoot}><button type="submit" className={s.btnPrimary} disabled={busy}>{busy ? "Creando…" : submitLabel}</button></div>
    </form>
  );
}

function BusinessPage({ id, go, payFirst, onPaid }: { id: string; go: (v: View) => void; payFirst: boolean; onPaid: () => void }) {
  const [tenant, setTenant] = useState<TenantDetail | null>(null);
  const [prices, setPrices] = useState<PriceList | null>(null);
  const [state, setState] = useState<{ label: string; chip: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<SubscriptionPanel>(payFirst ? "pay" : null);
  const [other, setOther] = useState<"suspend" | "admin" | "category" | null>(null);
  const [credentials, setCredentials] = useState<InitialAdmin | null>(null);
  const [revision, setRevision] = useState(0);
  const [cardsKey, setCardsKey] = useState(0);

  useEffect(() => {
    let alive = true;
    platformApi.getTenant(id).then((t) => alive && setTenant(t), (e: unknown) => alive && setError(message(e)));
    platformApi.listTenants().then((r) => {
      const t = r.tenants.find((x) => x.id === id);
      if (alive && t) { const st = BUSINESS_STATE[businessState(t)]; setState({ label: st.label, chip: st.chip }); }
    }, () => undefined);
    return () => {
      alive = false;
    };
  }, [id, revision]);
  useEffect(() => {
    platformApi.getPrices().then(setPrices, () => undefined);
  }, []);

  const refresh = useCallback(() => setRevision((r) => r + 1), []);
  const back = <button type="button" className={s.back} onClick={() => go({ page: "list" })}><Icon name="back" size={18} />Negocios</button>;
  if (!tenant)
    return <>{back}{error ? <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p> : <p role="status" className={s.help}>Cargando el negocio…</p>}</>;

  const branchStaff = tenant.branches.reduce((n, b) => n + b.staffCount, 0);
  const created = new Date(tenant.createdAt).toLocaleDateString("es-BO", { day: "numeric", month: "long", year: "numeric" });
  const menu = [
    ...(branchStaff === 0 ? [{ label: "Crear primer administrador", onSelect: () => setOther("admin") }] : []),
    { label: "Cambiar rubro", onSelect: () => setOther("category") },
    tenant.status === "ACTIVE"
      ? { label: "Suspender", danger: true, onSelect: () => setOther("suspend") }
      : { label: "Reactivar", onSelect: () => void platformApi.setStatus(tenant.id, "ACTIVE", "Reactivado desde la consola").then((t) => { setTenant(t); refresh(); }, (e: unknown) => setError(message(e))) },
  ];

  return (
    <>
      {back}
      <div className={s.detailHead}>
        <span className={s.bigAvatar} aria-hidden="true">{initials(tenant.name)}</span>
        <div className={s.grow}>
          <div className={s.titleLine}>
            <h1 className={s.title}>{tenant.name}</h1>
            {state && <span className={`${s.chip} ${state.chip}`}>{state.label}</span>}
          </div>
          <p className={s.help} style={{ fontSize: 14 }}>
            {tenant.code}, {tenant.storeSubdomain ? `${tenant.storeSubdomain}.fastpay.com.bo` : "sin subdominio"}, {CATEGORY_LABEL[tenant.businessCategory ?? "OTROS"] ?? "Otros"}. En FastPay desde el {created}.
          </p>
        </div>
        <Menu label="Más acciones" button="Más acciones" items={menu} />
        <button type="button" className={s.btnPrimary} onClick={() => setPanel("pay")}>Registrar pago</button>
      </div>
      {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      {credentials && <Credentials admin={credentials} onDone={() => setCredentials(null)} />}
      <div className={s.columns}>
        <div className={s.stack}>
          <SubscriptionCard key={`sub${cardsKey}`} tenant={tenant} prices={prices} panel={panel} setPanel={setPanel} onChanged={() => { refresh(); onPaid(); }} />
          <CommissionsCard key={`com${cardsKey}`} tenantId={tenant.id} onChanged={refresh} />
        </div>
        <div className={s.stack}>
          <ProductsCard tenant={tenant} prices={prices} onSaved={(t) => { setTenant(t); setCardsKey((k) => k + 1); refresh(); }} />
          <StoreCard tenant={tenant} onSaved={(t) => { setTenant(t); refresh(); }} />
          <Card title="Sucursales y equipo">
            <div className={s.cardBody}>
              <div className={s.list}>
                {tenant.branches.map((b) => (
                  <div key={b.id} className={s.listRow}>
                    <div className={s.grow}>
                      <p className={s.rowName} style={{ fontSize: 14 }}>{b.name}</p>
                      <p className={s.help}>{b.code}, {b.staffCount} {b.staffCount === 1 ? "persona" : "personas"}</p>
                    </div>
                  </div>
                ))}
              </div>
              {branchStaff === 0 && <button type="button" className={s.btnOutline} style={{ alignSelf: "flex-start" }} onClick={() => setOther("admin")}>Crear primer administrador</button>}
            </div>
          </Card>
          <Card title="Actividad">
            <div className={s.cardBody}>
              {tenant.audit.length ? (
                <ul className={s.list} style={{ listStyle: "none", margin: 0, padding: 0 }}>
                  {tenant.audit.slice(0, 8).map((e, i) => (
                    <li key={i} className={s.listRow} style={{ flexDirection: "column", alignItems: "flex-start", gap: 2 }}>
                      <span className={s.value}>{activity(e)}</span>
                      <span className={s.help}>{new Date(e.at).toLocaleDateString("es-BO", { day: "numeric", month: "long" })}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className={s.help}>Sin actividad todavía.</p>}
            </div>
          </Card>
        </div>
      </div>
      {other === "suspend" && (
        <ReasonPanel
          title={`Suspender ${tenant.name}`}
          help="Cierra al instante las sesiones del personal y bloquea su acceso, la tienda y los pedidos. Reactivar lo devuelve todo."
          action="Suspender"
          danger
          onClose={() => setOther(null)}
          onConfirm={async (reason) => { setTenant(await platformApi.setStatus(tenant.id, "SUSPENDED", reason)); setOther(null); refresh(); }}
        />
      )}
      {other === "admin" && (
        <SidePanel title="Primer administrador" help="Es quien entra primero a Administración para cargar productos, equipo y la tienda." onClose={() => setOther(null)}>
          <AdminForm submitLabel="Crear administrador" onSubmit={async (admin) => { setCredentials(await platformApi.createInitialAdmin(tenant.id, admin)); setOther(null); refresh(); }} />
        </SidePanel>
      )}
      {other === "category" && (
        <SidePanel title="Rubro del negocio" help="Ordena la tienda en el directorio de la app." onClose={() => setOther(null)}>
          <div className={s.segmented}>
            {Object.entries(CATEGORY_LABEL).map(([k, l]) => (
              <button key={k} type="button" className={s.option} aria-pressed={(tenant.businessCategory ?? "OTROS") === k}
                onClick={() => void platformApi.setCategory(tenant.id, k).then((t) => { setTenant(t); setOther(null); refresh(); }, (e: unknown) => setError(message(e)))}>
                {l}
              </button>
            ))}
          </div>
        </SidePanel>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ new business (until P4) */

function NewBusinessPage({ go }: { go: (v: View) => void }) {
  const [form, setForm] = useState({ code: "", name: "", branchCode: "CENTRAL", branchName: "Sucursal Central" });
  const [products, setProducts] = useState<PlatformProduct[]>(["COMMERCE"]);
  const [created, setCreated] = useState<(TenantDetail & { initialAdmin: InitialAdmin }) | null>(null);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggle = (p: PlatformProduct) => setProducts((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));

  if (created)
    return (
      <div style={{ maxWidth: 640, display: "flex", flexDirection: "column", gap: 20 }}>
        <h1 className={s.title}>Listo, {created.name} ya está en FastPay</h1>
        <Credentials admin={created.initialAdmin} onDone={() => go({ page: "business", id: created.id })} />
      </div>
    );
  return (
    <>
      <button type="button" className={s.back} onClick={() => go({ page: "list" })}><Icon name="back" size={18} />Negocios</button>
      <div className={s.card} style={{ maxWidth: 720 }}>
        <div className={s.cardHead}><h1 className={s.title} style={{ fontSize: 24 }}>Nuevo negocio</h1></div>
        <div className={s.cardBody}>
          <div className={s.grid2}>
            <Field label="Nombre del negocio" help="Como lo conocen sus clientes."><input className={s.input} required maxLength={150} value={form.name} onChange={set("name")} /></Field>
            <Field label="Código" help="De 2 a 30 letras o números; puedes usar guion. No se puede cambiar después."><input className={s.input} required maxLength={30} value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} /></Field>
            <Field label="Nombre de la sucursal"><input className={s.input} required maxLength={150} value={form.branchName} onChange={set("branchName")} /></Field>
            <Field label="Código de la sucursal"><input className={s.input} required maxLength={30} value={form.branchCode} onChange={(e) => setForm((f) => ({ ...f, branchCode: e.target.value.toUpperCase() }))} /></Field>
          </div>
          <div className={s.field} role="group" aria-label="Productos contratados">
            Productos contratados
            <div className={s.segmented}>
              {(Object.keys(PRODUCT_LABEL) as PlatformProduct[]).map((p) => (
                <button key={p} type="button" className={s.option} aria-pressed={products.includes(p)} onClick={() => toggle(p)}>{PRODUCT_LABEL[p]}</button>
              ))}
            </div>
          </div>
          <h2 className={s.cardTitle}>Administrador del negocio</h2>
          <AdminForm
            submitLabel="Crear negocio"
            onSubmit={async (admin) => {
              if (!products.length) throw new Error("Elige al menos un producto.");
              setCreated(await platformApi.createTenant({ ...form, timezone: "America/La_Paz", products, admin }));
            }}
          />
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ sign-in */

function Login({ onDone }: { onDone: (op: PlatformOperator) => void }) {
  const [mode, setMode] = useState<"login" | "bootstrap">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [opsKey, setOpsKey] = useState("");
  const [created, setCreated] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "login") onDone((await platformApi.login(email, password)).operator);
      else {
        const r = await platformApi.bootstrap(opsKey, email, name);
        setCreated(r.temporaryPassword);
        setOpsKey("");
        setMode("login");
      }
    } catch (e) {
      setError(mode === "login" && !(e instanceof Error && /intentos/i.test(message(e))) ? "El correo o la contraseña no coinciden. Revisa e intenta de nuevo." : message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={s.center}>
      <form onSubmit={submit} className={s.loginCard}>
        <div className={s.brand}>
          <span className={s.mark} style={{ width: 36, height: 36 }} aria-hidden="true"><Icon name="zap" /></span>
          <span className={s.brandName} style={{ fontSize: 20 }}>FastPay</span>
          <span className={s.brandArea} style={{ fontSize: 15 }}>Plataforma</span>
        </div>
        <div>
          <h1 className={s.title} style={{ fontSize: 24 }}>{mode === "login" ? "Entra a la consola" : "Primer operador"}</h1>
          <p className={s.help} style={{ fontSize: 14, marginTop: 6 }}>Solo para el equipo de FastPay. Los negocios entran desde su Administración.</p>
        </div>
        {created && <p role="status" className={`${s.notice} ${s.ok}`}>Operador creado. Tu contraseña temporal es {created}. Cópiala: no se vuelve a mostrar.</p>}
        <Field label="Correo"><input className={s.input} type="email" required autoComplete="username" aria-invalid={!!error} aria-describedby={error ? "login-error" : undefined} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        {mode === "login" ? (
          <Field label="Contraseña"><input className={s.input} type="password" required autoComplete="current-password" aria-invalid={!!error} aria-describedby={error ? "login-error" : undefined} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        ) : (
          <>
            <Field label="Tu nombre"><input className={s.input} required value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="Clave de operaciones del servidor"><input className={s.input} type="password" required autoComplete="off" value={opsKey} onChange={(e) => setOpsKey(e.target.value)} /></Field>
          </>
        )}
        {error && <p id="login-error" role="alert" className={`${s.notice} ${s.bad}`}><Icon name="alert" size={18} />{error}</p>}
        <button type="submit" className={s.btnPrimary} disabled={busy}>{mode === "login" ? "Entrar" : "Crear operador"}</button>
        <button type="button" className={s.linkBtn} onClick={() => { setMode(mode === "login" ? "bootstrap" : "login"); setError(null); }}>
          {mode === "login" ? "Primera vez: crear el primer operador" : "Ya tengo acceso"}
        </button>
      </form>
    </main>
  );
}

function ChangePassword({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <main className={s.center}>
      <form
        className={s.loginCard}
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          platformApi.changePassword(current, next).then(onDone, (err: unknown) => setError(message(err))).finally(() => setBusy(false));
        }}
      >
        <h1 className={s.title} style={{ fontSize: 24 }}>Elige tu contraseña</h1>
        <p className={s.help} style={{ fontSize: 14 }}>Tu contraseña temporal sirve una sola vez.</p>
        <Field label="Contraseña temporal"><input className={s.input} type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
        <Field label="Nueva contraseña" help="Mínimo 12 caracteres."><input className={s.input} type="password" required minLength={12} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
        <button type="submit" className={s.btnPrimary} disabled={busy}>Guardar contraseña</button>
      </form>
    </main>
  );
}

/* ------------------------------------------------------------------ root */

function Console({ operator, onLogout }: { operator: PlatformOperator; onLogout: () => void }) {
  const [view, setView] = useState<View>(readView);
  const [payFirst, setPayFirst] = useState(false);
  const go = useCallback((v: View) => {
    writeView(v);
    setPayFirst(false);
    setView(v);
    window.scrollTo(0, 0);
  }, []);
  useEffect(() => {
    const pop = () => setView(readView());
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);

  return (
    <div className={s.shell}>
      <TopBar operator={operator} page={view.page} go={go} onLogout={onLogout} />
      <main className={s.body}>
        {view.page === "list" && <BusinessesPage go={go} onPay={(id) => { go({ page: "business", id }); setPayFirst(true); }} />}
        {view.page === "prices" && <PricesPage />}
        {view.page === "new" && <NewBusinessPage go={go} />}
        {view.page === "business" && <BusinessPage key={view.id} id={view.id} go={go} payFirst={payFirst} onPaid={() => setPayFirst(false)} />}
      </main>
    </div>
  );
}

export default function PlatformConsole() {
  const [operator, setOperator] = useState<PlatformOperator | null | undefined>(undefined);
  const check = useCallback(() => {
    platformApi.me().then(
      (r) => setOperator(r.operator),
      // Any failure (401 or the console being unreachable) shows the sign-in form.
      () => setOperator(null),
    );
  }, []);
  useEffect(check, [check]);

  if (operator === undefined) return <main className={`${s.shell} ${s.center}`}><p role="status" className={s.help}>Cargando…</p></main>;
  if (!operator) return <div className={s.shell}><Login onDone={setOperator} /></div>;
  if (operator.passwordChangeRequired) return <div className={s.shell}><ChangePassword onDone={check} /></div>;
  return <Console operator={operator} onLogout={() => void platformApi.logout().finally(() => setOperator(null))} />;
}
