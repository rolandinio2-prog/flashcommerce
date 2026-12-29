"use client";

import { useEffect, useRef, useState } from "react";

import { platformApi, type CorrectionField, type VerificationDetail, type VerificationItem } from "../_lib/platform-api";
import { platformError } from "./platform-errors";
import { initials, longDate, s } from "./platform-ui";
import v from "./platform-verifications.module.css";
import { radioGroupKeys, radioTabIndex } from "@/lib/radio-group";

const FIELDS: [CorrectionField, string][] = [
  ["DOCUMENT", "CI o NIT"],
  ["FRONT_PHOTO", "Foto del anverso"],
  ["BACK_PHOTO", "Foto del reverso"],
  ["BANK_ACCOUNT", "Cuenta bancaria"],
  ["HOLDER", "Titular"],
];

const since = (at: string, now: number) => {
  const h = Math.floor((now - Date.parse(at)) / 3_600_000);
  if (h < 1) return "hace un momento";
  if (h < 24) return `hace ${h} h`;
  return h < 48 ? "ayer" : `hace ${Math.floor(h / 24)} días`;
};

/** A3 «Por verificar» (design V5: T1q9yn queue and detail, GwDra «Pedir corrección»). */
export function VerificationsPage({ onCount }: { onCount?: (n: number) => void }) {
  const [items, setItems] = useState<VerificationItem[] | null>(null);
  const [now, setNow] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    platformApi.getVerifications().then((r) => {
      if (!alive) return;
      setItems(r.items);
      setNow(Date.now());
      onCount?.(r.items.length);
      setSelected((cur) => (cur && r.items.some((x) => x.tenantId === cur) ? cur : r.items[0]?.tenantId ?? null));
    }, (e: unknown) => { if (alive) setError(platformError(e)); });
    return () => { alive = false; };
  }, [reload, onCount]);

  const n = items?.length ?? 0;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <div className={s.pageHead}>
        <div>
          <h1 className={s.title}>Por verificar</h1>
          <p className={s.subtitle}>
            {n === 0 ? "Revisa que la cuenta esté a nombre del titular antes de activar los cobros." : `${n === 1 ? "1 tienda espera" : `${n} tiendas esperan`} para activar sus cobros. Revisa que la cuenta esté a nombre del titular.`}
          </p>
        </div>
      </div>
      {error && <p className={`${s.notice} ${s.bad}`} role="alert">{error}</p>}
      {done && <p className={`${s.notice} ${s.ok}`} role="status">{done}</p>}
      {items && n === 0 && (
        <div className={s.empty}>
          <h2 className={s.cardTitle}>No hay tiendas por verificar</h2>
          <p className={s.subtitle}>Cuando una tienda envíe sus datos para cobrar, aparece aquí.</p>
        </div>
      )}
      {items && n > 0 && (
        <div className={v.body}>
          <ul className={v.list} aria-label="Solicitudes">
            {items.map((x) => (
              <li key={x.tenantId}>
                <button type="button" className={v.item} aria-current={selected === x.tenantId ? "true" : undefined} onClick={() => { setSelected(x.tenantId); setDone(null); }}>
                  <span className={v.logo} aria-hidden="true">{initials(x.name)}</span>
                  <span className={v.itemText}>
                    <strong>{x.name}</strong>
                    <span>{x.holderKind === "PERSON" ? "Persona" : "Empresa"}, {x.holderName}</span>
                  </span>
                  <span className={v.when}>{since(x.submittedAt, now)}</span>
                </button>
              </li>
            ))}
          </ul>
          {selected && (
            <Detail key={selected} tenantId={selected} onDone={(msg) => { setDone(msg); setError(null); setReload((x) => x + 1); }} onError={setError} />
          )}
        </div>
      )}
    </div>
  );
}

function Detail({ tenantId, onDone, onError }: { tenantId: string; onDone: (msg: string) => void; onError: (m: string) => void }) {
  const [d, setD] = useState<VerificationDetail | null>(null);
  const [correcting, setCorrecting] = useState(false);
  const [field, setField] = useState<CorrectionField | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    platformApi.getVerification(tenantId).then((x) => { if (alive) setD(x); }, (e: unknown) => onError(platformError(e)));
    return () => { alive = false; };
  }, [tenantId, onError]);

  if (!d) return <section className={v.detail} aria-busy="true" />;
  const person = d.holderKind === "PERSON";
  const host = d.subdomain ? `${d.subdomain}.fastpay.com.bo` : null;
  const doc = (id: string) => platformApi.verificationDocumentUrl(d.tenantId, id);

  async function act(fn: () => Promise<unknown>, msg: string) {
    setBusy(true);
    try { await fn(); onDone(msg); } catch (e) { onError(platformError(e)); } finally { setBusy(false); }
  }

  return (
    <section className={v.detail} aria-labelledby="verification-title">
      <div className={v.head}>
        <div>
          <h2 id="verification-title" className={v.name}>{d.name}</h2>
          <p className={s.subtitle}>
            {[host, d.planName && `plan ${d.planName}`, d.paidUntil && `prueba hasta el ${longDate(d.paidUntil)}`].filter(Boolean).join(", ")}
          </p>
        </div>
        {host && <a className={`${s.btn} ${s.btnOutline}`} href={`https://${host}`} target="_blank" rel="noreferrer">Ver tienda</a>}
      </div>

      <div className={v.cols}>
        <div className={v.col}>
          <h3 className={v.colTitle}>Quién cobra</h3>
          <dl className={v.pairs}>
          <dt>Tipo</dt><dd>{person ? "Persona" : "Empresa"}</dd>
          <dt>{person ? "Titular" : "Razón social"}</dt><dd>{d.holderName}</dd>
          <dt>{person ? "CI" : "NIT"}</dt><dd>{d.documentNumber}{d.documentIssuedIn ? ` ${d.documentIssuedIn}` : ""}</dd>
          </dl>
          <div className={v.photos}>
            {([[d.frontDocumentId, person ? "Foto del anverso" : "Foto del NIT"], [d.backDocumentId, person ? "Foto del reverso" : "CI del representante"]] as const).map(([id, label]) => (
              <button key={id} type="button" className={v.photo} onClick={() => setZoom(id)}>
                {/* eslint-disable-next-line @next/next/no-img-element -- private image, sent with the platform session cookie */}
                <img src={doc(id)} alt="" />
                <span>{label}. Toca para ampliar</span>
              </button>
            ))}
          </div>
        </div>
        <div className={v.col}>
          <h3 className={v.colTitle}>Dónde recibe</h3>
          {d.account ? (
            <dl className={v.pairs}>
              <dt>Banco</dt><dd>{d.account.bank}</dd>
              <dt>Tipo</dt><dd>{d.account.accountType === "CHECKING" ? "Cuenta corriente" : "Caja de ahorro"}</dd>
              <dt>Número</dt><dd className={v.num}>{d.account.accountNumber}</dd>
              <dt>Titular de la cuenta</dt><dd>{d.account.holderName}</dd>
            </dl>
          ) : <p>Sin cuenta</p>}
        </div>
      </div>

      {!correcting ? (
        <>
          <ul className={v.checks}>
            <li className={d.emailConfirmed ? v.checkOk : v.checkWarn}>{d.emailConfirmed ? "El correo está confirmado." : "Esta tienda no tiene un correo confirmado."}</li>
            <li className={d.holderMatches ? v.checkOk : v.checkWarn}>{d.holderMatches ? "El titular de la cuenta coincide con el del CI." : "El titular de la cuenta no coincide con el del documento."}</li>
            <li className={v.checkInfo}>Compara la foto del CI con el nombre y el número escritos.</li>
          </ul>
          <div className={v.actions}>
            <button type="button" className={`${s.btn} ${s.btnOutline}`} disabled={busy} onClick={() => setCorrecting(true)}>Pedir corrección</button>
            <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={busy} onClick={() => void act(() => platformApi.approveVerification(d.tenantId, d.account?.updatedAt ?? null), `Cobros activos para ${d.name}. Le avisamos por correo.`)}>Aprobar cobros</button>
          </div>
        </>
      ) : (
        <fieldset className={v.correction}>
          <legend className={v.colTitle}>Qué dato debe corregir</legend>
          <div className={v.choices} role="radiogroup" aria-label="Qué dato debe corregir" onKeyDown={radioGroupKeys}>
            {FIELDS.map(([k, l]) => [k, k === "BACK_PHOTO" && !person ? "CI del representante" : k === "FRONT_PHOTO" && !person ? "Foto del NIT" : l] as const).map(([k, l], i) => (
              <button key={k} type="button" role="radio" aria-checked={field === k} tabIndex={radioTabIndex(field === k, i, field !== null)} className={v.choice} onClick={() => setField(k)}>{l}</button>
            ))}
          </div>
          <label className={v.label} htmlFor="correction-reason">Motivo, lo verá el vendedor</label>
          <textarea id="correction-reason" className={v.reason} rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className={v.actions}>
            <button type="button" className={`${s.btn} ${s.btnQuiet}`} disabled={busy} onClick={() => setCorrecting(false)}>Cancelar</button>
            <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={busy || !field || reason.trim().length < 5}
              onClick={() => void act(() => platformApi.requestCorrection(d.tenantId, field!, reason.trim()), `Pedimos a ${d.name} que corrija un dato.`)}>Enviar corrección</button>
          </div>
        </fieldset>
      )}

      {zoom && <Zoom src={doc(zoom)} onClose={() => setZoom(null)} />}
    </section>
  );
}

function Zoom({ src, onClose }: { src: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    ref.current?.querySelector("button")?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); if (e.key === "Escape") onClose(); } };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); back?.focus(); };
  }, [onClose]);
  return (
    <div ref={ref} className={v.zoom} role="dialog" aria-modal="true" aria-label="Foto del documento" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- private image */}
      <img src={src} alt="Foto del documento" />
      <button type="button" className={`${s.btn} ${s.btnDark}`} onClick={onClose}>Cerrar</button>
    </div>
  );
}
