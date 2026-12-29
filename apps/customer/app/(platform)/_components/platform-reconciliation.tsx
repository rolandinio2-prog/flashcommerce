"use client";

import { useEffect, useRef, useState } from "react";

import {
  platformApi,
  type Difference,
  type ExplainReason,
  type ReconciliationDay,
  type StatementColumns,
  type StatementFormatInput,
  type StatementPreview,
} from "../_lib/platform-api";
import { Card, Loading, SidePanel, useLoad } from "./platform-billing";
import { platformError } from "./platform-errors";
import { Field, Icon, longDate, money, s } from "./platform-ui";

type Use = "" | keyof StatementColumns;
const USES: [Use, string][] = [
  ["", "No usar"],
  ["date", "Fecha"],
  ["time", "Hora"],
  ["gloss", "Glosa"],
  ["reference", "Referencia"],
  ["debit", "Egreso"],
  ["credit", "Ingreso"],
  ["amount", "Monto con signo"],
];
const MONEY_USES = new Set<Use>(["debit", "credit", "amount"]);
const REASONS: [ExplainReason, string][] = [
  ["NOT_FASTPAY", "No es un cobro de FastPay"],
  ["OTHER_DAY", "El banco lo acreditó otro día"],
  ["OTHER", "Otro motivo"],
];
const REASON_LABEL = Object.fromEntries(REASONS) as Record<ExplainReason, string>;
const STATE: Record<Difference["state"], [string, string]> = {
  MISSING_IN_STATEMENT: ["Falta en el extracto", s.chipBad],
  ONLY_IN_STATEMENT: ["Solo en el extracto", s.chipBad],
  EXPLAINED: ["Explicada", s.chipOk],
};
const laPazDay = (at: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/La_Paz" }).format(new Date(at));
const listAmounts = (xs: number[]) => {
  const parts = xs.map((x, i) => `${i ? "una" : "Una"} de ${money(x)}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} y ${parts[parts.length - 1]}` : parts[0];
};
const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
/** «BOUTIQUE LISBETH, 21:04. El BCP…» → «BOUTIQUE LISBETH, Bs 80, confirmado por el BCP a las 21:04». */
function linkHelp(d: Difference) {
  const m = /^(.*), (\d{2}:\d{2})\./.exec(d.detail);
  if ((d.kind === "PAYMENT" || d.kind === "PLAN") && m) return `${m[1]}, ${money(d.amount)}, confirmado por el BCP a las ${m[2]}. Elige el movimiento del extracto que le corresponde.`;
  if (d.refund) return `${d.detail} ${money(d.amount)}. Si aun así corresponde a otro pago, elígelo aquí. Si lo devolviste, ciérralo con «Explicar».`;
  if (d.kind === "LINE") return `${d.detail} ${money(d.amount)}. Elige el pago o depósito que le corresponde.`;
  return `${d.detail.split(".")[0]}, ${money(d.amount)}. Elige el movimiento del extracto que le corresponde.`;
}
const hhmm = (at: string) => new Date(at).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/La_Paz" });

interface PickedFile {
  name: string;
  text: string;
}

function readFile(file: File): Promise<PickedFile> {
  return file.text().then((text) => ({ name: file.name, text }));
}

/** Design LQ3 `Plataforma, conciliación del día` (B8jqJP), with its dialogs and the format screen. */
export function ReconciliationTab({ onGoToCut }: { onGoToCut: () => void }) {
  const [date, setDate] = useState<string | undefined>(undefined);
  const [data, setData, error] = useLoad(() => platformApi.getReconciliation(date), [date]);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mapping, setMapping] = useState<PickedFile | null>(null);
  const [linking, setLinking] = useState<Difference | null>(null);
  const [explaining, setExplaining] = useState<Difference | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const wantsFormat = useRef(false);

  if (!data) return <Card title="Conciliación"><Loading error={error} what="la conciliación" /></Card>;
  const day = data.date;

  async function onFile(file: File | undefined) {
    if (!file || !data) return;
    setNotice(null);
    if (!/\.(csv|txt)$/i.test(file.name)) {
      setNotice("Guarda el extracto como CSV (en Excel: Guardar como, CSV) y cárgalo de nuevo.");
      return;
    }
    const picked = await readFile(file);
    const format = data.formats[0];
    if (wantsFormat.current || !format) {
      wantsFormat.current = false;
      setMapping(picked);
      return;
    }
    setBusy(true);
    try {
      setData(await platformApi.loadStatement(day, picked.name, picked.text, format.id));
    } catch (e) {
      setNotice(`${platformError(e)}`);
      setMapping(picked);
    } finally {
      setBusy(false);
    }
  }
  const pick = (format: boolean) => {
    wantsFormat.current = format;
    fileInput.current?.click();
  };

  if (mapping)
    return (
      <FormatScreen
        file={mapping}
        date={day}
        initial={data.formats[0]}
        onCancel={() => setMapping(null)}
        onDone={(d) => {
          setMapping(null);
          setData(d);
        }}
      />
    );

  const st = data.statement;
  const p = data.payments;
  const o = data.payouts;
  const missing = data.differences.filter((d) => d.state !== "EXPLAINED");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <input ref={fileInput} type="file" accept=".csv,.txt,text/csv" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
      <div className={s.pageHead} style={{ justifyContent: "flex-end" }}>
        <Field label="Día">
          <input className={s.input} type="date" value={day} max={data.today} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
      </div>
      {notice && <p role="alert" className={`${s.notice} ${s.bad}`}>{notice}</p>}

      <section className={s.card} aria-label="Extracto del BCP">
        <div className={s.fileRow}>
          <span className={s.fileIcon}><Icon name="sheet" size={22} /></span>
          <div style={{ flex: 1, minWidth: 240 }}>
            <p style={{ fontSize: 15, fontWeight: 600 }}>{st ? st.fileName : `Sin extracto del ${longDate(day)}`}</p>
            <p className={`${s.help} ${s.measure}`}>
              {st
                ? `${st.lineCount} movimientos del ${longDate(day)}, leídos con el formato «${st.formatName}». Lo cargó ${st.uploadedBy} ${laPazDay(st.uploadedAt) === data.today ? "hoy" : `el ${longDate(laPazDay(st.uploadedAt))}`} a las ${hhmm(st.uploadedAt)}.`
                : "Descarga el extracto del día desde la banca del BCP, guárdalo como CSV y cárgalo aquí."}
            </p>
          </div>
          {data.formats.length > 0 && <button type="button" className={`${s.btn} ${s.btnOutline}`} disabled={busy} onClick={() => pick(true)}>Cambiar formato</button>}
          <button type="button" className={st ? `${s.btn} ${s.btnOutline}` : s.btnPrimary} disabled={busy} onClick={() => pick(false)}>{busy ? "Cargando…" : st ? "Cargar otro extracto" : "Cargar extracto"}</button>
        </div>
      </section>

      <Card title={`Resultado del ${longDate(day)}`} help="Cada pago con QR, de un pedido o de un plan, debe aparecer como ingreso y cada depósito a un negocio como egreso, con el mismo monto.">
        <div className={s.facts}>
          <div><p className={s.factLabel}>Pagos con QR</p><p className={s.factValue}>{st ? `${p.matched.count} de ${p.all.count}` : p.all.count}</p><p className={s.help}>{st ? `${money(p.matched.amount)} de ${money(p.all.amount)} están en el extracto` : `${money(p.all.amount)} confirmados por el BCP`}</p></div>
          <div><p className={s.factLabel}>Depósitos a negocios</p><p className={s.factValue}>{st ? `${o.matched.count} de ${o.all.count}` : o.all.count}</p><p className={s.help}>{o.all.count ? `${money(o.all.amount)} salieron de la cuenta ese día` : "Ningún depósito ese día"}</p></div>
          <div><p className={s.factLabel}>Diferencias sin resolver</p><p className={s.factValue}>{st ? data.unresolved : "Sin extracto"}</p><p className={s.help}>{!st ? "Carga el extracto para comparar" : missing.length ? listAmounts(missing.map((d) => d.amount)) : "Todo coincide"}</p></div>
        </div>
        {data.differences.length > 0 && (
          <div style={{ overflowX: "auto" }}>
            <table className={s.innerTable} style={{ minWidth: 760 }}>
              <thead><tr><th>Movimiento</th><th className={s.num}>Monto</th><th>Estado</th><th><span className={s.srOnly}>Acciones</span></th></tr></thead>
              <tbody>
                {data.differences.map((d) => {
                  const [label, chip] = STATE[d.state];
                  return (
                    <tr key={d.kind + d.id}>
                      <td>
                        <p style={{ fontWeight: 600 }}>{d.title}</p>
                        <p className={s.help}>{d.explanation ? `${d.detail} Explicada por ${d.explanation.by}, «${REASON_LABEL[d.explanation.reason]}»: ${d.explanation.detail}` : d.detail}</p>
                      </td>
                      <td className={s.num}>{money(d.amount)}</td>
                      <td><span className={`${s.chip} ${chip}`}>{label}</span></td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        {d.state !== "EXPLAINED" && (
                          <span style={{ display: "inline-flex", gap: 8 }}>
                            {d.candidates.length ? (
                              <button type="button" className={`${s.btn} ${s.btnOutline}`} onClick={() => setLinking(d)}>Vincular</button>
                            ) : (
                              <span className={s.help} style={{ alignSelf: "center", maxWidth: 150, whiteSpace: "normal", textAlign: "right" }}>Sin otro movimiento del mismo monto</span>
                            )}
                            <button type="button" className={`${s.btn} ${s.btnOutline}`} onClick={() => setExplaining(d)}>Explicar</button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data.blockReason ? (
          <div className={s.lockBand}>
            <Icon name="lock" />
            <div style={{ flex: 1, minWidth: 260 }}>
              <p style={{ fontWeight: 600 }}>El corte del {longDate(day)} no se puede aprobar todavía.</p>
              <p className={`${s.help} ${s.measure}`}>
                {data.blockReason === "NO_STATEMENT"
                  ? "Carga el extracto del BCP de este día para compararlo con los pagos con QR."
                  : `Resuelve ${data.unresolved === 1 ? "la diferencia" : `las ${data.unresolved} diferencias`}: vincula cada una con su movimiento o explica por qué no coincide.`}
              </p>
            </div>
            <button type="button" className={`${s.btn} ${s.btnOutline}`} onClick={onGoToCut}>Ir al corte del día</button>
          </div>
        ) : (
          <div className={`${s.lockBand} ${s.lockBandOk}`}>
            <Icon name="circleCheck" />
            <p style={{ flex: 1, fontWeight: 600 }}>{p.all.count + o.all.count ? `El ${longDate(day)} está conciliado. Ya se puede aprobar su corte.` : `El ${longDate(day)} no tuvo pagos con QR ni depósitos.`}</p>
            <button type="button" className={`${s.btn} ${s.btnOutline}`} onClick={onGoToCut}>Ir al corte del día</button>
          </div>
        )}
      </Card>

      {linking && <LinkPanel date={day} diff={linking} onClose={() => setLinking(null)} onDone={(d) => { setLinking(null); setData(d); }} />}
      {explaining && <ExplainPanel date={day} diff={explaining} onClose={() => setExplaining(null)} onDone={(d) => { setExplaining(null); setData(d); }} />}
    </div>
  );
}

/** Design LQ3 `Plataforma, vincular diferencia` (KTWKb). */
function LinkPanel({ date, diff, onClose, onDone }: { date: string; diff: Difference; onClose: () => void; onDone: (d: ReconciliationDay) => void }) {
  const [choice, setChoice] = useState(diff.candidates[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <SidePanel title={`Vincular el ${lower(diff.title)}`} help={linkHelp(diff)} onClose={onClose}>
      <form
        style={{ display: "flex", flexDirection: "column", gap: 24, flex: 1 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!choice) return;
          setBusy(true);
          setError(null);
          platformApi.linkDifference(date, diff.kind, diff.id, choice).then(onDone, (err: unknown) => { setError(platformError(err)); setBusy(false); });
        }}
      >
        <fieldset className={s.choiceList} style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className={s.srOnly}>Movimiento</legend>
          {diff.candidates.map((c) => (
            <label key={c.id} className={s.choice}>
              <input type="radio" name="candidate" value={c.id} checked={choice === c.id} onChange={() => setChoice(c.id)} />
              <span style={{ flex: 1 }}><span className={s.rowName} style={{ fontWeight: 600 }}>{c.title}</span><span className={s.help}>{c.detail}</span></span>
              <span className={s.num}>{money(c.amount)}</span>
            </label>
          ))}
        </fieldset>
        <p className={s.help}>Solo se puede vincular un movimiento del mismo monto que no esté vinculado a otro pago.</p>
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
        <div className={s.panelFoot}>
          <button type="button" className={`${s.btn} ${s.btnOutline}`} onClick={onClose}>Cancelar</button>
          <button type="submit" className={s.btnPrimary} disabled={busy || !choice}>{busy ? "Guardando…" : "Vincular movimiento"}</button>
        </div>
      </form>
    </SidePanel>
  );
}

/** Design LQ3 `Plataforma, explicar diferencia` (ZAJas). */
function ExplainPanel({ date, diff, onClose, onDone }: { date: string; diff: Difference; onClose: () => void; onDone: (d: ReconciliationDay) => void }) {
  const [reason, setReason] = useState<ExplainReason>(diff.refund ? "OTHER" : diff.kind === "LINE" ? "NOT_FASTPAY" : "OTHER_DAY");
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ok = detail.trim().length >= 5;
  return (
    <SidePanel title={`Explicar el ${lower(diff.title)} de ${money(diff.amount)}`} help={`${diff.detail} La explicación queda en el historial con tu nombre.`} onClose={onClose}>
      <form
        style={{ display: "flex", flexDirection: "column", gap: 24, flex: 1 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!ok) return;
          setBusy(true);
          setError(null);
          platformApi.explainDifference(date, diff.kind, diff.id, reason, detail.trim()).then(onDone, (err: unknown) => { setError(platformError(err)); setBusy(false); });
        }}
      >
        <fieldset className={s.choiceList} style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className={s.label} style={{ fontWeight: 600, color: "var(--tinta)", marginBottom: 8 }}>Motivo</legend>
          {REASONS.map(([v, l]) => (
            <label key={v} className={s.choice} style={{ minHeight: 44 }}>
              <input type="radio" name="reason" value={v} checked={reason === v} onChange={() => setReason(v)} />
              <span>{l}</span>
            </label>
          ))}
        </fieldset>
        <Field label="Detalle" help="Al menos 5 caracteres.">
          <textarea className={s.input} style={{ minHeight: 96, padding: 14 }} maxLength={300} value={detail} onChange={(e) => setDetail(e.target.value)} />
        </Field>
        {error && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
        <div className={s.panelFoot}>
          <button type="button" className={`${s.btn} ${s.btnOutline}`} onClick={onClose}>Cancelar</button>
          <button type="submit" className={s.btnPrimary} disabled={busy || !ok}>{busy ? "Guardando…" : "Guardar explicación"}</button>
        </div>
      </form>
    </SidePanel>
  );
}

const usesOf = (c: StatementColumns | undefined, n: number): Use[] => {
  const u: Use[] = Array.from({ length: n }, () => "");
  if (c) for (const [k, v] of Object.entries(c)) if (typeof v === "number" && v < n) u[v] = k as Use;
  return u;
};

/** Design LQ3 `Plataforma, formato del extracto` (oEMKb). */
function FormatScreen({ file, date, initial, onCancel, onDone }: { file: PickedFile; date: string; initial?: { name: string } & StatementFormatInput; onCancel: () => void; onDone: (d: ReconciliationDay) => void }) {
  const [name, setName] = useState(initial?.name ?? "BCP cuenta corriente");
  const [firstRow, setFirstRow] = useState(initial?.firstRow ?? 2);
  const [dec, setDec] = useState<"." | ",">(initial?.decimalSeparator ?? ".");
  const [preview, setPreview] = useState<StatementPreview | null>(null);
  const [uses, setUses] = useState<Use[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const columns = (): StatementColumns => {
    const c: Record<string, number | null> = {};
    uses.forEach((u, i) => { if (u) c[u] = i; });
    return { date: c.date ?? -1, gloss: c.gloss ?? -1, time: c.time ?? null, reference: c.reference ?? null, credit: c.credit ?? null, debit: c.debit ?? null, amount: c.amount ?? null };
  };
  const format = (): StatementFormatInput => ({ firstRow, decimalSeparator: dec, columns: columns() });

  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      platformApi.previewStatement(file.text, uses.length ? format() : undefined).then(
        (p) => {
          if (!alive) return;
          setPreview(p);
          if (!uses.length) setUses(usesOf(initial?.columns, p.columnCount));
        },
        (e: unknown) => alive && setError(platformError(e)),
      );
    }, 250);
    return () => { alive = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the format is rebuilt from these values
  }, [file.text, firstRow, dec, uses]);

  const header = preview?.rows[firstRow - 2];
  const sample = preview?.rows.slice(firstRow - 1, firstRow + 4) ?? [];
  const r = preview?.read;
  const ofDay = r?.dates.includes(date);
  const setUse = (i: number, u: Use) => setUses((prev) => prev.map((x, j) => (j === i ? u : u && x === u ? "" : x)));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <div>
        <h2 className={s.title} style={{ fontSize: 22 }}>Formato del extracto</h2>
        <p className={s.subtitle}>Indica qué columna de «{file.name}» es cada dato. FastPay recuerda el formato para los próximos extractos.</p>
      </div>
      <section className={s.card} aria-label="Datos del formato">
        <div className={s.fieldsRow}>
          <Field label="Nombre del formato"><input className={s.input} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Los datos empiezan en la fila" help="Las filas de arriba son el encabezado del banco."><input className={s.input} type="number" min={1} max={200} value={firstRow} onChange={(e) => setFirstRow(Math.max(1, Math.min(200, Number(e.target.value) || 1)))} /></Field>
          <Field label="Separador de decimales">
            <select className={s.input} value={dec} onChange={(e) => setDec(e.target.value as "." | ",")}>
              <option value=".">Punto (1234.50)</option>
              <option value=",">Coma (1234,50)</option>
            </select>
          </Field>
        </div>
      </section>
      <Card title="Columnas del archivo" help="Elige qué es cada columna. Se necesitan la fecha, el monto (un ingreso y un egreso, o un monto con signo) y la glosa.">
        {!preview ? (
          <Loading error={error} what="el archivo" />
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className={s.mapTable}>
              <thead>
                <tr>
                  {uses.map((u, i) => (
                    <th key={i} scope="col">
                      <label>
                        Columna {String.fromCharCode(65 + (i % 26))}
                        <select className={s.input} style={u ? { borderColor: "var(--tinta)", fontWeight: 600 } : undefined} value={u} onChange={(e) => setUse(i, e.target.value as Use)}>
                          {USES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                      </label>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {header && <tr className={s.mapHead}>{uses.map((u, i) => <td key={i} style={MONEY_USES.has(u) ? { textAlign: "right" } : undefined}>{header[i] ?? ""}</td>)}</tr>}
                {sample.map((row, ri) => <tr key={ri}>{uses.map((u, i) => <td key={i} style={{ ...(u ? null : { color: "var(--piedra)" }), ...(MONEY_USES.has(u) ? { textAlign: "right" } : null) }}>{row[i] ?? ""}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
        )}
        {preview && (preview.formatError || !r || !ofDay ? (
          <p className={s.readBad} role="status"><Icon name="alert" />{preview.formatError ?? (r ? `Con este formato no hay movimientos del ${longDate(date)}. Revisa la fila de inicio y la columna de la fecha.` : "Elige las columnas.")}</p>
        ) : (
          <p className={s.readOk} role="status"><Icon name="circleCheck" />Con este formato se leen {r.lines} movimientos: {r.incoming.count} ingresos por {money(r.incoming.amount)} y {r.outgoing.count} egresos por {money(r.outgoing.amount)}.</p>
        ))}
      </Card>
      {error && preview && <p role="alert" className={`${s.notice} ${s.bad}`}>{error}</p>}
      <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
        <button type="button" className={`${s.btn} ${s.btnOutline}`} onClick={onCancel}>Cancelar</button>
        <button
          type="button"
          className={s.btnPrimary}
          disabled={busy || !ofDay || !!preview?.formatError || name.trim().length < 3}
          onClick={() => {
            setBusy(true);
            setError(null);
            platformApi
              .saveStatementFormat({ name: name.trim(), ...format() })
              .then((f) => platformApi.loadStatement(date, file.name, file.text, f.id))
              .then(onDone, (e: unknown) => { setError(platformError(e)); setBusy(false); });
          }}
        >
          {busy ? "Guardando…" : "Guardar formato y conciliar"}
        </button>
      </div>
    </div>
  );
}
