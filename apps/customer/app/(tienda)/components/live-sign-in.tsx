"use client";

import { useState } from "react";

import { useAccountStatus } from "../../../lib/account-api";
import SignInDialog from "./sign-in-dialog";
import styles from "./live.module.css";

/** Commenting and bidding need an account: it opens over the live, or sends to Mis pedidos while accounts are off. */
export default function LiveSignIn({ action, menuHref, className, onDone }: { action: "comentar" | "pujar"; menuHref: string; className?: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  if (!useAccountStatus()?.phoneSignIn)
    return <p className={className}>Para {action}, ingresa con tu celular en <a href={menuHref}>Mis pedidos</a> de la tienda y vuelve aquí.</p>;
  return (
    <div className={`${styles.signIn} ${className ?? ""}`}>
      <p>Para {action}, ingresa con tu celular.</p>
      <button type="button" onClick={() => setOpen(true)}>Ingresar</button>
      {open && <SignInDialog onClose={() => setOpen(false)} onDone={() => {
        setOpen(false);
        onDone();
        // This button goes away: the focus moves to what the buyer came to do.
        window.setTimeout(() => document.querySelector<HTMLElement>(`[data-after-sign-in="${action}"]`)?.focus(), 0);
      }} />}
    </div>
  );
}
