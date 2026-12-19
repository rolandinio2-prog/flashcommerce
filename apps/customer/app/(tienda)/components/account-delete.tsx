"use client";

import { useState } from "react";

import { accountApi, CHANNEL_NAME, codeChannel, refreshAccountStatus, useAccountStatus, type CodeChannel, type DeletionBlocker } from "../../../lib/account-api";
import { forgetBuyer } from "../../../lib/buyer-device";
import { FlashApiError } from "../../../lib/flash-api";
import { COMPANY } from "../../../lib/legal";
import { LinkRow, toSignIn, useAccountData, Waiting } from "./account-pages";
import { Icon, type IconName } from "./fp-icons";
import { apiError, clock, CodeStep, inSeconds, OFFLINE } from "./sign-in";
import { Alert, Head } from "./sign-in-parts";
import s from "./account.module.css";

const load = async () => {
  const [me, { blockers }] = await Promise.all([accountApi.me(), accountApi.deletion()]);
  return { me, blockers };
};

/** Why it cannot go yet (Pencil ifMWG and its annotated variants), and what has to happen first. */
function explain({ kind, store, orderNumber }: DeletionBlocker): { reason: string; title: string; next: string; icon: IconName } {
  const order = orderNumber ? `Pedido #${orderNumber} de ${store}` : `Pedido de ${store}`;
  if (kind === "AUCTION") return orderNumber
    ? { reason: "ganaste una subasta y falta pagarla", title: `${order}, subasta sin pagar`, next: "Cuando la pagues o venza el plazo, vuelve aquí para eliminar tu cuenta.", icon: "gavel" }
    : { reason: "vas ganando una subasta", title: `Subasta de ${store}`, next: "Cuando termine, vuelve aquí para eliminar tu cuenta.", icon: "gavel" };
  if (kind === "REFUND") return { reason: "tienes una devolución en proceso", title: `${order}, en devolución`, next: "Cuando recibas el dinero, vuelve aquí para eliminar tu cuenta.", icon: "cash" };
  if (kind === "RESERVATION") return { reason: "tienes una reserva de mesa", title: `Reserva en ${store}`, next: "Cuando pase, vuelve aquí para eliminar tu cuenta. Si no vas a ir o no la hiciste tú, pide a la tienda que la cancele.", icon: "calendar" };
  return { reason: "tienes un pedido en curso", title: `${order}, en curso`, next: "Cuando lo recibas, vuelve aquí para eliminar tu cuenta. Si ya lo tienes, pide a la tienda que lo cierre.", icon: "orders" };
}

const tracking = (blocker: DeletionBlocker) => (blocker.trackingToken ? `/track/${encodeURIComponent(blocker.trackingToken)}` : undefined);

/** «Eliminar mi cuenta» (Pencil fmau0, ifMWG, IVN3y, zt7BZ). */
export function DeleteAccountPage() {
  return <main className={`${s.screen} ${s.page}`}><DeleteAccount /></main>;
}

function DeleteAccount() {
  const { data, error: failed, reload } = useAccountData(load);
  const status = useAccountStatus();
  const [step, setStep] = useState<"intro" | "code" | "locked" | "done">("intro");
  const [channel, setChannel] = useState<CodeChannel>("SMS");
  const [testCode, setTestCode] = useState<string>();
  const [resendAt, setResendAt] = useState(0);
  const [wait, setWait] = useState({ until: 0, minutes: 15 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const keep = () => window.location.assign("/cuenta");
  function lock(seconds: number) {
    setWait({ until: inSeconds(seconds), minutes: Math.max(1, Math.ceil(seconds / 60)) });
    setStep("locked");
  }
  /** Something began while this page was open, or the session ended. */
  async function changed(failure: unknown) {
    if (failure instanceof FlashApiError && failure.status === 401) { toSignIn(); return true; }
    if (apiError(failure)?.code !== "ACCOUNT_BUSY") return false;
    await reload();
    setStep("intro");
    return true;
  }

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const sent = await accountApi.deletionCode();
      setChannel(sent.channel);
      setTestCode(sent.testCode);
      setResendAt(inSeconds(sent.resendInSeconds));
      setStep("code");
      return true;
    } catch (failure) {
      if (await changed(failure)) return false;
      const known = apiError(failure);
      const seconds = known?.retryAfterSeconds ?? 0;
      if (known?.code === "PHONE_LOCKED") lock(seconds);
      else if (known?.code === "SEND_LIMIT") setError(`Pediste varios códigos. Podrás pedir otro desde ${clock(inSeconds(seconds))}.`);
      else if (known?.code === "SEND_COOLDOWN" && resendAt) {
        // The code sent from here is still the valid one: go back to it.
        setResendAt(inSeconds(seconds));
        setStep("code");
      }
      else if (known?.code === "CHANNEL_OFF") setError(`Por ahora no podemos enviar códigos. Inténtalo más tarde o escribe a ${COMPANY.privacyEmail}.`);
      // Without one, the wait comes from the code used to sign in, which does not delete.
      else setError(known?.message ?? OFFLINE);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function remove(code: string) {
    try {
      await accountApi.deleteAccount(code);
    } catch (failure) {
      if (await changed(failure)) return;
      throw failure;
    }
    forgetBuyer();
    void refreshAccountStatus();
    setStep("done");
  }

  if (step === "done") return (
    <div className={s.flow}>
      <div className={`${s.content} ${s.ended}`}>
        <Head title="Eliminamos tu cuenta">Cerramos tu sesión en todos tus dispositivos. Puedes seguir comprando como invitado o crear otra cuenta cuando quieras.</Head>
      </div>
      <div className={s.actions}><a className={s.primary} href="/tiendas">Ir a Inicio</a></div>
    </div>
  );

  if (!data || !status) return (
    <div className={`${s.content} ${s.account}`}>
      <a href="/cuenta" className={s.round} aria-label="Volver a Mi cuenta"><Icon name="back" /></a>
      <div className={s.head}><h1>Eliminar mi cuenta</h1></div>
      <Waiting error={failed} onRetry={() => void reload()} />
    </div>
  );

  const ending = data.me.phone.slice(-4);

  if (step === "locked") return (
    <div className={s.flow}>
      <div className={`${s.content} ${s.codeContent}`}>
        <a href="/cuenta" className={s.round} aria-label="Volver a Mi cuenta"><Icon name="back" /></a>
        <Head title={wait.minutes === 1 ? "Espera 1 minuto" : `Espera ${wait.minutes} minutos`}>
          Hubo demasiados intentos con el número terminado en {ending}. Para proteger tu cuenta, podrás pedir otro código desde {clock(wait.until)}.
        </Head>
      </div>
      <div className={s.actions}><a className={s.quiet} href="/cuenta">Volver a Mi cuenta</a></div>
    </div>
  );

  if (step === "code") return (
    <CodeStep phone={data.me.phone} channel={channel} testCode={testCode} resendAt={resendAt} sending={busy} sendError={error}
      copy={{
        title: "Confirma que eres tú", back: "Volver a Eliminar mi cuenta", submit: "Eliminar mi cuenta", busy: "Eliminando…", other: "Conservar mi cuenta",
        text: (via, end) => `Escribe el código que enviamos por ${via} al número terminado en ${end}. Al confirmarlo, se elimina tu cuenta.`,
      }}
      onVerify={remove} onResend={send} onBack={() => { setError(null); setStep("intro"); }} onOther={keep} onLocked={lock} />
  );

  if (data.blockers.length) {
    const [first] = data.blockers;
    const only = data.blockers.length === 1;
    const { title, next, icon, reason } = explain(first);
    const href = tracking(first);
    // The key makes a new title, which takes the focus when this appears after asking for the code.
    return (
      <div key="blocked" className={s.flow}>
        <div className={`${s.content} ${s.codeContent}`}>
          <a href="/cuenta" className={s.round} aria-label="Volver a Mi cuenta"><Icon name="back" /></a>
          <Head title="Eliminar mi cuenta">Todavía no puedes eliminarla: {only ? reason : "primero tiene que terminar lo siguiente"}.</Head>
          {only
            ? <p className={s.note}><Icon name={icon} size={18} /><span>{title}. {next}</span></p>
            : <ul className={s.rows}>{data.blockers.map((blocker, index) => {
              const item = explain(blocker);
              return <LinkRow key={index} href={tracking(blocker)} icon={item.icon} title={item.title} detail={item.next} />;
            })}</ul>}
        </div>
        <div className={s.actions}>
          {only && href && <a className={s.primary} href={href}>Ver seguimiento</a>}
          <a className={s.quiet} href="/cuenta">Volver a Mi cuenta</a>
        </div>
      </div>
    );
  }

  return (
    <div key="intro" className={s.flow}>
      <div className={`${s.content} ${s.codeContent}`}>
        <a href="/cuenta" className={s.round} aria-label="Volver a Mi cuenta"><Icon name="back" /></a>
        <Head title="Eliminar mi cuenta">Es definitivo. No podremos recuperar tu cuenta después.</Head>
        {error && <Alert>{error}</Alert>}
        <ul className={s.effects}>
          <li><Icon name="trash" /><span>Borramos tu nombre, celular, correo y direcciones.</span></li>
          <li><Icon name="logout" /><span>Se cierra tu sesión en todos tus dispositivos.</span></li>
          <li><Icon name="orders" /><span>Las tiendas conservan el registro de tus compras, sin tus datos personales, salvo los de la cuenta donde recibiste una devolución y los de quien recogió una encomienda.</span></li>
        </ul>
        <p className={s.note}><Icon name="shield" size={18} /><span>Para confirmar que eres tú, te enviaremos un código por {CHANNEL_NAME[codeChannel(status)]} al número terminado en {ending}.</span></p>
      </div>
      <div className={s.actions}>
        <button type="button" className={s.primary} disabled={busy} onClick={() => void send()}>
          {busy ? <><span className={s.spinner} aria-hidden="true" />Enviando código…</> : "Enviar código para eliminar"}
        </button>
        {!busy && <a className={s.quiet} href="/cuenta">Conservar mi cuenta</a>}
      </div>
    </div>
  );
}
