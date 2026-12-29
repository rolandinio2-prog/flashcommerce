"use client";

import { useEffect, useRef, useState } from "react";

import { canNotify, thisPhone } from "../../../lib/customer-push";
import { liveFollows, livePublic } from "../../../lib/live-api";
import s from "./live-follow.module.css";

/*
 * L3 (design: Tienda, seguir udg0w; Seguir, estados umUPa; Seguimiento, avísame vivos LeSPP;
 * En vivo, programado UlZsH / avisado Ax72X). Only inside the FastPay app: the phone is the follower and
 * it only gets notices it asked for (Apple 4.5.4).
 */

const BELL_PLUS = "M10.3 21a1.9 1.9 0 0 0 3.4 0M15 8h6M18 5v6M17 13.2c.4 1.8 1.2 2.9 2 3.8H3s3-2 3-9a6 6 0 0 1 8-5.7";
const BELL_RING = "M10.3 21a1.9 1.9 0 0 0 3.4 0M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M4 2C2.8 3.7 2 5.7 2 8M22 8c0-2.3-.8-4.3-2-6";
const Svg = ({ d }: { d: string }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

/** Whether this store does lives (and the phone's current state) without asking for permission. */
function useFollowState(tenant: string, branch: string) {
  const [state, setState] = useState<{ live: boolean; following: boolean } | null>(null);
  useEffect(() => {
    if (!canNotify()) return;
    let alive = true;
    void (async () => {
      try {
        await livePublic.current(tenant, branch);
      } catch {
        return; // no Live product: nothing to follow
      }
      const phone = await thisPhone(false);
      const following = phone ? (await liveFollows.state(tenant, phone).catch(() => null))?.following ?? false : false;
      if (alive) setState({ live: true, following });
    })();
    return () => {
      alive = false;
    };
  }, [tenant, branch]);
  return [state, setState] as const;
}

/** «Seguir» / «Siguiendo» next to the store name, with a toast and a confirmation to stop following. */
export function FollowStoreButton({ tenant, branch, store }: { tenant: string; branch: string; store: string }) {
  const [state, setState] = useFollowState(tenant, branch);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);
  if (!state?.live) return null;
  async function set(follow: boolean) {
    setBusy(true);
    const phone = await thisPhone(true);
    if (!phone) {
      setBusy(false);
      setToast("Activa las notificaciones de FastPay en los ajustes del celular para recibir el aviso.");
      return;
    }
    try {
      await liveFollows.follow(tenant, phone, follow, "STORE");
      setState({ live: true, following: follow });
      setToast(follow ? `Te avisaremos cuando ${store} haga un vivo.` : null);
    } catch {
      setToast("No se pudo guardar. Revisa tu conexión y vuelve a intentar.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className={state.following ? s.following : s.follow}
        aria-pressed={state.following}
        disabled={busy}
        onClick={() => (state.following ? dialog.current?.showModal() : void set(true))}
      >
        <Svg d={state.following ? BELL_RING : BELL_PLUS} />
        {state.following ? "Siguiendo" : "Seguir"}
      </button>
      <div role="status" aria-live="polite">{toast && <p className={s.toast}><Svg d={BELL_RING} />{toast}</p>}</div>
      <dialog ref={dialog} className={s.dialog} aria-labelledby="unfollow-title">
        <h2 id="unfollow-title">¿Dejar de seguir a {store}?</h2>
        <p>Ya no te avisaremos de sus vivos. Puedes volver a seguirla cuando quieras.</p>
        <div className={s.actions}>
          <button type="button" className={s.secondary} autoFocus onClick={() => dialog.current?.close()}>Cancelar</button>
          <button type="button" className={s.danger} onClick={() => { dialog.current?.close(); void set(false); }}>Dejar de seguir</button>
        </div>
      </dialog>
    </>
  );
}

/** Unchecked box on the order tracking page: checking it follows the store. */
export function FollowFromOrder({ tenant, branch, store }: { tenant: string; branch: string; store: string }) {
  const [state, setState] = useFollowState(tenant, branch);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!state?.live) return null;
  async function change(follow: boolean) {
    setBusy(true);
    const phone = await thisPhone(true);
    if (!phone) {
      setBusy(false);
      setNote("Activa las notificaciones de FastPay en los ajustes del celular para recibir el aviso.");
      return;
    }
    try {
      await liveFollows.follow(tenant, phone, follow, "ORDER");
      setState({ live: true, following: follow });
      setNote(null);
    } catch {
      setNote("No se pudo guardar. Revisa tu conexión y vuelve a intentar.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <label className={s.optIn}>
      <input type="checkbox" checked={state.following} disabled={busy} onChange={(e) => void change(e.target.checked)} />
      <span>
        <b>Avísame cuando {store} haga un vivo</b>
        <small role="status">{note ?? (state.following ? `Listo: ahora sigues a ${store} y te avisaremos de sus vivos.` : "Te llega una notificación cuando empieza. Lo quitas cuando quieras.")}</small>
      </span>
    </label>
  );
}

/** «Avisarme cuando empiece» on a scheduled live; tapping «Te avisaremos» takes it back. */
export function RemindButton({ tenant, sessionId, className, label = "Avisarme cuando empiece", about }: { tenant: string; sessionId: string; className: string; label?: string; /** Which live, for screen readers in a list. */ about?: string }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!canNotify()) return;
    let alive = true;
    void thisPhone(false).then(async (phone) => {
      const st = phone ? await liveFollows.state(tenant, phone, sessionId).catch(() => null) : null;
      if (alive) setOn(st?.reminding ?? false);
    });
    return () => {
      alive = false;
    };
  }, [tenant, sessionId]);
  if (on === null) return null;
  async function toggle() {
    setBusy(true);
    const phone = await thisPhone(true);
    if (!phone) {
      setBusy(false);
      setNote("Activa las notificaciones de FastPay en los ajustes del celular para recibir el aviso.");
      return;
    }
    try {
      setOn((await liveFollows.remind(sessionId, phone, !on)).reminding);
      setNote(null);
    } catch (e) {
      // A 409 means the live already started or ended: the server says so in plain words.
      setNote(e instanceof Error && /empezó|terminó/.test(e.message) ? e.message : "No se pudo guardar. Revisa tu conexión y vuelve a intentar.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" className={`${className} ${on ? s.reminded : ""}`} aria-pressed={on} disabled={busy} onClick={() => void toggle()}>
        <Svg d={on ? BELL_RING : BELL_PLUS} />
        {on ? "Te avisaremos" : label}{about && <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)" }}> de {about}</span>}
      </button>
      <div role="status" aria-live="polite">{note && <p className={s.note}>{note}</p>}</div>
    </>
  );
}
