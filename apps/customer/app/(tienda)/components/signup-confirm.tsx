"use client";

import { useEffect, useState } from "react";

import { confirmSignup, type SignupConfirmed } from "../../../lib/flash-api";
import { Icon } from "./fp-icons";
import s from "./signup.module.css";

/* A1: the link in the confirmation email creates the store and shows how to enter it. */
export default function SignupConfirm({ token }: { token: string }) {
  const [done, setDone] = useState<SignupConfirmed | null>(null);
  const [error, setError] = useState<string | null>(token ? null : "El enlace no es válido.");

  useEffect(() => {
    if (!token) return;
    confirmSignup(token).then(setDone, (e: unknown) => setError(e instanceof Error ? e.message : "No pudimos confirmar tu correo. Vuelve a intentarlo."));
  }, [token]);

  const enter = done ? `/ops?tenantCode=${encodeURIComponent(done.tenantCode)}&branchCode=${encodeURIComponent(done.branchCode)}` : "/ops";
  return (
    <main className={s.page}>
      <header className={s.bar}><div className={s.barInner}><a href="/tiendas" className={s.brand}>FastPay</a></div></header>
      <section className={`${s.content} ${s.center}`} aria-live="polite">
        {!done && !error && <p className={s.lead}>Confirmando tu correo y creando tu tienda…</p>}
        {error && (
          <>
            <h1 className={s.title}>No pudimos abrir tu tienda</h1>
            <p role="alert" className={s.error}>{error}</p>
            <a href="/vender" className={s.primary}>Volver a crear mi tienda</a>
          </>
        )}
        {done && (
          <>
            <span className={`${s.mailIcon} ${s.okIcon}`} aria-hidden="true"><Icon name="check" size={34} /></span>
            <h1 className={s.title}>{done.businessName} ya está creada</h1>
            <p className={s.lead}>Tu correo está confirmado. Para entrar a administrar tu {done.kind === "FLEET" ? "empresa" : "tienda"} usa estos datos; también te los enviamos a {done.email}.</p>
            <dl className={s.credentials}>
              <div><dt>Negocio</dt><dd>{done.tenantCode}</dd></div>
              <div><dt>Sucursal</dt><dd>{done.branchCode}</dd></div>
              <div><dt>Usuario</dt><dd>{done.userCode}</dd></div>
              <div><dt>Contraseña</dt><dd>La que elegiste</dd></div>
            </dl>
            <a href={enter} className={s.primary}>{done.kind === "FLEET" ? "Entrar a mi empresa" : "Entrar a mi tienda"}</a>
          </>
        )}
      </section>
    </main>
  );
}
