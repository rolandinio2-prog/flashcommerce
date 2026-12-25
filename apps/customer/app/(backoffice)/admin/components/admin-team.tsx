"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";

import {
  cancelDriverInvitation,
  createDeliveryAdminDriver,
  getDriverPhoneSignIn,
  inviteDeliveryDriver,
  resendDriverInvitation,
  type DeliveryDriverInvitation,
  setDeliveryDriverPayRule,
  createStaffUser,
  getDeliveryAdminDrivers,
  getStaffUsers,
  getSellerPlan,
  resetDeliveryAdminDriverCredentials,
  resetStaffCredentials,
  updateDeliveryAdminDriverProfile,
  updateDeliveryAdminDriverStatus,
  updateStaffUserStatus,
  type DeliveryAdminDriverSummary,
  type StaffRole,
  type StaffUserSummary,
} from "../../../../lib/flash-api";
import { RowMenu } from "./admin-catalog-setup";
import s from "./admin.module.css";
import { formatMoney } from "@/lib/money";

export type TeamTab = "operators" | "drivers";

const ROLES: { value: StaffRole; label: string }[] = [
  { value: "ADMIN", label: "Administrador" },
  { value: "MANAGER", label: "Encargado" },
  { value: "CASHIER", label: "Caja" },
  { value: "KITCHEN", label: "Cocina" },
  { value: "WAITER", label: "Mesero" },
];
const roleLabel = (r: StaffRole) => ROLES.find((x) => x.value === r)?.label ?? r;
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
/** «+591 7 123 4567» for a Bolivian mobile; anything else as it was typed. */
const phoneText = (p: string | null | undefined) => {
  const local = (p ?? "").replace(/\D/g, "").replace(/^591(?=\d{8}$)/, "");
  return /^[67]\d{7}$/.test(local) ? `+591 ${local[0]} ${local.slice(1, 4)} ${local.slice(4)}` : (p ?? "");
};
const fail = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

type Credentials = { name: string; code: string; password: string };
type PayMode = "NONE" | "FIXED_PER_DELIVERY" | "PERCENT_OF_FEE";
type Form = { firstName: string; lastName: string; identityDocument: string; phone: string; email: string; role: StaffRole; vehiclePlate: string; payMode: PayMode; payValue: string };
const EMPTY: Form = { firstName: "", lastName: "", identityDocument: "", phone: "", email: "", role: "CASHIER", vehiclePlate: "", payMode: "FIXED_PER_DELIVERY", payValue: "" };

function CredentialsCard({ value, onClose }: { value: Credentials; onClose: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  async function copy(label: string, text: string) {
    try { await navigator.clipboard.writeText(text); setCopied(label); } catch { setCopied(null); }
  }
  return (
    <section className={s.card} aria-labelledby="credentials-title" style={{ border: "2px solid var(--tinta)" }}>
      <div className={s.cardHead}>
        <h2 id="credentials-title" className={s.cardTitle}>Credenciales de {value.name}</h2>
        <p className={s.help}>Entrégale estos datos. La clave temporal se muestra una sola vez; al entrar tendrá que elegir la suya.</p>
      </div>
      {[["Usuario", value.code], ["Clave temporal", value.password]].map(([label, text]) => (
        <div key={label} className={s.row} style={{ background: "var(--fondo)", borderRadius: 12, padding: "10px 14px" }}>
          <div className={s.grow}>
            <p className={s.help}>{label}</p>
            <p style={{ margin: 0, fontSize: 18, fontWeight: 700, overflowWrap: "anywhere" }}>{text}</p>
          </div>
          <button type="button" className={s.btn} onClick={() => void copy(label, text)}>{copied === label ? "Copiado" : "Copiar"}</button>
        </div>
      ))}
      <button type="button" className={s.btnPrimary} onClick={onClose}>Listo, ya la entregué</button>
    </section>
  );
}

/** LQ4b: what FastPay pays the driver for each delivery of a QR-paid order. */
function payRule(d: { payMode?: string; payValue?: number }) {
  const v = d.payValue ?? 0;
  if (d.payMode === "FIXED_PER_DELIVERY") return `${formatMoney(v)} por envío`;
  if (d.payMode === "PERCENT_OF_FEE") return `${v} % del envío`;
  if (d.payMode === "SALARY") return "Sueldo, lo pagas tú";
  return "Sin regla de pago";
}

/** W4 «Equipo»: operators and drivers as a table, with the create/edit form beside it. */
export default function AdminTeam({ tab, isAdmin, currentUserId, onPlan }: { tab: TeamTab; isAdmin: boolean; currentUserId: string; onPlan?: () => void }) {
  const [users, setUsers] = useState<StaffUserSummary[] | null>(null);
  const [drivers, setDrivers] = useState<DeliveryAdminDriverSummary[] | null>(null);
  const [invites, setInvites] = useState<DeliveryDriverInvitation[]>([]);
  // E6 (design ySgsV): the plan's driver cap; at the cap the invite form gives way to a card.
  const [limit, setLimit] = useState<{ max: number | null; used: number; planName: string | null } | null>(null);
  const [bigger, setBigger] = useState<{ name: string; monthlyPrice: number } | null>(null);
  // FastPay Envíos E1 (design zdUnk): with the phone sign-in on, drivers are invited by phone, not given a password.
  const [phoneSignIn, setPhoneSignIn] = useState(false);
  const [form, setForm] = useState<Form>(EMPTY);
  const [editing, setEditing] = useState<DeliveryAdminDriverSummary | null>(null);
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const operators = tab === "operators" && isAdmin;

  const load = useCallback(() => (operators
    ? getStaffUsers().then((r) => setUsers(r.users))
    : getDeliveryAdminDrivers().then((r) => { setDrivers(r.drivers); setInvites(r.invitations ?? []); setLimit(r.limit ?? null); })
  ).catch((e: unknown) => setError(fail(e, "No pudimos cargar el equipo. Verifica tu sesión y recarga la página."))), [operators]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void getDriverPhoneSignIn().then(setPhoneSignIn); }, []);
  const inviting = !operators && !editing && phoneSignIn;
  const full = !operators && !editing && limit !== null && limit.max !== null && limit.used >= limit.max;
  useEffect(() => {
    if (!full || !isAdmin) return;
    // The next plan of the same kind that fits one more driver.
    void getSellerPlan().then((p) => {
      const mine = p.plans.find((x) => x.code === p.planCode);
      const next = p.plans
        .filter((x) => x.kind === mine?.kind && x.maxDrivers != null && limit !== null && x.maxDrivers > limit.used)
        .sort((a, b) => a.monthlyPrice - b.monthlyPrice)[0];
      setBigger(next ? { name: next.name, monthlyPrice: next.monthlyPrice } : null);
    }).catch(() => undefined);
  }, [full, isAdmin, limit]);

  const set = (key: keyof Form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const reset = () => { setForm(EMPTY); setEditing(null); };

  async function run(action: () => Promise<void>) {
    setBusy(true); setError(null); setNotice(null);
    try { await action(); await load(); } catch (e) { setError(fail(e, "No se pudo guardar. Revisa la conexión y vuelve a intentarlo.")); } finally { setBusy(false); }
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = { firstName: form.firstName.trim(), lastName: form.lastName.trim(), identityDocument: form.identityDocument.trim(), phone: form.phone.trim(), email: form.email.trim() };
    if (operators) {
      if (!f.firstName || !f.lastName) { setError("Escribe el nombre y el apellido."); return; }
      await run(async () => {
        const created = await createStaffUser({ ...f, identityDocument: f.identityDocument || undefined, phone: f.phone || undefined, email: f.email || undefined, role: form.role });
        setCredentials({ name: created.user.displayName, code: created.credentials.userCode, password: created.credentials.temporaryPassword });
        reset();
      });
      return;
    }
    if (inviting) {
      const phone = f.phone.replace(/\D/g, "").replace(/^591(?=\d{8}$)/, "");
      if (!/^[67]\d{7}$/.test(phone)) { setError("Escribe un celular de Bolivia: 8 dígitos que empiezan en 6 o 7."); return; }
      if (!f.firstName || !f.lastName) { setError("Escribe el nombre y el apellido."); return; }
      const value = Number(form.payValue.replace(",", "."));
      if (form.payMode !== "NONE" && (!form.payValue.trim() || !Number.isFinite(value) || value < 0 || (form.payMode === "PERCENT_OF_FEE" && value > 100))) { setError(form.payMode === "PERCENT_OF_FEE" ? "Escribe el porcentaje del envío, de 0 a 100." : "Escribe cuánto gana por envío."); return; }
      await run(async () => {
        await inviteDeliveryDriver({ phone, firstName: f.firstName, lastName: f.lastName, payMode: form.payMode, payValue: form.payMode === "NONE" ? 0 : value });
        setNotice(`Enviamos la invitación a ${f.firstName} ${f.lastName}. Le aparece al ingresar a la app de repartidor con su celular.`);
        reset();
      });
      return;
    }
    const plate = form.vehiclePlate.trim().toUpperCase();
    if (!f.firstName || !f.lastName || !f.identityDocument || !f.phone || !plate) { setError("Completa nombre, apellido, carnet, teléfono y placa."); return; }
    const pay = Number(form.payValue.replace(",", "."));
    if (form.payMode !== "NONE" && (!form.payValue.trim() || !Number.isFinite(pay) || pay < 0 || (form.payMode === "PERCENT_OF_FEE" && pay > 100))) { setError(form.payMode === "PERCENT_OF_FEE" ? "Escribe el porcentaje del envío, de 0 a 100." : "Escribe cuánto gana por envío."); return; }
    const input = { ...f, email: f.email || undefined, vehiclePlate: plate };
    await run(async () => {
      let id: string;
      if (editing) {
        await updateDeliveryAdminDriverProfile(editing.id, input);
        id = editing.id;
        setNotice(`Datos de ${f.firstName} ${f.lastName} guardados.`);
      } else {
        const created = await createDeliveryAdminDriver(input);
        id = created.driver.id;
        setCredentials({ name: created.driver.displayName, code: created.credentials.driverCode, password: created.credentials.temporaryPassword });
      }
      await setDeliveryDriverPayRule(id, form.payMode, form.payMode === "NONE" ? 0 : pay);
      reset();
    });
  }

  function editDriver(d: DeliveryAdminDriverSummary) {
    const [first = "", ...rest] = d.displayName.trim().split(/\s+/);
    setEditing(d);
    setForm({ ...EMPTY, firstName: d.firstName ?? first, lastName: d.lastName ?? rest.join(" "), identityDocument: d.identityDocument ?? "", phone: d.phone ?? "", email: d.email ?? "", vehiclePlate: d.vehiclePlate ?? "", payMode: d.payMode === "PERCENT_OF_FEE" || d.payMode === "NONE" ? d.payMode : "FIXED_PER_DELIVERY", payValue: d.payMode === "FIXED_PER_DELIVERY" || d.payMode === "PERCENT_OF_FEE" ? String(d.payValue ?? "") : "" });
    setCredentials(null); setError(null); setNotice(null);
  }

  const list = operators ? users : drivers;

  return (
    <div className={`${s.grid} ${s.gridTeam}`}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
        {credentials && <CredentialsCard value={credentials} onClose={() => setCredentials(null)} />}
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
        {notice && <p role="status" className={`${s.notice} ${s.ok}`}>{notice}</p>}
        {list === null ? <p role="status" className={s.help}>Cargando equipo…</p> : list.length === 0 && (operators || invites.length === 0) ? (
          <div className={s.card}><p className={s.help}>{operators ? "Todavía no hay operadores. Crea el primero con el formulario." : phoneSignIn ? "Todavía no hay repartidores. Invita al primero con el formulario." : "Todavía no hay repartidores. Registra el primero con el formulario."}</p></div>
        ) : (
          <div className={s.tableWrap}>
            <table className={s.table}>
              <thead>
                <tr><th>Persona</th><th>{operators ? "Rol" : "Pago por envío"}</th>{!operators && <th>Cuenta para depósitos</th>}<th>Estado</th><th><span className="sr-only">Acciones</span></th></tr>
              </thead>
              <tbody>
                {operators ? users!.map((u) => {
                  const me = u.id === currentUserId;
                  return (
                    <tr key={u.id}>
                      <td>
                        <div className={s.row} style={{ flexWrap: "nowrap" }}>
                          <span className={s.avatar} aria-hidden="true">{initials(u.displayName)}</span>
                          <div>
                            <p className={`${s.itemName} ${u.status === "ACTIVE" ? "" : s.itemMuted}`}>{u.displayName}</p>
                            <p className={s.help}>{[u.userCode, me ? "es tu cuenta" : u.phone].filter(Boolean).join(", ")}</p>
                          </div>
                        </div>
                      </td>
                      <td>{roleLabel(u.role)}</td>
                      <td>
                        <span className={`${s.chip} ${u.status === "ACTIVE" ? s.chipOk : s.chipMuted}`}>{u.status === "ACTIVE" ? "Activo" : "Inactivo"}</span>
                        {u.passwordChangeRequired && <span className={`${s.chip} ${s.chipMuted}`} style={{ marginLeft: 6 }}>Clave temporal</span>}
                      </td>
                      <td>
                        {!me && (
                          <div className={s.rowActions}>
                            <button type="button" className={s.btn} disabled={busy} aria-label={`Nueva clave para ${u.displayName}`} onClick={() => {
                              if (!window.confirm(`¿Generar una clave nueva para ${u.displayName}? La anterior deja de servir.`)) return;
                              void run(async () => { const r = await resetStaffCredentials(u.id); setCredentials({ name: u.displayName, code: r.credentials.userCode, password: r.credentials.temporaryPassword }); });
                            }}>Nueva clave</button>
                            <RowMenu label={`Más acciones de ${u.displayName}`} items={[
                              { label: u.status === "ACTIVE" ? "Desactivar" : "Activar", icon: u.status === "ACTIVE" ? "eyeOff" : "eye", danger: u.status === "ACTIVE", disabled: busy, onSelect: () => void run(async () => { await updateStaffUserStatus(u.id, u.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"); }) },
                            ]} />
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                }) : drivers!.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <div className={s.row} style={{ flexWrap: "nowrap" }}>
                        <span className={s.avatar} aria-hidden="true">{initials(d.displayName)}</span>
                        <div>
                          <p className={`${s.itemName} ${d.status === "ACTIVE" ? "" : s.itemMuted}`}>{d.displayName}</p>
                          <p className={s.help}>{phoneSignIn ? phoneText(d.phone) : [d.code, d.phone, d.vehiclePlate ? `placa ${d.vehiclePlate}` : ""].filter(Boolean).join(", ")}</p>
                        </div>
                      </div>
                    </td>
                    <td>{payRule(d)}</td>
                    <td>
                      <span className={`${s.chip} ${d.depositAccount === "CONFIRMED" ? s.chipOk : s.chipMuted}`}>
                        {d.depositAccount === "CONFIRMED" ? "Verificada" : d.depositAccount === "PENDING" ? "En revisión" : d.depositAccount === "CORRECTION" ? "Por corregir" : "Sin registrar"}
                      </span>
                    </td>
                    <td>
                      <span className={`${s.chip} ${d.status !== "ACTIVE" ? s.chipMuted : d.activeAssignments > 0 ? s.chipBusy : s.chipOk}`}>
                        {d.status !== "ACTIVE" ? "Inactivo" : d.activeAssignments > 0 ? "En entrega" : "Disponible"}
                      </span>
                      {d.passwordChangeRequired && <span className={`${s.chip} ${s.chipMuted}`} style={{ marginLeft: 6 }}>Clave temporal</span>}
                    </td>
                    <td>
                      {phoneSignIn ? (
                        <div className={s.rowActions}>
                          <button type="button" className={s.btn} disabled={busy || (d.status === "ACTIVE" && d.activeAssignments > 0)} aria-label={`${d.status === "ACTIVE" ? "Retirar de la flota a" : "Volver a activar a"} ${d.displayName}`} onClick={() => {
                            if (d.status === "ACTIVE" && !window.confirm(`¿Retirar a ${d.displayName} de tu flota? Deja de recibir tus envíos; puede seguir con otras flotas.`)) return;
                            void run(async () => { await updateDeliveryAdminDriverStatus(d.id, d.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"); });
                          }}>{d.status === "ACTIVE" ? "Retirar" : "Activar"}</button>
                          <RowMenu label={`Más acciones de ${d.displayName}`} items={[
                            { label: "Editar datos", icon: "pencil", disabled: busy, onSelect: () => editDriver(d) },
                            ...(d.passwordConfigured ? [{ label: "Nueva clave", icon: "eye" as const, disabled: busy, onSelect: () => {
                              if (!window.confirm(`¿Generar una clave nueva para ${d.displayName}? Su sesión en el celular se cierra.`)) return;
                              void run(async () => { const r = await resetDeliveryAdminDriverCredentials(d.id); setCredentials({ name: d.displayName, code: r.credentials.driverCode, password: r.credentials.temporaryPassword }); });
                            } }] : []),
                          ]} />
                        </div>
                      ) : (
                      <div className={s.rowActions}>
                        <button type="button" className={s.btn} disabled={busy} aria-label={`Nueva clave para ${d.displayName}`} onClick={() => {
                          if (!window.confirm(`¿Generar una clave nueva para ${d.displayName}? Su sesión en el celular se cierra.`)) return;
                          void run(async () => { const r = await resetDeliveryAdminDriverCredentials(d.id); setCredentials({ name: d.displayName, code: r.credentials.driverCode, password: r.credentials.temporaryPassword }); });
                        }}>Nueva clave</button>
                        <RowMenu label={`Más acciones de ${d.displayName}`} items={[
                          { label: "Editar datos", icon: "pencil", disabled: busy, onSelect: () => editDriver(d) },
                          { label: d.status === "ACTIVE" ? "Desactivar" : "Activar", icon: d.status === "ACTIVE" ? "eyeOff" : "eye", danger: d.status === "ACTIVE", disabled: busy || (d.status === "ACTIVE" && d.activeAssignments > 0), onSelect: () => void run(async () => { await updateDeliveryAdminDriverStatus(d.id, d.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"); }) },
                        ]} />
                      </div>
                      )}
                    </td>
                  </tr>
                ))}
                {!operators && invites.map((i) => (
                  <tr key={`invite-${i.id}`}>
                    <td>
                      <div className={s.row} style={{ flexWrap: "nowrap" }}>
                        <span className={s.avatar} aria-hidden="true">{initials(i.displayName)}</span>
                        <div>
                          <p className={s.itemName}>{i.displayName}</p>
                          <p className={s.help}>{phoneText(i.phone)}</p>
                        </div>
                      </div>
                    </td>
                    <td>{payRule(i)}</td>
                    <td><span className={`${s.chip} ${s.chipMuted}`}>Sin registrar</span></td>
                    <td><span className={`${s.chip} ${s.chipMuted}`}>Invitado</span></td>
                    <td>
                      <div className={s.rowActions}>
                        <button type="button" className={s.btn} disabled={busy} aria-label={`Reenviar la invitación a ${i.displayName}`} onClick={() => void run(async () => { await resendDriverInvitation(i.id); setNotice(`Reenviamos la invitación a ${i.displayName}.`); })}>Reenviar</button>
                        <RowMenu label={`Más acciones de la invitación a ${i.displayName}`} items={[
                          { label: "Cancelar invitación", icon: "eyeOff", danger: true, disabled: busy, onSelect: () => { if (!window.confirm(`¿Cancelar la invitación a ${i.displayName}? Ya no podrá aceptarla.`)) return; void run(async () => { await cancelDriverInvitation(i.id); }); } },
                        ]} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {full && limit ? (
        <section className={`${s.card} ${s.limitCard}`} aria-labelledby="team-limit-title">
          <h2 id="team-limit-title" className={s.cardTitle}>Llegaste al límite de tu plan</h2>
          <p className={s.help}>Tu plan {limit.planName} permite hasta {limit.max} repartidores y ya tienes {limit.used}, contando las invitaciones. Los que trabajan hoy siguen trabajando. {isAdmin && !bigger ? "Ya tienes el plan más grande: escríbenos para sumar más repartidores." : "Para invitar a otro, cambia a un plan más grande."}</p>
          {isAdmin && onPlan ? (bigger && (
            <button type="button" className={`${s.btnPrimary} ${s.limitButton}`} onClick={onPlan}>
              {`Cambiar a ${bigger.name}, ${formatMoney(bigger.monthlyPrice)} al mes`}
            </button>
          )) : <p className={s.help}>Pide a un administrador que cambie el plan.</p>}
        </section>
      ) : (
      <form className={s.card} aria-labelledby="team-form-title" onSubmit={(e) => void submit(e)} style={{ gap: 12 }}>
        <div className={s.cardHead}>
          <h2 id="team-form-title" className={s.cardTitle}>{operators ? "Nuevo operador" : editing ? `Editar ${editing.displayName}` : inviting ? "Invitar repartidor" : "Nuevo repartidor"}</h2>
          <p className={s.help}>{operators ? "Le damos un usuario y una clave temporal. La cambia al entrar por primera vez." : editing ? "Actualiza sus datos y su vehículo." : inviting ? "Le llega una invitación en la app de repartidor. Ingresa con su celular y un código por SMS, sin contraseña. Puede trabajar también con otras flotas, con un envío a la vez." : "Entra a la app de repartidor con su código y una clave temporal. Registra su cuenta para depósitos desde la app."}</p>
        </div>
        <fieldset disabled={busy} style={{ border: 0, margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 12 }}>
          {inviting && <label className={s.label}>Celular<input className={s.input} required inputMode="tel" autoComplete="off" placeholder="Ej.: 70012345" value={form.phone} onChange={set("phone")} /></label>}
          <label className={s.label}>Nombre<input className={s.input} required autoComplete="off" value={form.firstName} onChange={set("firstName")} /></label>
          <label className={s.label}>Apellido<input className={s.input} required autoComplete="off" value={form.lastName} onChange={set("lastName")} /></label>
          {!inviting && <>
          <label className={s.label}>Carnet de identidad{operators ? " (opcional)" : ""}<input className={s.input} required={!operators} placeholder="Ej.: 7654321" value={form.identityDocument} onChange={set("identityDocument")} /></label>
          <label className={s.label}>Teléfono{operators ? " (opcional)" : ""}<input className={s.input} required={!operators} inputMode="tel" placeholder="Ej.: 70012345" value={form.phone} onChange={set("phone")} /></label>
          <label className={s.label}>Correo (opcional)<input className={s.input} type="email" placeholder="nombre@correo.com" value={form.email} onChange={set("email")} /></label>
          </>}
          {operators ? (
            <>
              <label className={s.label}>Rol
                <select className={s.input} value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as StaffRole }))}>
                  {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
              </label>
              <p className={s.help}>Caja cobra y entrega pedidos. Cocina solo ve el tablero de preparación.</p>
            </>
          ) : (
            <>
              {!inviting && <label className={s.label}>Placa del vehículo<input className={s.input} required placeholder="Ej.: 2345-ABC" value={form.vehiclePlate} onChange={set("vehiclePlate")} /></label>}
              <label className={s.label}>Pago por envío
                <select className={s.input} value={form.payMode} onChange={(e) => setForm((f) => ({ ...f, payMode: e.target.value as PayMode }))}>
                  <option value="FIXED_PER_DELIVERY">Monto fijo por envío</option>
                  <option value="PERCENT_OF_FEE">Porcentaje del costo de envío</option>
                  <option value="NONE">No le paga FastPay</option>
                </select>
              </label>
              {form.payMode !== "NONE" && (
                <label className={s.label}>{form.payMode === "PERCENT_OF_FEE" ? "Porcentaje (%)" : "Monto por envío (Bs)"}<input className={s.input} inputMode="decimal" placeholder={form.payMode === "PERCENT_OF_FEE" ? "Ej.: 80" : "Ej.: 12"} value={form.payValue} onChange={set("payValue")} /></label>
              )}
              <p className={s.help}>FastPay le deposita esto cada día por los envíos entregados de pedidos con QR. Sale de tu saldo.</p>
            </>
          )}
        </fieldset>
        <div className={s.end}>
          {editing && <button type="button" className={s.btn} disabled={busy} onClick={reset}>Cancelar</button>}
          <button type="submit" className={s.btnPrimary} disabled={busy} style={editing ? undefined : { width: "100%" }}>
            {busy ? "Guardando…" : operators ? "Crear operador" : editing ? "Guardar datos" : inviting ? "Enviar invitación" : "Crear repartidor"}
          </button>
        </div>
      </form>
      )}
    </div>
  );
}
