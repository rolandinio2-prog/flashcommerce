"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";

import { accountApi, showPhone, useAccountStatus, type CodeChannel } from "../../../lib/account-api";
import { FlashApiError } from "../../../lib/flash-api";
import { Icon, type IconName } from "./fp-icons";
import s from "./account.module.css";

type Step = "phone" | "code" | "locked" | "profile";
type SignInResult = "SIGNED_IN" | "PROFILE_REQUIRED";

const OFFLINE = "No pudimos conectarnos. Revisa tu conexión e inténtalo otra vez.";
const apiError = (error: unknown) => (error instanceof FlashApiError && error.code ? error : null);
const inSeconds = (seconds: number) => Date.now() + seconds * 1000;

/** «las 10:41», or «mañana a las 10:41» when the wait passes midnight. */
function clock(at: number) {
  const date = new Date(at);
  const time = date.toLocaleTimeString("es-BO", { hour: "numeric", minute: "2-digit", hour12: false });
  return date.toDateString() === new Date().toDateString() ? `las ${time}` : `mañana a las ${time}`;
}

function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return <p id={id} role="alert" className={s.error}><Icon name="alert" size={16} /><span>{children}</span></p>;
}

function Alert({ children }: { children: ReactNode }) {
  return <p role="alert" className={s.alert}><Icon name="alert" size={18} /><span>{children}</span></p>;
}

function Head({ title, textId, children }: { title: string; textId?: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Each step replaces the last one: a screen reader starts at its title.
  useEffect(() => { heading.current?.focus(); }, []);
  return <div className={s.head}><h1 ref={heading} tabIndex={-1}>{title}</h1><p id={textId}>{children}</p></div>;
}

function LegalLinks() {
  return (
    <div className={s.legal}>
      <a href="/terminos" target="_blank" rel="noreferrer">Términos</a>
      <a href="/privacidad" target="_blank" rel="noreferrer">Política de privacidad</a>
    </div>
  );
}

/**
 * Sign in or sign up with a phone (Pencil gtCgF, oV7U5, aQTP2, yJsAS, piKJs, dmYt7, D6U522, X50WD, Qk4cW, XB5iY,
 * G0b3d, Q5OTK, L1Ap5). `onDone` runs with the session open; `onLeave` keeps the buyer as a guest.
 */
export default function SignIn({ onDone, onLeave }: { onDone: () => void; onLeave: () => void }) {
  const status = useAccountStatus();
  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState("");
  const [channel, setChannel] = useState<CodeChannel>("WHATSAPP");
  const [testCode, setTestCode] = useState<string>();
  const [resendAt, setResendAt] = useState(0);
  const [wait, setWait] = useState({ until: 0, minutes: 15 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toPhone = useCallback(() => { setStep("phone"); setError(null); setWait({ until: 0, minutes: 15 }); }, []);
  function lock(seconds: number) {
    setWait({ until: inSeconds(seconds), minutes: Math.max(1, Math.ceil(seconds / 60)) });
    setStep("locked");
  }

  async function send(via: CodeChannel) {
    setBusy(true);
    setError(null);
    try {
      const sent = await accountApi.sendCode(phone, via);
      setChannel(via);
      setTestCode(sent.testCode);
      setResendAt(inSeconds(sent.resendInSeconds));
      setStep("code");
      return true;
    } catch (failure) {
      const known = apiError(failure);
      const seconds = known?.retryAfterSeconds ?? 0;
      if (known?.code === "PHONE_LOCKED") lock(seconds);
      else if (known?.code === "SEND_COOLDOWN") {
        // The last code is still the valid one: go back to it.
        setResendAt(inSeconds(seconds));
        setStep("code");
      } else if (known?.code === "SEND_LIMIT") {
        const until = inSeconds(seconds);
        setWait({ until, minutes: 0 });
        setError(`Pediste varios códigos. Podrás pedir otro desde ${clock(until)}.`);
      } else setError(known?.message ?? OFFLINE);
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!status) return <div className={s.flow}><div className={s.content}><p role="status" className={s.help}>Cargando…</p></div></div>;

  if (!status.phoneSignIn) return (
    <div className={s.flow}>
      <div className={s.content}>
        <button type="button" className={s.round} aria-label="Cerrar" onClick={onLeave}><Icon name="close" /></button>
        <Head title="El ingreso no está disponible">Puedes comprar como invitado. Tus pedidos quedan guardados en este celular.</Head>
      </div>
      <div className={s.actions}><button type="button" className={s.primary} onClick={onLeave}>Seguir como invitado</button></div>
    </div>
  );

  if (step === "phone") return (
    <PhoneStep phone={phone} busy={busy} alert={error} waitUntil={wait.until} onSend={() => void send("WHATSAPP")} onLeave={onLeave}
      onPhone={(value) => { setPhone(value); setError(null); setWait({ until: 0, minutes: 15 }); }} />
  );

  if (step === "locked") return (
    <div className={s.flow}>
      <div className={s.content}>
        <button type="button" className={s.round} aria-label="Volver al celular" onClick={toPhone}><Icon name="back" /></button>
        <Head title={wait.minutes === 1 ? "Espera 1 minuto" : `Espera ${wait.minutes} minutos`}>
          Hubo demasiados intentos con el número terminado en {phone.slice(-4)}. Para proteger tu cuenta, podrás pedir otro código desde {clock(wait.until)}.
        </Head>
      </div>
      <div className={s.actions}>
        <button type="button" className={s.quiet} onClick={() => { setPhone(""); toPhone(); }}>Usar otro número</button>
        <button type="button" className={s.quiet} onClick={onLeave}>Seguir como invitado</button>
      </div>
    </div>
  );

  if (step === "code") return (
    <CodeStep phone={phone} channel={channel} sms={status.sms} testCode={testCode} resendAt={resendAt} sending={busy} sendError={error}
      onResend={send} onBack={toPhone} onLocked={lock}
      onVerified={(result) => { if (result === "SIGNED_IN") onDone(); else setStep("profile"); }} />
  );

  return <ProfileStep phone={phone} onBack={toPhone} onDone={onDone} onExpired={(message) => { toPhone(); setError(message); }} />;
}

function PhoneStep({ phone, onPhone, busy, alert, waitUntil, onSend, onLeave }: {
  phone: string; onPhone: (value: string) => void; busy: boolean; alert: string | null; waitUntil: number; onSend: () => void; onLeave: () => void;
}) {
  const id = useId();
  const [invalid, setInvalid] = useState(false);
  // The wait that already ended; the button opens by itself when the current one does.
  const [ended, setEnded] = useState(0);
  useEffect(() => {
    if (!waitUntil) return;
    const timer = window.setTimeout(() => setEnded(waitUntil), Math.max(0, waitUntil - Date.now()));
    return () => window.clearTimeout(timer);
  }, [waitUntil]);
  const waiting = waitUntil > ended;
  const ready = /^[67]\d{7}$/.test(phone);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready) setInvalid(true);
    else if (!busy && !waiting) onSend();
  }

  return (
    <form className={s.flow} noValidate onSubmit={submit}>
      <div className={s.content}>
        <button type="button" className={s.round} aria-label="Cerrar" onClick={onLeave}><Icon name="close" /></button>
        <Head title="Ingresa o crea tu cuenta">Una sola cuenta para todas las tiendas de FastPay.</Head>
        {alert && <Alert>{alert}</Alert>}
        <div className={s.form}>
          <div className={s.field}>
            <label htmlFor={`${id}-phone`}>Celular</label>
            <div className={s.input} data-invalid={invalid}>
              <span className={s.prefix}>+591</span>
              <input id={`${id}-phone`} type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="7 000 0000" value={showPhone(phone)} disabled={busy}
                aria-invalid={invalid} aria-describedby={`${id}-help`}
                onBlur={() => setInvalid(phone.length > 0 && !ready)}
                onChange={(event) => { setInvalid(false); onPhone(event.target.value.replace(/\D/g, "").replace(/^(?:00591|591)(?=[67])/, "").slice(0, 8)); }} />
            </div>
            {invalid
              ? <FieldError id={`${id}-help`}>Escribe un celular de Bolivia: 8 dígitos que empiezan en 6 o 7.</FieldError>
              : <p id={`${id}-help`} className={s.help}>Lo usamos para tu ingreso. También lo ven la tienda y el repartidor de tus pedidos.</p>}
          </div>
          <button type="submit" className={s.primary} disabled={!ready || busy || waiting}>
            {busy ? <><span className={s.spinner} aria-hidden="true" />Enviando código…</> : "Enviar código por WhatsApp"}
          </button>
        </div>
      </div>
      <div className={s.actions}>
        <button type="button" className={s.quiet} disabled={busy} onClick={onLeave}>Seguir como invitado</button>
        <LegalLinks />
      </div>
    </form>
  );
}

function CodeStep({ phone, channel, sms, testCode, resendAt, sending, sendError, onResend, onBack, onLocked, onVerified }: {
  phone: string; channel: CodeChannel; sms: boolean; testCode?: string; resendAt: number; sending: boolean; sendError: string | null;
  onResend: (channel: CodeChannel) => Promise<boolean>; onBack: () => void; onLocked: (seconds: number) => void; onVerified: (result: SignInResult) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(1);
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.ceil((resendAt - Date.now()) / 1000)));
    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 500);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [resendAt]);

  // The keyboard opens here, so the phone can offer the code it receives.
  useEffect(() => { input.current?.focus(); }, []);

  async function confirm(event: FormEvent) {
    event.preventDefault();
    if (code.length !== 6 || busy || error) return;
    setBusy(true);
    try {
      onVerified((await accountApi.verifyCode(phone, code)).status);
    } catch (failure) {
      const known = apiError(failure);
      if (known?.code === "PHONE_LOCKED") { onLocked(known.retryAfterSeconds ?? 900); return; }
      setError(known?.message ?? OFFLINE);
      setExpired(known?.code === "CODE_EXPIRED");
      setBusy(false);
      requestAnimationFrame(() => input.current?.focus());
    }
  }
  async function again(event: MouseEvent<HTMLButtonElement>) {
    if (!(await onResend(event.currentTarget.value as CodeChannel))) return;
    setCode("");
    setError(null);
    setExpired(false);
    input.current?.focus();
  }

  const problem = error ?? sendError;
  const resend: { via: CodeChannel; label: string; icon: IconName }[] = [{ via: "WHATSAPP", label: "Enviar otro por WhatsApp", icon: "chat" }];
  if (sms) resend.push({ via: "SMS", label: "Enviar por SMS", icon: "sms" });

  return (
    <form className={s.flow} noValidate onSubmit={(event) => void confirm(event)}>
      <div className={`${s.content} ${s.codeContent}`}>
        <button type="button" className={s.round} aria-label="Volver al celular" disabled={busy} onClick={onBack}><Icon name="back" /></button>
        <Head title="Ingresa tu código" textId={`${id}-sent`}>
          Enviamos un código de 6 dígitos por {channel === "SMS" ? "SMS" : "WhatsApp"} al número terminado en {phone.slice(-4)}.{expired ? "" : " Vence en 5 minutos."}
        </Head>
        <div className={s.codeBlock}>
          <div className={s.boxes} data-invalid={Boolean(error)}>
            <input ref={input} aria-label="Código de 6 dígitos" aria-invalid={Boolean(error)} aria-describedby={problem ? `${id}-error` : `${id}-sent`}
              inputMode="numeric" autoComplete="one-time-code" value={code} disabled={busy}
              onChange={(event) => { setError(null); setCode(event.target.value.replace(/\D/g, "").slice(0, 6)); }} />
            {Array.from({ length: 6 }, (_, index) => (
              <span key={index} aria-hidden="true" className={s.box} data-active={index === Math.min(code.length, 5)}>{code[index] ?? ""}</span>
            ))}
          </div>
          {problem && <FieldError id={`${id}-error`}>{problem}</FieldError>}
        </div>
        {!busy && (
          <div className={s.resend}>
            {left > 0
              ? <p><Icon name="timer" size={16} />Puedes pedir otro código en {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</p>
              : resend.map(({ via, label, icon }) => (
                <button key={via} type="button" disabled={sending} value={via} onClick={again}><Icon name={icon} size={18} />{label}</button>
              ))}
          </div>
        )}
        {testCode && <p className={s.note} role="status"><Icon name="alert" size={18} /><span>Modo de prueba: no se envía ningún mensaje. Tu código es <b>{testCode}</b>.</span></p>}
        <p className={s.note}><Icon name="shield" size={18} /><span>No compartas este código. FastPay nunca te lo pide por llamada ni por chat.</span></p>
      </div>
      <div className={s.actions}>
        <button type="submit" className={s.primary} disabled={code.length !== 6 || busy || Boolean(error)}>
          {busy ? <><span className={s.spinner} aria-hidden="true" />Confirmando…</> : "Confirmar código"}
        </button>
        {!busy && <button type="button" className={s.quiet} onClick={onBack}>Usar otro número</button>}
      </div>
    </form>
  );
}

type ProfileField = "firstName" | "lastName" | "email" | "terms";
type ProfileErrors = Partial<Record<ProfileField, string>>;
const FIELD_OF_CODE: Record<string, ProfileField> = { FIRST_NAME: "firstName", LAST_NAME: "lastName", EMAIL: "email", TERMS: "terms" };

function emailProblem(email: string) {
  if (!email || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return undefined;
  return /^[^\s@]+@[^\s@.]+$/.test(email) ? "Revisa el correo: le falta el final, como .com." : "Revisa el correo: debe ser como nombre@correo.com.";
}

function TextField({ label, value, onChange, error, help, disabled, ...input }: {
  label: ReactNode; value: string; onChange: (value: string) => void; error?: string; help?: string; disabled: boolean;
  type?: string; autoComplete: string; maxLength: number; placeholder?: string; required?: boolean;
}) {
  const id = useId();
  return (
    <div className={s.field}>
      <label htmlFor={id}>{label}</label>
      <div className={s.input} data-invalid={Boolean(error)}>
        <input {...input} id={id} value={value} disabled={disabled} aria-invalid={Boolean(error)} aria-describedby={error || help ? `${id}-help` : undefined}
          onChange={(event) => onChange(event.target.value)} />
      </div>
      {error ? <FieldError id={`${id}-help`}>{error}</FieldError> : help && <p id={`${id}-help`} className={s.help}>{help}</p>}
    </div>
  );
}

function ProfileStep({ phone, onBack, onDone, onExpired }: { phone: string; onBack: () => void; onDone: () => void; onExpired: (message: string) => void }) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [terms, setTerms] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const edit = (field: ProfileField, change: () => void) => { setErrors((current) => ({ ...current, [field]: undefined })); change(); };
  function show(found: ProfileErrors) {
    setErrors(found);
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('input[aria-invalid="true"]')?.focus());
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const found: ProfileErrors = {
      firstName: firstName.trim() ? undefined : "Escribe tu nombre.",
      lastName: lastName.trim() ? undefined : "Escribe tu apellido.",
      email: emailProblem(email.trim()),
      terms: terms ? undefined : "Acepta los términos para crear tu cuenta.",
    };
    if (Object.values(found).some(Boolean)) { show(found); return; }
    setBusy(true);
    setAlert(null);
    try {
      await accountApi.signUp({ firstName, lastName, email: email.trim(), marketing, acceptTerms: terms });
      onDone();
    } catch (failure) {
      setBusy(false);
      const known = apiError(failure);
      if (known?.code === "SIGNUP_EXPIRED") { onExpired(known.message); return; }
      const field = known?.code ? FIELD_OF_CODE[known.code] : undefined;
      if (known && field) show({ [field]: known.message });
      else setAlert(known?.message ?? OFFLINE);
    }
  }

  return (
    <form ref={form} className={s.flow} noValidate onSubmit={(event) => void submit(event)}>
      <div className={s.content}>
        <button type="button" className={s.round} aria-label="Volver al celular" disabled={busy} onClick={onBack}><Icon name="back" /></button>
        <Head title="Completa tus datos">Los pedimos una sola vez para tus pedidos en cualquier tienda.</Head>
        {alert && <Alert>{alert}</Alert>}
        <div className={s.form}>
          <TextField label="Nombre" value={firstName} onChange={(value) => edit("firstName", () => setFirstName(value))} error={errors.firstName} disabled={busy} autoComplete="given-name" maxLength={60} required />
          <TextField label="Apellido" value={lastName} onChange={(value) => edit("lastName", () => setLastName(value))} error={errors.lastName} disabled={busy} autoComplete="family-name" maxLength={60} required />
          <div className={s.field}>
            <label htmlFor={`${id}-phone`}>Celular</label>
            <div className={`${s.input} ${s.locked}`}>
              <span className={s.prefix}>+591</span>
              <input id={`${id}-phone`} value={showPhone(phone)} readOnly aria-describedby={`${id}-phone-ok`} />
              <Icon name="lock" size={16} />
            </div>
            <p id={`${id}-phone-ok`} className={s.ok}><Icon name="check" size={16} />Verificado</p>
          </div>
          <TextField label={<>Correo <span>(opcional)</span></>} value={email} onChange={(value) => edit("email", () => setEmail(value))} error={errors.email} disabled={busy}
            type="email" autoComplete="email" maxLength={254} placeholder="nombre@correo.com" help="Te avisaremos por aquí si cambia algo en tu cuenta." />
        </div>
        <div className={s.consents}>
          <label className={s.check}>
            <input type="checkbox" checked={terms} disabled={busy} aria-invalid={Boolean(errors.terms)} aria-describedby={errors.terms ? `${id}-terms` : undefined}
              onChange={(event) => { const { checked } = event.target; edit("terms", () => setTerms(checked)); }} />
            <span>Acepto los Términos y la Política de privacidad.</span>
          </label>
          {errors.terms && <FieldError id={`${id}-terms`}>{errors.terms}</FieldError>}
          <LegalLinks />
          <label className={s.check}>
            <input type="checkbox" checked={marketing} disabled={busy} onChange={(event) => setMarketing(event.target.checked)} />
            <span>Quiero recibir promociones de FastPay por WhatsApp.</span>
          </label>
        </div>
      </div>
      <div className={s.actions}>
        <button type="submit" className={s.primary} disabled={busy}>{busy ? <><span className={s.spinner} aria-hidden="true" />Creando tu cuenta…</> : "Crear mi cuenta"}</button>
      </div>
    </form>
  );
}
