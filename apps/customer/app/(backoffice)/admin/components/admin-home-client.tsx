"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  getAdminDevQrPaymentStatus,
  getOperationsCapabilities,
  getStaffSession,
  logoutStaff,
  type OperationsCapabilities,
  type StaffSessionUser,
} from "../../../../lib/flash-api";
import OpsStrip, { offers } from "../../ops/components/ops-strip";
import w2 from "../../ops/components/ops-w2.module.css";
import AdminBranchLocationPanel from "./admin-branch-location-panel";
import AdminBranchOperationsPanel from "./admin-branch-operations-panel";
import AdminDeliveryZones from "./admin-delivery-zones";
import AdminFleetClients from "./admin-fleet-clients";
import AdminShipping from "./admin-shipping";
import AdminSettlements from "./admin-settlements";
import AdminCatalogSetup from "./admin-catalog-setup";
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
import { AdminColumn, AdminHead, AdminIndex, AdminShellContext, AdminViews, SECTIONS, usePhone, type Section } from "./admin-shell";
import a from "./admin-shell.module.css";
import s from "./admin.module.css";

function readSection(): Section | null {
  if (typeof window === "undefined") return null;
  const value = new URLSearchParams(window.location.search).get("section");
  return SECTIONS.some((x) => x.id === value) ? (value as Section) : null;
}

const readProduct = () => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("product") || null);

/** T8: Administración in grouped sections (yK52D, YCSEI) and as a list on a phone (E337Cd). W4: split into sections, inside the shared Ops side strip. */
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
  const [product, setProduct] = useState<string | null>(readProduct);
  const [shipTab, setShipTab] = useState<"city" | "national">("city");
  const phone = usePhone();
  // The open form says here whether it may be left without saving.
  const guardRef = useRef<(() => true | Promise<boolean>) | null>(null);
  // «Atrás» was already confirmed: the next popstate does not ask again.
  const leaving = useRef(false);
  const address = useRef("");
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

  useEffect(() => {
    address.current = window.location.href;
    const back = () => {
      const may = leaving.current || (guardRef.current?.() ?? true);
      leaving.current = false;
      if (may !== true) {
        // The browser already moved: stay on the form while the person answers, and go back only if they leave.
        window.history.pushState(null, "", address.current);
        void may.then((ok) => { if (ok) { leaving.current = true; window.history.back(); } });
        return;
      }
      address.current = window.location.href;
      setSection(readSection());
      setProduct(readProduct());
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  const nav = useMemo(() => {
    const open = (section: Section | null, product: string | null) => {
      const may = guardRef.current?.() ?? true;
      if (may === true) show(section, product);
      else void may.then((ok) => { if (ok) show(section, product); });
    };
    const show = (section: Section | null, product: string | null) => {
      const url = new URL(window.location.href);
      if (section) url.searchParams.set("section", section); else url.searchParams.delete("section");
      if (product) url.searchParams.set("product", product); else url.searchParams.delete("product");
      if (url.href !== window.location.href) window.history.pushState(null, "", url);
      address.current = url.href;
      setSection(section);
      setProduct(product);
      if (section && section !== "plan" && !product) setPlanDrivers(false);
      window.scrollTo(0, 0);
    };
    return {
      go: (next: Section) => { open(next, null); },
      toIndex: () => { open(null, null); },
      openProduct: (id: string | null) => { open("products", id); },
    };
  }, []);
  const { go } = nav;

  async function handleLogout() {
    try { await logoutStaff(); } catch { /* an expired session is already closed */ }
    window.location.href = "/ops";
  }

  if (loading) {
    return <main className={w2.shell}><div className={w2.content}><p role="status" className={w2.subtitle}>Cargando administración…</p></div></main>;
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
  const storeHref = `${capabilities?.store?.origin ?? ""}/tienda/${encodeURIComponent(user.tenantCode)}/${encodeURIComponent(user.branchCode)}`;

  const info = SECTIONS.find((x) => x.id === current)!;
  // On a phone the page opens on the list; with a single section there is nothing to choose.
  const index = phone && sections.length > 1 && !(section && current === section);
  const steps = isAdmin && sells && <AdminFirstSteps key={"first-steps:" + user.tenantCode} go={go} firstName={user.firstName} storeHref={storeHref} />;
  const national = offers(capabilities, "SHIPPING");
  const ownHead: Section[] = ["products", "catalog", "team", "settlements"];

  return (
    <AdminShellContext.Provider value={{ sections, current, go, toIndex: nav.toIndex }}>
      <div className={w2.shell}>
        <OpsStrip tenantCode={user.tenantCode} branchCode={user.branchCode} operator={user} capabilities={capabilities} ordersCount={0} active="ADMIN" onLogout={() => void handleLogout()} />
        <main className={a.body}>
          {sections.length > 1 && <AdminColumn />}
          <div className={a.content}>
            {index ? (
              <AdminIndex store={capabilities?.store} tenantCode={user.tenantCode} branchCode={user.branchCode} hasDrivers={hasDrivers}>{steps}</AdminIndex>
            ) : (
              <>
                {!phone && current === sections[0].id && !product && steps}
                {!ownHead.includes(current) && <AdminHead title={info.label} detail={info.detail} phone={info.phone} />}
                {current === "products" && <AdminProductsSection key={"products:" + user.tenantCode} storeHref={storeHref} open={product} onOpen={nav.openProduct} guardRef={guardRef} />}
                {current === "catalog" && <AdminCatalogSetup key={"catalog:" + user.tenantCode} guardRef={guardRef} />}
                {current === "store" && <AdminStoreDesign key={"store:" + user.tenantCode} storeHref={storeHref} />}
                {current === "branch" && (
                  <div className={`${s.grid} ${s.gridBranch}`}>
                    <AdminBranchOperationsPanel hasDrivers={hasDrivers} key={user.tenantCode + ":" + user.branchCode} />
                    <AdminBranchLocationPanel tenantCode={user.tenantCode} branchCode={user.branchCode} />
                  </div>
                )}
                {current === "receipt" && <AdminReceipt key={"receipt:" + user.tenantCode + ":" + user.branchCode} onOpenBranch={() => go("branch")} />}
                {current === "fleet" && <AdminFleetClients key={"fleet:" + user.tenantCode} onEditZones={() => go("delivery")} />}
                {current === "delivery" && (
                  <div className={a.stack}>
                    {national && <AdminViews label="Envíos" value={shipTab} onChange={setShipTab} options={[{ value: "city", label: "En tu ciudad" }, { value: "national", label: "A otras ciudades" }]} />}
                    {national && shipTab === "national"
                      ? <AdminShipping key={"shipping:" + user.tenantCode + ":" + user.branchCode} />
                      : <AdminDeliveryZones key={"delivery:" + user.tenantCode + ":" + user.branchCode} onOpenLocation={() => go("branch")} onOpenPlan={() => { setPlanDrivers(true); go("plan"); }} />}
                  </div>
                )}
                {current === "team" && <AdminTeam key={teamTab} tab={teamTab} onTab={setTeam} isAdmin={isAdmin} hasDrivers={hasDrivers} dineIn={offers(capabilities, "DINE_IN")} currentUserId={user.userId} onPlan={isAdmin ? () => go("plan") : undefined} />}
                {current === "contacts" && <AdminContacts key={"contacts:" + user.tenantCode} />}
                {current === "promotions" && <AdminPromotions key={"promotions:" + user.tenantCode} onPlan={isAdmin ? () => go("plan") : undefined} />}
                {current === "plan" && <AdminPlan key={"plan:" + user.tenantCode} openDrivers={planDrivers} titled={false} />}
                {current === "payouts" && <AdminPayouts key={"payouts:" + user.tenantCode} />}
                {current === "settlements" && <AdminSettlements key={"settlements:" + user.tenantCode} />}
                {current === "tests" && <AdminDevQrPaymentClient />}
              </>
            )}
          </div>
        </main>
      </div>
    </AdminShellContext.Provider>
  );
}
