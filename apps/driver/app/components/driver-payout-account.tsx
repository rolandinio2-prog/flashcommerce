"use client";
import { useEffect, useRef, useState } from "react";
import {
  getDriverPayoutAccount,
  submitDriverPayoutAccount,
  uploadDriverPayoutPhoto,
  type DriverPayoutAccountView,
} from "../../lib/flash-api";

/** LQ4a: what the platform asked to fix, in the driver's words. */
const FIELD_LABEL: Record<string, string> = {
  DOCUMENT: "Corrige tu carnet de identidad",
  FRONT_PHOTO: "Vuelve a tomar la foto del frente del carnet",
  BACK_PHOTO: "Vuelve a tomar la foto del reverso del carnet",
  BANK_ACCOUNT: "Corrige el número de cuenta",
  HOLDER: "Corrige el titular de la cuenta",
};
const TYPE_LABEL = { SAVINGS: "Caja de ahorro", CHECKING: "Cuenta corriente" } as const;

/** Phone photos are large: send a JPEG of at most 1600 px (well under the 500 KB limit). */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.8, 0.65, 0.5]) {
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", quality));
    if (blob && blob.size <= 500 * 1024) return blob;
  }
  throw new Error("La foto es muy pesada. Tómala de nuevo con más luz.");
}

type Side = "front" | "back";

/**
 * LQ4a «Cuenta para depósitos», vista `deposit` (design/app/PLAN.md; Pencil jqH7F, corrección DJ4dq).
 * El título y la flecha atrás los pone driver-workspace.tsx.
 */
export default function DriverPayoutAccount({ token, onBack }: { token: string; onBack: () => void }) {
  const [data, setData] = useState<DriverPayoutAccountView | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<"" | Side | "send">("");
  const [form, setForm] = useState({ holderName: "", holderDocument: "", documentIssuedIn: "", bank: "", accountType: "SAVINGS" as "SAVINGS" | "CHECKING", accountNumber: "" });
  const [photos, setPhotos] = useState<Record<Side, string>>({ front: "", back: "" });
  const files = { front: useRef<HTMLInputElement>(null), back: useRef<HTMLInputElement>(null) };

  useEffect(() => {
    let live = true;
    getDriverPayoutAccount(token).then(
      (v) => {
        if (!live) return;
        setData(v);
        const a = v.account;
        if (a) {
          setForm({ holderName: a.holderName, holderDocument: a.holderDocument, documentIssuedIn: a.documentIssuedIn, bank: a.bank, accountType: a.accountType, accountNumber: a.accountNumber });
          const field = a.correction?.field;
          setPhotos({ front: field === "FRONT_PHOTO" ? "" : a.frontDocumentId, back: field === "BACK_PHOTO" ? "" : a.backDocumentId });
        }
        setEditing(!a || a.status === "CORRECTION");
      },
      (e: Error) => live && setError(e.message),
    );
    return () => { live = false; };
  }, [token]);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { setForm((f) => ({ ...f, [k]: e.target.value })); setError(""); };

  async function takePhoto(side: Side, file: File | undefined) {
    if (!file) return;
    setBusy(side); setError("");
    try {
      const { id } = await uploadDriverPayoutPhoto(token, await shrink(file));
      setPhotos((p) => ({ ...p, [side]: id }));
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(""); if (files[side].current) files[side].current.value = ""; }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!photos.front || !photos.back) { setError(!photos.front ? "Toma la foto del frente de tu carnet." : "Toma la foto del reverso de tu carnet."); return; }
    setBusy("send"); setError("");
    try {
      setData(await submitDriverPayoutAccount(token, { ...form, frontDocumentId: photos.front, backDocumentId: photos.back }));
      setEditing(false);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(""); }
  }

  if (!data) return <section className="fp-account">{error ? <p className="fp-warning" role="alert">{error}</p> : <p className="fp-info">Cargando tu cuenta…</p>}</section>;
  const a = data.account;

  if (!editing && a) return (
    <section className="fp-account" aria-label="Cuenta para depósitos">
      {a.status === "PENDING" && <p className="fp-info" role="status">FastPay está revisando tu cuenta. Te depositamos desde que la confirmemos.</p>}
      <dl className="fp-card-list">
        <div><dt>Estado</dt><dd className={a.status === "CONFIRMED" ? "ok" : undefined}>{a.status === "CONFIRMED" ? "Verificada" : "En revisión"}</dd></div>
        <div><dt>Banco</dt><dd>{a.bank}</dd></div>
        <div><dt>Cuenta</dt><dd>{TYPE_LABEL[a.accountType]} terminada en {a.lastDigits}</dd></div>
        <div><dt>Titular</dt><dd>{a.holderName}</dd></div>
      </dl>
      {a.status === "CONFIRMED" && <button type="button" className="fp-secondary" onClick={() => setEditing(true)}>Cambiar cuenta</button>}
      <button type="button" className="fp-link-button" onClick={onBack}>Volver a Mi cuenta</button>
    </section>
  );

  const field = a?.status === "CORRECTION" ? a.correction?.field : undefined;
  const bad = (f: string) => field === f;
  const photo = (side: Side, label: string) => {
    const ok = !!photos[side];
    return (
      <label className={"fp-photo" + (ok ? " ok" : "")}>
        <input ref={files[side]} type="file" accept="image/*" capture="environment" className="sr-only" disabled={!!busy} onChange={(e) => void takePhoto(side, e.target.files?.[0])} />
        <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{ok ? <path d="m5 12 5 5 9-10" /> : <><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" /><circle cx="12" cy="13" r="3" /></>}</svg>
        <span>{busy === side ? "Subiendo…" : ok ? `${label} listo` : `Tomar foto del ${label.toLowerCase()}`}</span>
      </label>
    );
  };

  return (
    <form className={"fp-account fp-payout-form" + (field ? " correction" : "")} onSubmit={send} noValidate>
      {field ? (
        <div className="fp-correction" role="status"><strong>{FIELD_LABEL[field] ?? "Corrige un dato"}</strong>{a?.correction?.reason && field !== "BANK_ACCOUNT" && <p>{a.correction.reason}</p>}</div>
      ) : (
        <p className="fp-muted">Aquí te depositamos lo que ganas con tus envíos. FastPay revisa los datos una sola vez.</p>
      )}
      <div className="fp-field"><label htmlFor="po-holder">Titular de la cuenta</label><input id="po-holder" autoComplete="name" value={form.holderName} onChange={set("holderName")} aria-invalid={bad("HOLDER") || undefined} /></div>
      <div className="fp-field-row">
        <div className="fp-field"><label htmlFor="po-ci">Carnet de identidad</label><input id="po-ci" inputMode="numeric" value={form.holderDocument} onChange={set("holderDocument")} aria-invalid={bad("DOCUMENT") || undefined} /></div>
        <div className="fp-field"><label htmlFor="po-issued">Expedido en</label><select id="po-issued" value={form.documentIssuedIn} onChange={set("documentIssuedIn")}><option value="">Elige</option>{data.issuedIn.map((x) => <option key={x}>{x}</option>)}</select></div>
      </div>
      <div className="fp-field"><label htmlFor="po-bank">Banco</label><select id="po-bank" value={form.bank} onChange={set("bank")}><option value="">Elige tu banco</option>{data.banks.map((x) => <option key={x}>{x}</option>)}</select></div>
      <fieldset className="fp-field"><legend>Tipo de cuenta</legend><div className="fp-segment">{(["SAVINGS", "CHECKING"] as const).map((t) => <label key={t}><input type="radio" name="po-type" value={t} checked={form.accountType === t} onChange={() => setForm((f) => ({ ...f, accountType: t }))} />{TYPE_LABEL[t]}</label>)}</div></fieldset>
      <div className="fp-field"><label htmlFor="po-number">Número de cuenta</label><input id="po-number" inputMode="numeric" value={form.accountNumber} onChange={set("accountNumber")} aria-invalid={bad("BANK_ACCOUNT") || undefined} aria-describedby={bad("BANK_ACCOUNT") ? "po-number-error" : undefined} />{bad("BANK_ACCOUNT") && a?.correction?.reason && <p className="fp-field-error" id="po-number-error">{a.correction.reason}</p>}</div>
      <fieldset className="fp-field"><legend>Fotos del carnet</legend><div className="fp-photos">{photo("front", "Frente")}{photo("back", "Reverso")}</div></fieldset>
      {error && <p className="fp-warning" role="alert">{error}</p>}
      <button className="fp-primary" type="submit" disabled={!!busy} aria-busy={busy === "send"}>{busy === "send" ? "Enviando…" : field ? "Enviar corrección" : "Enviar para revisión"}</button>
    </form>
  );
}
