"use client";

import { useEffect, useId, useState } from "react";

import {
  getPayoutVerification,
  payoutDocumentUrl,
  submitPayoutVerification,
  uploadPayoutDocument,
  type CorrectionField,
  type HolderKind,
  type PayoutVerification,
} from "@/lib/flash-api";
import { resizeImage } from "@/lib/image-resize";
import s from "./admin-payouts.module.css";
import { radioGroupKeys, radioTabIndex } from "@/lib/radio-group";

type Form = {
  holderKind: HolderKind;
  personName: string;
  companyName: string;
  documentNumber: string;
  documentIssuedIn: string;
  frontDocumentId: string | null;
  backDocumentId: string | null;
  bank: string;
  accountType: "SAVINGS" | "CHECKING";
  accountNumber: string;
};

const FIELD_NAME: Record<CorrectionField, string> = { DOCUMENT: "el número del documento", FRONT_PHOTO: "la primera foto", BACK_PHOTO: "la segunda foto", BANK_ACCOUNT: "la cuenta bancaria", HOLDER: "el nombre del titular" };

const message = (e: unknown) => (e instanceof Error ? e.message : "No pudimos guardar. Inténtalo de nuevo.");

function initialForm(d: PayoutVerification): Form {
  const v = d.verification;
  const company = v?.holderKind === "COMPANY";
  return {
    holderKind: v?.holderKind ?? "PERSON",
    personName: (company ? null : v?.holderName) ?? d.ownerName ?? "",
    companyName: company ? v!.holderName : "",
    documentNumber: v?.documentNumber ?? "",
    documentIssuedIn: v?.documentIssuedIn ?? "",
    frontDocumentId: v?.frontDocumentId ?? null,
    backDocumentId: v?.backDocumentId ?? null,
    bank: d.account?.bank ?? "",
    accountType: d.account?.accountType ?? "SAVINGS",
    accountNumber: d.account?.accountNumber ?? "",
  };
}

/** A3 «Activa tus cobros» (design/marketplace/fastpay-marketplace.pen V3: KPj36 celular, o9GJwS dato por corregir, js6MD empresa, fSg0O computadora). */
export default function AdminPayouts() {
  const [data, setData] = useState<PayoutVerification | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    getPayoutVerification(ctrl.signal).then((d) => { setData(d); setForm(initialForm(d)); }, (e: unknown) => { if (!ctrl.signal.aborted) setError(message(e)); });
    return () => ctrl.abort();
  }, []);

  if (!data || !form) return error ? <p className={s.error} role="alert">{error}</p> : <p className={s.muted}>Cargando…</p>;

  if (data.status === "VERIFIED") {
    return (
      <section className={s.page} aria-labelledby="payouts-title">
        <h2 id="payouts-title" className={s.title}>Tus cobros están activos</h2>
        <div className={s.okNote}>
          <p>Ya puedes cobrar con QR y tu tienda aparece en FastPay.</p>
          {data.account && <p>Depositamos tus ventas en {data.account.bank}, cuenta terminada en {data.account.lastDigits}. Para cambiarla, usa Liquidaciones.</p>}
        </div>
      </section>
    );
  }

  if (data.status === "PENDING") {
    return (
      <section className={s.page} aria-labelledby="payouts-title">
        <h2 id="payouts-title" className={s.title}>Estamos revisando tus datos</h2>
        <div className={s.pendingNote}>
          <p>Lo revisamos en menos de un día y te avisamos por correo. Mientras tanto puedes seguir preparando tu tienda.</p>
          {data.account && <p>Cuenta enviada: {data.account.bank}, terminada en {data.account.lastDigits}, a nombre de {data.account.holderName}.</p>}
        </div>
      </section>
    );
  }

  const company = form.holderKind === "COMPANY";
  const correction = data.status === "CORRECTION" ? data.correction : null;
  const wrong = (f: CorrectionField) => correction?.field === f;
  const holderName = company ? form.companyName.trim() : form.personName.trim();
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  async function send() {
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      const d = await submitPayoutVerification({
        holderKind: form.holderKind,
        holderName,
        documentNumber: form.documentNumber,
        documentIssuedIn: company ? null : form.documentIssuedIn,
        legalRepName: null,
        frontDocumentId: form.frontDocumentId ?? "",
        backDocumentId: form.backDocumentId ?? "",
        account: { bank: form.bank, accountType: form.accountType, accountNumber: form.accountNumber },
      });
      setData(d);
      setForm(initialForm(d));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={s.page} aria-labelledby="payouts-title">
      <header className={s.head}>
        <h2 id="payouts-title" className={s.title}>Activa tus cobros</h2>
        <p className={s.status}>{correction ? "Hay un dato por corregir" : "Paso 3 de 4"}</p>
      </header>

      {correction ? (
        <div className={s.alert} role="status">
          <Icon name="alert" className={s.alertIcon} />
          <div>
            <strong>Revisamos tus datos y falta corregir uno</strong>
            <span>Corrige {FIELD_NAME[correction.field]} y vuelve a enviar.</span>
          </div>
        </div>
      ) : (
        <p className={s.why}><Icon name="shield" className={s.whyIcon} />Lo pedimos una sola vez para que el dinero de tus ventas llegue a ti y a nadie más.</p>
      )}

      <div className={s.cols}>
        <fieldset className={s.card}>
          <legend className={s.cardTitle}>Quién cobra</legend>
          <p className={s.muted}>Puedes cobrar como persona, con tu CI, o como empresa, con NIT.</p>
          <div className={s.segment} role="radiogroup" aria-label="Quién cobra" onKeyDown={radioGroupKeys}>
            {(["PERSON", "COMPANY"] as const).map((k, i) => (
              <button key={k} type="button" role="radio" aria-checked={form.holderKind === k} tabIndex={radioTabIndex(form.holderKind === k, i, true)} onClick={() => set("holderKind", k)}>{k === "PERSON" ? "Persona" : "Empresa"}</button>
            ))}
          </div>

          {!company && (
            <Field label="Nombre completo, como en tu CI" error={wrong("HOLDER") ? correction!.reason : null}>
              {(id, err) => <input id={id} aria-invalid={err} className={s.input} value={form.personName} onChange={(e) => set("personName", e.target.value)} autoComplete="name" />}
            </Field>
          )}
          <div className={company ? s.rowStack : s.row}>
            <Field label={company ? "NIT" : "Número de CI"} error={wrong("DOCUMENT") ? correction!.reason : null}>
              {(id, err) => <input id={id} aria-invalid={err} className={s.input} inputMode="numeric" value={form.documentNumber} onChange={(e) => set("documentNumber", e.target.value)} />}
            </Field>
            {company ? (
              <Field label="Razón social" error={wrong("HOLDER") ? correction!.reason : null}>
                {(id, err) => <input id={id} aria-invalid={err} className={s.input} value={form.companyName} onChange={(e) => set("companyName", e.target.value)} autoComplete="organization" />}
              </Field>
            ) : (
              <Field label="Expedido en">
                {(id) => (
                  <select id={id} className={s.input} value={form.documentIssuedIn} onChange={(e) => set("documentIssuedIn", e.target.value)}>
                    <option value="">Elige</option>
                    {data.issuedIn.map((x) => <option key={x}>{x}</option>)}
                  </select>
                )}
              </Field>
            )}
          </div>
          <div className={s.photos}>
            <Photo label={company ? "Foto del NIT" : "Foto del anverso"} id={form.frontDocumentId} error={wrong("FRONT_PHOTO") ? correction!.reason : null} onChange={(id) => set("frontDocumentId", id)} onError={(e) => setError(message(e))} />
            <Photo label={company ? "CI del representante" : "Foto del reverso"} id={form.backDocumentId} error={wrong("BACK_PHOTO") ? correction!.reason : null} onChange={(id) => set("backDocumentId", id)} onError={(e) => setError(message(e))} />
          </div>
        </fieldset>

        <fieldset className={s.card}>
          <legend className={s.cardTitle}>Dónde recibes tus ventas</legend>
          <p className={s.muted}>Te depositamos cada día lo que vendiste, menos la comisión.</p>
          <Field label="Banco">
            {(id) => (
              <select id={id} className={s.input} value={form.bank} onChange={(e) => set("bank", e.target.value)}>
                <option value="">Elige tu banco</option>
                {data.banks.map((b) => <option key={b}>{b}</option>)}
              </select>
            )}
          </Field>
          <div className={s.segment} role="radiogroup" aria-label="Tipo de cuenta" onKeyDown={radioGroupKeys}>
            {(["SAVINGS", "CHECKING"] as const).map((k, i) => (
              <button key={k} type="button" role="radio" aria-checked={form.accountType === k} tabIndex={radioTabIndex(form.accountType === k, i, form.accountType === "SAVINGS" || form.accountType === "CHECKING")} onClick={() => set("accountType", k)}>{k === "SAVINGS" ? "Caja de ahorro" : "Cuenta corriente"}</button>
            ))}
          </div>
          <Field label="Número de cuenta" error={wrong("BANK_ACCOUNT") ? correction!.reason : null}>
            {(id, err) => <input id={id} aria-invalid={err} className={s.input} inputMode="numeric" value={form.accountNumber} onChange={(e) => set("accountNumber", e.target.value)} />}
          </Field>
          <p className={s.holder}>
            <Icon name="info" size={18} className={s.holderIcon} />
            {holderName ? `La cuenta debe estar a nombre de ${holderName}, ${company ? "la empresa del NIT" : "quien figura en el CI"}.` : "La cuenta debe estar a nombre de quien cobra."}
          </p>
        </fieldset>

        <div className={s.bottom}>
          {error && <p className={s.error} role="alert">{error}</p>}
          <button type="button" className={s.primary} disabled={busy} aria-busy={busy} onClick={() => void send()}>{busy ? "Enviando…" : correction ? "Volver a enviar" : "Enviar para revisión"}</button>
          <p className={s.small}>Lo revisamos en menos de un día y te avisamos por correo.</p>
        </div>

        <aside className={s.aside} aria-labelledby="payouts-why">
          <Icon name="shield" size={24} className={s.asideIcon} />
          <h3 id="payouts-why" className={s.asideTitle}>Por qué lo pedimos</h3>
          <p className={s.asideText}>FastPay cobra tus ventas con QR y te las deposita cada día. Verificamos una sola vez que la cuenta sea tuya para que el dinero llegue a ti y a nadie más.</p>
          <p className={s.asideNote}>Tus datos solo los ve el equipo de FastPay.</p>
        </aside>
      </div>
    </section>
  );
}

function Field({ label, error, children }: { label: string; error?: string | null; children: (id: string, invalid: boolean) => React.ReactNode }) {
  const id = useId();
  return (
    <div className={`${s.field} ${error ? s.fieldError : ""}`}>
      <label htmlFor={id}>{label}</label>
      {children(id, Boolean(error))}
      {error && <p className={s.fieldMsg}>{error}</p>}
    </div>
  );
}

function Photo({ label, id, error, onChange, onError }: { label: string; id: string | null; error: string | null; onChange: (id: string) => void; onError: (e: unknown) => void }) {
  const [busy, setBusy] = useState(false);
  const inputId = useId();
  return (
    <div className={`${s.photo} ${id ? s.photoDone : ""} ${error ? s.fieldError : ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- private image served by the API with the session cookie */}
      {id ? <img src={payoutDocumentUrl(id)} alt="" className={s.thumb} /> : <Icon name="camera" size={24} className={s.photoIcon} />}      <span className={s.photoLabel}>{busy ? "Subiendo…" : id ? `${label} lista` : label}</span>
      <label htmlFor={inputId} className={s.photoButton}>{id ? "Cambiar foto" : "Subir foto"}<span className={s.vh}> {label}</span></label>
      <input id={inputId} type="file" accept="image/jpeg,image/png,image/webp" className={s.fileInput} disabled={busy}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setBusy(true);
          try { onChange((await uploadPayoutDocument(await resizeImage(file, 1400))).id); } catch (err) { onError(err); } finally { setBusy(false); }
        }} />
      {error && <p className={s.fieldMsg}>{error}</p>}
    </div>
  );
}

/* Lucide icons of the design (circle-alert, info, camera, shield-check), drawn with currentColor. */
const ICONS = {
  alert: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 8v4M12 16h.01",
  info: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 16v-4M12 8h.01",
  camera: "M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3zM12 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  shield: "M20 13c0 5-3.5 7.5-7.7 9a1 1 0 0 1-.6 0C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.2-2.7a1.2 1.2 0 0 1 1.6 0C14.5 3.8 17 5 19 5a1 1 0 0 1 1 1zM9 12l2 2 4-4",
} as const;

function Icon({ name, size = 20, className }: { name: keyof typeof ICONS; size?: number; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <path d={ICONS[name]} />
    </svg>
  );
}
