"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

import { NavIcon } from "./ops-strip";
import s from "./ops-caja.module.css";

/** Dialog of Ops and Caja: centered on a computer, the whole screen on a phone (T7). Escape and the X do the same. */
export default function OpsDialog({ title, subtitle, busy = false, onClose, children, actions, head }: {
  title: string; subtitle?: ReactNode; busy?: boolean; onClose: () => void; children: ReactNode; actions?: ReactNode;
  /** Shown at the left of the title (a photo). */
  head?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement as HTMLElement | null;
    dialog?.showModal();
    dialog?.querySelector<HTMLElement>("[data-first]")?.focus();
    return () => { dialog?.close(); if (opener?.isConnected) opener.focus(); };
  }, []);
  return (
    <dialog ref={ref} className={s.dialog} aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className={s.dialogBody}>
        <div className={s.dialogHead}>
          {head}
          <div className={s.dialogTitles}><h2 id={titleId}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
          <button type="button" className={s.close} disabled={busy} onClick={onClose} aria-label="Cerrar"><NavIcon name="x" /></button>
        </div>
        {children}
      </div>
      {actions && <div className={s.dialogActions}>{actions}</div>}
    </dialog>
  );
}
