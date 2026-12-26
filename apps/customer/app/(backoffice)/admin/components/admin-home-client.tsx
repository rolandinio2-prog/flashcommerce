"use client";

import { useEffect, useState } from "react";

import {
  getAdminDevQrPaymentStatus,
  getOperationsCapabilities,
  getStaffSession,
  logoutStaff,
  type OperationsCapabilities,
  type StaffSessionUser,
} from "../../../../lib/flash-api";
import OpsStrip from "../../ops/components/ops-strip";
import w2 from "../../ops/components/ops-w2.module.css";
import AdminBranchLocationPanel from "./admin-branch-location-panel";
import AdminBranchOperationsPanel from "./admin-branch-operations-panel";
import AdminDeliveryZones from "./admin-delivery-zones";
import AdminFleetClients from "./admin-fleet-clients";
import AdminShipping from "./admin-shipping";
import AdminSettlements from "./admin-settlements";
import { offers } from "../../ops/components/ops-strip";
import AdminCatalogSetup from "./admin-catalog-setup";
import AdminSizeGuides from "./admin-size-guides";
import AdminDevQrPaymentClient from "./admin-dev-qr-payment-client";
import AdminProductsSection from "./admin-products-section";
import AdminStoreDesign from "./admin-store-design";
import AdminFirstSteps from "./admin-first-steps";
import AdminPayouts from "./admin-payouts";
import AdminReceipt from "./admin-receipt";
import AdminPlan from "./admin-plan";
import AdminTeam, { type TeamTab } from "./admin-team";
import AdminContacts from "./admin-contacts";
import AdminPromotions from "./admin-promotions";
import { useStorePromotions } from "@/lib/store-promotions";
import s from "./admin.module.css";

type Section = "catalog" | "products" | "store" | "branch" | "receipt" | "delivery" | "fleet" | "team" | "contacts" | "promotions" | "payouts" | "plan" | "settlements" | "tests";

const SECTIONS: { id: Section; label: string; adminOnly: boolean }[] = [
  { id: "catalog", label: "Catálogo", adminOnly: true },
  { id: "products", label: "Productos y precios", adminOnly: true },
  { id: "store", label: "Tienda", adminOnly: true },
  { id: "branch", label: "Sucursal", adminOnly: true },
  { id: "receipt", label: "Comprobante", adminOnly: true },
  { id: "delivery", label: "Envíos", adminOnly: true },
  { id: "fleet", label: "Clientes", adminOnly: true },
  { id: "team", label: "Equipo", adminOnly: false },
  { id: "contacts", label: "Contactos", adminOnly: false },
  { id: "promotions", label: "Promociones", adminOnly: false },
  { id: "payouts", label: "Cobros", adminOnly: true },
  { id: "plan", label: "Mi plan", adminOnly: true },
  { id: "settlements", label: "Liquidaciones", adminOnly: true },
  { id: "tests", label: "Pagos de prueba", adminOnly: true },
];

function readSection(): Section | null {
  if (typeof window === "undefined") return null;
  const value = new URLSearchParams(window.location.search).get("section");
  return SECTIONS.some((x) => x.id === value) ? (value as Section) : null;
}

/** W4: Administración split into sections, inside the shared Ops side strip. */
export default function AdminHomeClient() {
  const [user, setUser] = useState<StaffSessionUser | null>(null);
  const [capabilities, setCapabilities] = useState<OperationsCapabilities | null>(null);
  const [testsEnabled, setTestsEnabled] = useState(false);
  const [reopened, setReopened] = useState(false);
  // V6: «Activar» in Envíos opens Mi plan with the same «Activar repartidores FastPay» card.
  const [planDrivers, setPlanDrivers] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const promotionsOn = useStorePromotions().enabled;
  const [section, setSection] = useState<Section | null>(readSection);
  const [team, setTeam] = useState<TeamTab | null>(() => (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("team") === "drivers" ? "drivers" : null));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const session = await getStaffSession();
        if (cancelled) return;
        if (session.user.passwordChangeRequired) {
          window.location.href = "/ops";
          return;
        }
        setUser(session.user);
        // A4: a store suspended for not paying only opens «Mi plan»; nothing else answers.
        if (session.user.billingOnly) return;
        const [caps, dev] = await Promise.all([
          getOperationsCapabilities().catch(() => null),
          session.user.role === "ADMIN" ? getAdminDevQrPaymentStatus().catch(() => ({ enabled: false })) : Promise.resolve({ enabled: false }),
        ]);
        if (cancelled) return;
        setCapabilities(caps);
        setTestsEnabled(dev.enabled === true);
      } catch {
        if (!cancelled) setError("Necesitas iniciar sesión con un usuario autorizado.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  async function handleLogout() {
    try { await logoutStaff(); } catch { /* an expired session is already closed */ }
    window.location.href = "/ops";
  }

  if (loading) {
    return <main className={w2.shell}><div className={w2.content}><p className={w2.subtitle}>Cargando administración…</p></div></main>;
  }

  const isAdmin = user?.role === "ADMIN";
  const canOpen = isAdmin || user?.role === "MANAGER";

  if (!user || !canOpen) {
    return (
      <main className={w2.shell}>
        <div className={w2.content}>
          <h1 className={w2.title}>Administración</h1>
          <p className={w2.subtitle}>{error ?? "Tu usuario no puede abrir Administración. Pide acceso a quien administra la tienda."}</p>
          <p style={{ marginTop: 16 }}><a href="/ops" className={s.btn}>Volver a Pedidos</a></p>
        </div>
      </main>
    );
  }

  if (user.billingOnly) {
    const fleetOnly = capabilities?.products ? !capabilities.products.includes("COMMERCE") : false;
    return (
      <main className={w2.shell} style={{ display: "block" }}>
        <div className={w2.content} style={{ maxWidth: 720, margin: "0 auto" }}>
          <header className={w2.head} style={{ marginBottom: 16 }}>
            <div>
              <h1 className={w2.title}>{fleetOnly ? (reopened ? "Tu empresa volvió a recibir envíos" : "Tu empresa de envíos está suspendida") : reopened ? "Tu tienda volvió a abrir" : "Tu tienda está suspendida"}</h1>
              <p className={w2.subtitle}>{fleetOnly ? (reopened ? "Las tiendas ya pueden pedirte envíos." : "Las tiendas no pueden pedirte envíos hasta que pagues tu plan. Al pagar, todo vuelve a abrir.") : reopened ? "Tus clientes ya pueden comprar." : "Tus clientes no pueden comprar hasta que pagues tu plan. Al pagar, todo vuelve a abrir."}</p>
            </div>
            <button type="button" className={s.btn} onClick={() => void handleLogout()}>Cerrar sesión</button>
          </header>
          <AdminPlan key={"plan:" + user.tenantCode} onPaymentPaid={() => setReopened(true)} onPaid={() => { window.location.href = "/ops"; }} />
        </div>
      </main>
    );
  }

  // V6: FastPay drivers (and the cash they collect) come with the DELIVERY product.
  const hasDrivers = capabilities?.products?.includes("DELIVERY") ?? true;
  if (!isAdmin && !hasDrivers) {
    return (
      <main className={w2.shell}>
        <div className={w2.content}>
          <h1 className={w2.title}>Administración</h1>
          <p className={w2.subtitle}>Como encargado gestionas a los repartidores FastPay, y el plan de tu tienda no los incluye. Lo demás lo cambia quien administra la tienda.</p>
          <p style={{ marginTop: 16 }}><a href="/ops" className={s.btn}>Volver a Pedidos</a></p>
        </div>
      </main>
    );
  }

  // E6: a delivery company has DELIVERY without COMMERCE: no catalog, store, contacts or promotions.
  const sells = capabilities?.products?.includes("COMMERCE") ?? true;
  const STORE_ONLY: Section[] = ["catalog", "products", "store", "receipt", "contacts", "promotions", "tests"];
  const sections = SECTIONS.filter((x) => (sells || !STORE_ONLY.includes(x.id)) && (!x.adminOnly || isAdmin) && (x.id !== "tests" || testsEnabled) && (x.id !== "promotions" || promotionsOn) && (x.id !== "fleet" || hasDrivers));
  const current: Section = section && sections.some((x) => x.id === section) ? section : sections[0].id;
  const teamTab: TeamTab = !isAdmin ? "drivers" : hasDrivers ? team ?? "operators" : "operators";
  const storeHref = `/tienda/${encodeURIComponent(user.tenantCode)}/${encodeURIComponent(user.branchCode)}`;

  function go(next: Section) {
    if (next !== "plan") setPlanDrivers(false);
    setSection(next);
    const url = new URL(window.location.href);
    url.searchParams.set("section", next);
    window.history.replaceState(null, "", url);
  }

  return (
    <div className={w2.shell}>
      <OpsStrip tenantCode={user.tenantCode} branchCode={user.branchCode} operator={user} capabilities={capabilities} ordersCount={0} active="ADMIN" onLogout={() => void handleLogout()} />
      <main className={w2.content}>
        <header className={w2.head} style={{ marginBottom: 16 }}>
          <div>
            <h1 className={w2.title}>Administración</h1>
            <p className={w2.subtitle}>{isAdmin ? "Lo que ven tus compradores y cómo trabaja tu sucursal. Los cambios se guardan por sección." : "Como encargado puedes gestionar a los repartidores y los contactos. Lo demás lo cambia quien administra la tienda."}</p>
          </div>
        </header>

        {isAdmin && current !== "payouts" && current !== "plan" && current !== "store" && <AdminFirstSteps key={"first-steps:" + user.tenantCode} go={go} firstName={user.firstName} storeHref={storeHref} />}

        {sections.length > 1 && (
          <nav className={s.sections} aria-label="Secciones de Administración">
            {sections.map((x) => (
              <button key={x.id} type="button" className={s.section} aria-current={current === x.id ? "page" : undefined} ref={current === x.id ? (el) => el?.scrollIntoView({ block: "nearest", inline: "nearest" }) : undefined} onClick={() => go(x.id)}>{x.label}</button>
            ))}
          </nav>
        )}

        {current === "catalog" && <AdminCatalogSetup key={"catalog:" + user.tenantCode} />}
        {current === "catalog" && <AdminSizeGuides key={"size-guides:" + user.tenantCode} />}
        {current === "store" && <AdminStoreDesign key={"store:" + user.tenantCode} storeHref={storeHref} />}
        {current === "products" && <AdminProductsSection key={"products:" + user.tenantCode} />}
        {current === "branch" && (
          <div className={`${s.grid} ${s.gridBranch}`}>
            <AdminBranchOperationsPanel hasDrivers={hasDrivers} key={user.tenantCode + ":" + user.branchCode} />
            <AdminBranchLocationPanel hasDrivers={hasDrivers} tenantCode={user.tenantCode} branchCode={user.branchCode} />
          </div>
        )}
        {current === "receipt" && <AdminReceipt key={"receipt:" + user.tenantCode + ":" + user.branchCode} onOpenBranch={() => go("branch")} />}
        {current === "fleet" && <AdminFleetClients key={"fleet:" + user.tenantCode} onEditZones={() => go("delivery")} />}
        {current === "delivery" && <><AdminDeliveryZones key={"delivery:" + user.tenantCode + ":" + user.branchCode} onOpenLocation={() => go("branch")} onOpenPlan={() => { setPlanDrivers(true); go("plan"); }} />{offers(capabilities, "SHIPPING") && <AdminShipping key={"shipping:" + user.tenantCode + ":" + user.branchCode} />}</>}
        {current === "team" && (
          <div>
            {isAdmin && hasDrivers && (
              <div className={s.filters} role="group" aria-label="Equipo" style={{ width: "fit-content", marginBottom: 16 }}>
                <button type="button" className={s.filter} aria-pressed={teamTab === "operators"} onClick={() => setTeam("operators")}>Operadores</button>
                <button type="button" className={s.filter} aria-pressed={teamTab === "drivers"} onClick={() => setTeam("drivers")}>Repartidores</button>
              </div>
            )}
            <AdminTeam key={teamTab} tab={teamTab} isAdmin={isAdmin} currentUserId={user.userId} onPlan={isAdmin ? () => go("plan") : undefined} />
          </div>
        )}
        {current === "contacts" && <AdminContacts key={"contacts:" + user.tenantCode} />}
        {current === "promotions" && <AdminPromotions key={"promotions:" + user.tenantCode} onPlan={isAdmin ? () => go("plan") : undefined} />}
        {current === "plan" && <AdminPlan key={"plan:" + user.tenantCode} openDrivers={planDrivers} />}
        {current === "payouts" && <AdminPayouts key={"payouts:" + user.tenantCode} />}
        {current === "settlements" && <AdminSettlements key={"settlements:" + user.tenantCode} />}
        {current === "tests" && <AdminDevQrPaymentClient />}
      </main>
    </div>
  );
}
