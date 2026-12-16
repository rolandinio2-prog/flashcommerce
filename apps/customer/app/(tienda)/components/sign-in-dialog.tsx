"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

import SignIn from "./sign-in";
import s from "./account.module.css";

/** Signing in on top of the checkout, Mis pedidos or a live: what the buyer had open stays as it was. */
export default function SignInDialog({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    return () => {
      dialog.close();
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return createPortal(
    // React bubbles events through the portal: keep them away from the dialog or form underneath.
    <dialog ref={ref} className={`${s.screen} ${s.dialog}`} aria-label="Ingresar" onSubmit={(event) => event.stopPropagation()}
      onCancel={(event) => { event.preventDefault(); event.stopPropagation(); onClose(); }}>
      <SignIn onDone={onDone} onLeave={onClose} />
    </dialog>,
    document.body,
  );
}
