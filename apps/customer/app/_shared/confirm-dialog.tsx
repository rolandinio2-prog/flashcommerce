"use client";

import { useEffect, useId, useRef, useState } from "react";

import s from "./confirm-dialog.module.css";

export interface Confirmation {
  title: string;
  /** What happens if they accept. Line breaks are kept. */
  body?: string;
  /** The action itself («Eliminar zona»), never «Aceptar». */
  ok: string;
  cancel: string;
  /** Red action: something is deleted, ended or lost. */
  danger?: boolean;
}
type Question = Confirmation & { done: (ok: boolean) => void };

let show: ((question: Question) => void) | null = null;

/** Asks before an action, in place of `window.confirm`: true only when the person presses the action. */
export const askConfirm = (confirmation: Confirmation) =>
  new Promise<boolean>((done) => (show ? show({ ...confirmation, done }) : done(false)));

/**
 * The one confirmation dialog of the web, mounted in the root layout. It is the one of «W6 En vivo»
 * (design/web/fastpay-web.pen, page vKbEm). The browser keeps it over any open panel, keeps the focus
 * inside and gives it back to the button that asked.
 */
export default function ConfirmDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  const current = useRef<Question | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const id = useId();

  function answer(ok: boolean) {
    const asked = current.current;
    current.current = null;
    ref.current?.close();
    setQuestion(null);
    asked?.done(ok);
  }

  useEffect(() => {
    show = (next) => {
      current.current?.done(false);
      current.current = next;
      setQuestion(next);
    };
    return () => {
      show = null;
      current.current?.done(false);
      current.current = null;
    };
  }, []);
  useEffect(() => {
    const dialog = ref.current;
    if (!question || !dialog) return;
    if (!dialog.open) dialog.showModal();
    // Escape answers here; the panel behind listens to the document and would close too.
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") event.stopPropagation(); };
    dialog.addEventListener("keydown", key);
    return () => dialog.removeEventListener("keydown", key);
  }, [question]);

  // It exists only while it asks: the panels that cover a phone screen turn off what was already on the page.
  if (!question) return null;
  return (
    <dialog ref={ref} className={s.dialog} aria-labelledby={`${id}-title`} aria-describedby={question.body ? `${id}-body` : undefined}
      onCancel={(event) => { event.preventDefault(); answer(false); }}
      onClose={() => { if (!ref.current?.open) answer(false); }}>
      <h2 id={`${id}-title`} className={s.title}>{question.title}</h2>
      {question.body && <p id={`${id}-body`} className={s.body}>{question.body}</p>}
      <div className={s.actions}>
        <button type="button" className={s.cancel} autoFocus onClick={() => answer(false)}>{question.cancel}</button>
        <button type="button" className={question.danger ? s.danger : s.primary} onClick={() => answer(true)}>{question.ok}</button>
      </div>
    </dialog>
  );
}
