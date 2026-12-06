"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";

import {
  createDeliveryAdminDriver,
  createStaffUser,
  getDeliveryAdminDrivers,
  getStaffUsers,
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
const fail = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

type Credentials = { name: string; code: string; password: string };
type Form = { firstName: string; lastName: string; identityDocument: string; phone: string; email: string; role: StaffRole; vehiclePlate: string };
const EMPTY: Form = { firstName: "", lastName: "", identityDocument: "", phone: "", email: "", role: "CASHIER", vehiclePlate: "" };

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

/** W4 «Equipo»: operators and drivers as a table, with the create/edit form beside it. */
export default function AdminTeam({ tab, isAdmin, currentUserId }: { tab: TeamTab; isAdmin: boolean; currentUserId: string }) {
  const [users, setUsers] = useState<StaffUserSummary[] | null>(null);
  const [drivers, setDrivers] = useState<DeliveryAdminDriverSummary[] | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [editing, setEditing] = useState<DeliveryAdminDriverSummary | null>(null);
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const operators = tab === "operators" && isAdmin;

  const load = useCallback(() => (operators
    ? getStaffUsers().then((r) => setUsers(r.users))
    : getDeliveryAdminDrivers().then((r) => setDrivers(r.drivers))
  ).catch((e: unknown) => setError(fail(e, "No pudimos cargar el equipo. Verifica tu sesión y recarga la página."))), [operators]);
  useEffect(() => { void load(); }, [load]);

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
    const plate = form.vehiclePlate.trim().toUpperCase();
    if (!f.firstName || !f.lastName || !f.identityDocument || !f.phone || !plate) { setError("Completa nombre, apellido, carnet, teléfono y placa."); return; }
    const input = { ...f, email: f.email || undefined, vehiclePlate: plate };
    await run(async () => {
      if (editing) {
        await updateDeliveryAdminDriverProfile(editing.id, input);
        setNotice(`Datos de ${f.firstName} ${f.lastName} guardados.`);
      } else {
        const created = await createDeliveryAdminDriver(input);
        setCredentials({ name: created.driver.displayName, code: created.credentials.driverCode, password: created.credentials.temporaryPassword });
      }
      reset();
    });
  }

  function editDriver(d: DeliveryAdminDriverSummary) {
    const [first = "", ...rest] = d.displayName.trim().split(/\s+/);
    setEditing(d);
    setForm({ ...EMPTY, firstName: d.firstName ?? first, lastName: d.lastName ?? rest.join(" "), identityDocument: d.identityDocument ?? "", phone: d.phone ?? "", email: d.email ?? "", vehiclePlate: d.vehiclePlate ?? "" });
    setCredentials(null); setError(null); setNotice(null);
  }

  const list = operators ? users : drivers;

  return (
    <div className={`${s.grid} ${s.gridTeam}`}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
        {credentials && <CredentialsCard value={credentials} onClose={() => setCredentials(null)} />}
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
        {notice && <p role="status" className={`${s.notice} ${s.ok}`}>{notice}</p>}
        {list === null ? <p role="status" className={s.help}>Cargando equipo…</p> : list.length === 0 ? (
          <div className={s.card}><p className={s.help}>{operators ? "Todavía no hay operadores. Crea el primero con el formulario." : "Todavía no hay repartidores. Registra el primero con el formulario."}</p></div>
        ) : (
          <div className={s.tableWrap}>
            <table className={s.table}>
              <thead>
                <tr><th>Persona</th><th>{operators ? "Rol" : "Vehículo"}</th><th>Estado</th><th><span className="sr-only">Acciones</span></th></tr>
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
                          <p className={s.help}>{[d.code, d.phone].filter(Boolean).join(", ")}</p>
                        </div>
                      </div>
                    </td>
                    <td>{d.vehiclePlate ? `Placa ${d.vehiclePlate}` : "Sin placa"}</td>
                    <td>
                      <span className={`${s.chip} ${d.status !== "ACTIVE" ? s.chipMuted : d.activeAssignments > 0 ? s.chipBusy : s.chipOk}`}>
                        {d.status !== "ACTIVE" ? "Inactivo" : d.activeAssignments > 0 ? "En entrega" : "Disponible"}
                      </span>
                      {d.passwordChangeRequired && <span className={`${s.chip} ${s.chipMuted}`} style={{ marginLeft: 6 }}>Clave temporal</span>}
                    </td>
                    <td>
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <form className={s.card} aria-labelledby="team-form-title" onSubmit={(e) => void submit(e)} style={{ gap: 12 }}>
        <div className={s.cardHead}>
          <h2 id="team-form-title" className={s.cardTitle}>{operators ? "Nuevo operador" : editing ? `Editar ${editing.displayName}` : "Nuevo repartidor"}</h2>
          <p className={s.help}>{operators ? "Le damos un usuario y una clave temporal. La cambia al entrar por primera vez." : editing ? "Actualiza sus datos y su vehículo." : "Queda disponible para la asignación automática de envíos."}</p>
        </div>
        <fieldset disabled={busy} style={{ border: 0, margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 12 }}>
          <label className={s.label}>Nombre<input className={s.input} required autoComplete="off" value={form.firstName} onChange={set("firstName")} /></label>
          <label className={s.label}>Apellido<input className={s.input} required autoComplete="off" value={form.lastName} onChange={set("lastName")} /></label>
          <label className={s.label}>Carnet de identidad{operators ? " (opcional)" : ""}<input className={s.input} required={!operators} placeholder="Ej.: 7654321" value={form.identityDocument} onChange={set("identityDocument")} /></label>
          <label className={s.label}>Teléfono{operators ? " (opcional)" : ""}<input className={s.input} required={!operators} inputMode="tel" placeholder="Ej.: 70012345" value={form.phone} onChange={set("phone")} /></label>
          <label className={s.label}>Correo (opcional)<input className={s.input} type="email" placeholder="nombre@correo.com" value={form.email} onChange={set("email")} /></label>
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
            <label className={s.label}>Placa del vehículo<input className={s.input} required placeholder="Ej.: 2345-ABC" value={form.vehiclePlate} onChange={set("vehiclePlate")} /></label>
          )}
        </fieldset>
        <div className={s.end}>
          {editing && <button type="button" className={s.btn} disabled={busy} onClick={reset}>Cancelar</button>}
          <button type="submit" className={s.btnPrimary} disabled={busy} style={editing ? undefined : { width: "100%" }}>
            {busy ? "Guardando…" : operators ? "Crear operador" : editing ? "Guardar datos" : "Registrar repartidor"}
          </button>
        </div>
      </form>
    </div>
  );
}
