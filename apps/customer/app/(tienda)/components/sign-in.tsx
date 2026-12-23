"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type MouseEvent } from "react";

import {
  accountApi, CHANNEL_NAME, codeChannel, providersHere, resumeCheckout, sentTo, showPhone, useAccountStatus,
  type CodeChannel, type OauthDraft, type OauthProvider, type ProfileForm,
} from "../../../lib/account-api";
import { FlashApiError } from "../../../lib/flash-api";
import { Icon, type IconName } from "./fp-icons";
import { Alert, FieldError, Head, isPhone, LegalLinks, PhoneField, PROVIDER_NAME, ProviderButtons, ProviderLogo, TextField } from "./sign-in-parts";
import s from "./account.module.css";

type Step = "draft" | "phone" | "code" | "locked" | "profile" | "email" | "link";
type ProfileField = "firstName" | "lastName" | "email" | "phone" | "terms";
type ProfileErrors = Partial<Record<ProfileField, string>>;

export const OFFLINE = "No pudimos conectarnos. Revisa tu conexión e inténtalo otra vez.";
const FIELD_OF_CODE: Record<string, ProfileField> = { FIRST_NAME: "firstName", LAST_NAME: "lastName", EMAIL: "email", TERMS: "terms", PHONE_INVALID: "phone" };
const EMPTY_FORM: ProfileForm = { firstName: "", lastName: "", email: "", marketing: false, acceptTerms: false };
export const apiError = (error: unknown) => (error instanceof FlashApiError && error.code ? error : null);
export const inSeconds = (seconds: number) => Date.now() + seconds * 1000;

/** «las 10:41», or «mañana a las 10:41» when the wait passes midnight. */
export function clock(at: number) {
  const date = new Date(at);
  const time = `${date.getHours() === 1 ? "la" : "las"} ${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
  return date.toDateString() === new Date().toDateString() ? time : `mañana a ${time}`;
}

/**
 * Sign in or sign up (Pencil gtCgF, oV7U5, aQTP2, yJsAS, piKJs, dmYt7, X50WD, Qk4cW, XB5iY, G0b3d, Q5OTK, L1Ap5; with
 * Google and Apple u2ssl, Xtxfn, Bojwk, fuuXR, v9gH6t). `onDone` runs with the session open; `onLeave` keeps the buyer
 * as a guest. `next` is where Google and Apple bring them back; `fromProvider` says they just did.
 */
export default function SignIn({ onDone, onLeave, next, resume = false, fromProvider = false, failed }: {
  onDone: () => void; onLeave: () => void; next?: string;
  /** It opened over the checkout, which must open again on the way back. */ resume?: boolean;
  fromProvider?: boolean; failed?: OauthProvider;
}) {
  const status = useAccountStatus();
  const [step, setStep] = useState<Step>(fromProvider ? "draft" : "phone");
  const [draft, setDraft] = useState<OauthDraft | null>(null);
  const [phone, setPhone] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [owner, setOwner] = useState({ name: "", phone: "" });
  const [channel, setChannel] = useState<CodeChannel>("SMS");
  const [testCode, setTestCode] = useState<string>();
  const [resendAt, setResendAt] = useState(0);
  const [wait, setWait] = useState({ until: 0, minutes: 15 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(failed ? `No se completó el ingreso con ${PROVIDER_NAME[failed]}. Inténtalo otra vez o usa tu celular.` : null);

  const goTo = useCallback((target: Step, message: string | null = null) => { setStep(target); setError(message); setWait({ until: 0, minutes: 15 }); }, []);
  const restart = useCallback((message: string) => { setDraft(null); setForm(EMPTY_FORM); goTo("phone", message); }, [goTo]);
  // Where the phone is written: its own step or, coming from Google or Apple, the form.
  const toPhone = () => goTo(draft ? "profile" : "phone");

  useEffect(() => {
    if (!fromProvider) return;
    let active = true;
    accountApi.oauthDraft().then((answer) => {
      if (!active) return;
      setDraft(answer);
      setForm({ ...EMPTY_FORM, firstName: answer.firstName, lastName: answer.lastName });
      goTo("profile");
    }, (failure: unknown) => { if (active) goTo("phone", apiError(failure)?.message ?? OFFLINE); });
    return () => { active = false; };
  }, [fromProvider, goTo]);

  function lock(seconds: number) {
    setWait({ until: inSeconds(seconds), minutes: Math.max(1, Math.ceil(seconds / 60)) });
    setStep("locked");
  }

  /** `asked`: the phone's channel, from «¿No te llega al correo? Enviar por SMS»; `AUTO` lets the API choose. */
  async function send(asked: CodeChannel = "AUTO") {
    setBusy(true);
    setError(null);
    try {
      const sent = await (draft ? accountApi.oauthCode({ ...form, phone }) : accountApi.sendCode(phone, asked === "AUTO" ? undefined : asked));
      setChannel(sent.channel ?? asked);
      setTestCode(sent.testCode);
      setResendAt(inSeconds(sent.resendInSeconds));
      setStep("code");
      return true;
    } catch (failure) {
      const known = apiError(failure);
      const seconds = known?.retryAfterSeconds ?? 0;
      const field = draft && known?.code ? FIELD_OF_CODE[known.code] : undefined;
      if (known && field) { setErrors({ [field]: known.message }); setStep("profile"); }
      else if (known?.code === "SIGNUP_EXPIRED") restart(known.message);
      else if (known?.code === "PHONE_LOCKED") lock(seconds);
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

  /** «Continuar» in «Completa tus datos»: the code to confirm the address. */
  async function sendEmailCode() {
    setBusy(true);
    setError(null);
    try {
      const sent = await accountApi.signupEmailCode(form.email.trim());
      setTestCode(sent.testCode);
      setResendAt(inSeconds(sent.resendInSeconds));
      setStep("email");
      return true;
    } catch (failure) {
      const known = apiError(failure);
      const seconds = known?.retryAfterSeconds ?? 0;
      if (known?.code === "EMAIL") { setErrors({ email: known.message }); setStep("profile"); }
      else if (known?.code === "SIGNUP_EXPIRED") restart(known.message);
      else if (known?.code === "PHONE_LOCKED") lock(seconds);
      else if (known?.code === "SEND_COOLDOWN") { setResendAt(inSeconds(seconds)); setStep("email"); }
      else setError(known?.message ?? OFFLINE);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function createAccount(code: string) {
    try {
      await accountApi.signUp(form, code);
    } catch (failure) {
      const known = apiError(failure);
      // The address changed after the code went out: back to the form to send another one.
      if (known?.code === "EMAIL_CHANGED" || known?.code === "EMAIL") { setErrors({ email: known.message }); goTo("profile"); return; }
      throw failure;
    }
    onDone();
  }

  async function verify(code: string) {
    if (!draft) {
      if ((await accountApi.verifyCode(phone, code)).status === "SIGNED_IN") onDone(); else goTo("profile");
      return;
    }
    const result = await accountApi.oauthVerify(code);
    if (result.status === "SIGNED_IN") { onDone(); return; }
    setOwner(result.account);
    goTo("link");
  }

  /** The last step of each way in: creating the account or joining the two. */
  async function finish(request: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await request();
      onDone();
    } catch (failure) {
      const known = apiError(failure);
      const field = known?.code ? FIELD_OF_CODE[known.code] : undefined;
      if (known?.code === "SIGNUP_EXPIRED") restart(known.message);
      else if (known && field) setErrors({ [field]: known.message });
      else setError(known?.message ?? OFFLINE);
      setBusy(false);
    }
  }

  if (!status || step === "draft") return <div className={s.flow}><div className={s.content}><p role="status" className={s.help}>Cargando…</p></div></div>;

  if (!status.phoneSignIn) return (
    <div className={s.flow}>
      <div className={s.content}>
        <button type="button" className={s.round} aria-label="Cerrar" onClick={onLeave}><Icon name="close" /></button>
        <Head title="El ingreso no está disponible">Puedes comprar como invitado. Tus pedidos quedan guardados en este celular.</Head>
      </div>
      <div className={s.actions}><button type="button" className={s.primary} onClick={onLeave}>Seguir como invitado</button></div>
    </div>
  );

  const providers = providersHere(status);
  const offered = codeChannel(status);
  const byEmail = Boolean(status.emailCodes);
  const leaveForProvider = () => { if (resume) resumeCheckout.remember(); };

  if (step === "phone") return (
    <PhoneStep phone={phone} busy={busy} alert={error} waitUntil={wait.until} via={byEmail ? "AUTO" : offered} onSend={() => void send(byEmail ? "AUTO" : offered)} onLeave={onLeave}
      providers={providers} next={next} onLeaveForProvider={leaveForProvider}
      onPhone={(value) => { setPhone(value); setError(null); setWait({ until: 0, minutes: 15 }); }} />
  );

  if (step === "locked") return (
    <div className={s.flow}>
      <div className={`${s.content} ${s.codeContent}`}>
        <button type="button" className={s.round} aria-label="Volver al celular" onClick={toPhone}><Icon name="back" /></button>
        <Head title={wait.minutes === 1 ? "Espera 1 minuto" : `Espera ${wait.minutes} minutos`}>
          Hubo demasiados intentos con el número terminado en {phone.slice(-4)}. Para proteger tu cuenta, podrás pedir otro código desde {clock(wait.until)}.
        </Head>
        {!draft && providers.length > 0 && (
          <div className={s.providers}>
            <p className={s.leadTitle}>Si ya conectaste otra cuenta, ingresa con ella</p>
            <ProviderButtons providers={providers} next={next} onLeave={leaveForProvider} />
          </div>
        )}
      </div>
      <div className={s.actions}>
        <button type="button" className={s.quiet} onClick={() => { setPhone(""); toPhone(); }}>Usar otro número</button>
        <button type="button" className={s.quiet} onClick={onLeave}>Seguir como invitado</button>
      </div>
    </div>
  );

  if (step === "code") return (
    <CodeStep phone={phone} channel={channel} fallback={channel === "AUTO" ? offered : undefined} testCode={testCode} resendAt={resendAt} sending={busy} sendError={error}
      onVerify={verify} onResend={send} onBack={toPhone} onLocked={lock} onExpired={restart} />
  );

  if (step === "email") return (
    <CodeStep phone={phone} channel="EMAIL" copy={{ ...EMAIL_COPY, text: (_where, expired) => EMAIL_COPY.text(form.email.trim(), expired) }} testCode={testCode} resendAt={resendAt}
      sending={busy} sendError={error} onVerify={createAccount} onResend={sendEmailCode} onBack={() => goTo("profile")} onLocked={lock} onExpired={restart} />
  );

  if (step === "link" && draft) return (
    <div className={s.flow}>
      <div className={`${s.content} ${s.codeContent}`}>
        <button type="button" className={s.round} aria-label="Volver a tus datos" disabled={busy} onClick={toPhone}><Icon name="back" /></button>
        <Head title="Ya tienes una cuenta">
          El número terminado en {owner.phone} ya tiene una cuenta de FastPay. Acabas de confirmar que es tuyo, así que puedes unirla con {PROVIDER_NAME[draft.provider]}.
        </Head>
        {error && <Alert>{error}</Alert>}
        <ul className={s.rows}>
          <li className={s.row}>
            <span className={s.accountIcon}><Icon name="phone" /></span>
            <span className={s.rowText}><strong>Tu cuenta de FastPay</strong><small>{owner.name}, celular terminado en {owner.phone}</small></span>
          </li>
          <li className={s.row}>
            <span className={s.accountIcon}><ProviderLogo provider={draft.provider} /></span>
            <span className={s.rowText}><strong>Tu cuenta de {PROVIDER_NAME[draft.provider]}</strong><small>{shownEmail(draft.email) ?? "Sin correo"}</small></span>
          </li>
        </ul>
        <p className={s.lead}>Después podrás ingresar con cualquiera de las dos y verás los mismos pedidos.</p>
      </div>
      <div className={s.actions}>
        <button type="button" className={s.primary} disabled={busy} onClick={() => void finish(accountApi.oauthLink)}>
          {busy ? <><span className={s.spinner} aria-hidden="true" />Uniendo tus cuentas…</> : "Unir mis cuentas"}
        </button>
        <button type="button" className={s.quiet} disabled={busy} onClick={toPhone}>Usar otro número</button>
      </div>
    </div>
  );

  return (
    <ProfileStep draft={draft} phone={phone} confirmEmail={byEmail && !draft} form={form} errors={errors} busy={busy} alert={error}
      via={offered} onPhone={setPhone} onForm={setForm} onErrors={setErrors} onBack={() => (draft ? restart("") : goTo("phone"))}
      onSubmit={() => void (draft ? send(offered) : byEmail ? sendEmailCode() : finish(() => accountApi.signUp(form)))} />
  );
}

/** Apple lets people hide their address behind a relay of its own. */
export const shownEmail = (email: string | null) => (email?.endsWith("@privaterelay.appleid.com") ? "Correo oculto por Apple" : email);

function PhoneStep({ phone, via, onPhone, busy, alert, waitUntil, onSend, onLeave, providers, next, onLeaveForProvider }: {
  phone: string; via: CodeChannel; onPhone: (value: string) => void; busy: boolean; alert: string | null; waitUntil: number; onSend: () => void; onLeave: () => void;
  providers: OauthProvider[]; next?: string; onLeaveForProvider: () => void;
}) {
  const [invalid, setInvalid] = useState(false);
  // The wait that already ended; the button opens by itself when the current one does.
  const [ended, setEnded] = useState(0);
  useEffect(() => {
    if (!waitUntil) return;
    const timer = window.setTimeout(() => setEnded(waitUntil), Math.max(0, waitUntil - Date.now()));
    return () => window.clearTimeout(timer);
  }, [waitUntil]);
  const waiting = waitUntil > ended;
  const ready = isPhone(phone);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!isPhone(phone)) setInvalid(true);
    else if (!busy && !waiting) onSend();
  }

  return (
    <form className={s.flow} noValidate onSubmit={submit}>
      <div className={s.content}>
        <button type="button" className={s.round} aria-label="Cerrar" onClick={onLeave}><Icon name="close" /></button>
        <Head title="Ingresa o crea tu cuenta">Una sola cuenta para todas las tiendas de FastPay.</Head>
        {alert && <Alert>{alert}</Alert>}
        <div className={s.form}>
          <PhoneField value={phone} invalid={invalid} disabled={busy} help="Lo usamos para tu ingreso. También lo ven la tienda y el repartidor de tus pedidos."
            onBlur={() => setInvalid(phone.length > 0 && !isPhone(phone))} onChange={(value) => { setInvalid(false); onPhone(value); }} />
          <button type="submit" className={s.primary} disabled={!ready || busy || waiting}>
            {busy ? <><span className={s.spinner} aria-hidden="true" />Enviando código…</> : via === "AUTO" ? "Enviar código" : `Enviar código por ${CHANNEL_NAME[via]}`}
          </button>
        </div>
        {providers.length > 0 && <>
          <p className={s.or}>o</p>
          <ProviderButtons providers={providers} next={next} disabled={busy} onLeave={onLeaveForProvider} />
        </>}
      </div>
      <div className={s.actions}>
        <button type="button" className={s.quiet} disabled={busy} onClick={onLeave}>Seguir como invitado</button>
        <LegalLinks />
      </div>
    </form>
  );
}

/** What the code is for; «Eliminar mi cuenta» brings its own. */
const SIGN_IN_COPY = {
  title: "Ingresa tu código", back: "Volver al celular", submit: "Confirmar código", busy: "Confirmando…", other: "Usar otro número",
  /** `where`: «a tu correo», «por SMS al número terminado en 4567», or nothing when it is not said. */
  text: (where: string, expired: boolean) => `Enviamos un código de 6 dígitos${where ? ` ${where}` : ""}.${expired ? "" : " Vence en 5 minutos."}`,
  /** Under the timer, about where the code arrives. */
  note: (channel: CodeChannel, phone: string): string | null =>
    channel === "AUTO" ? `Si ya tienes cuenta, llega a tu correo. Si es tu primera vez, llega por ${CHANNEL_NAME.SMS} al número terminado en ${phone.slice(-4)}.`
    : channel === "EMAIL" ? "Si no lo ves, revisa la carpeta de spam." : null,
};

/** «Confirma tu correo», the last step of signing up with the phone. */
const EMAIL_COPY = {
  ...SIGN_IN_COPY, title: "Confirma tu correo", back: "Volver a tus datos", submit: "Crear mi cuenta", busy: "Creando tu cuenta…", other: "Cambiar correo",
  text: (email: string, expired: boolean) => `Enviamos un código de 6 dígitos a ${email}.${expired ? "" : " Vence en 5 minutos."}`,
};

export function CodeStep({ phone, channel, fallback, testCode, resendAt, sending, sendError, copy = SIGN_IN_COPY, onVerify, onResend, onBack, onOther = onBack, onLocked, onExpired }: {
  copy?: Omit<typeof SIGN_IN_COPY, "note"> & { note?: typeof SIGN_IN_COPY.note }; /** The second button, when it is not going back. */ onOther?: () => void;
  /** The phone's channel, offered when the code may have gone to the email: «¿No te llega al correo? Enviar por SMS». */ fallback?: CodeChannel;
  phone: string; channel: CodeChannel; testCode?: string; resendAt: number; sending: boolean; sendError: string | null;
  onResend: (channel: CodeChannel) => Promise<boolean>; onBack: () => void; onLocked: (seconds: number) => void; onExpired?: (message: string) => void;
  /** Checks the code and goes on to the next step. */ onVerify: (code: string) => Promise<void>;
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

  // The keyboard opens here, so the phone can offer the code it receives, and stays after a wrong one.
  useEffect(() => { if (!busy) input.current?.focus(); }, [busy]);

  async function confirm(event: FormEvent) {
    event.preventDefault();
    if (code.length !== 6 || busy || error) return;
    setBusy(true);
    try {
      await onVerify(code);
    } catch (failure) {
      const known = apiError(failure);
      if (known?.code === "PHONE_LOCKED") { onLocked(known.retryAfterSeconds ?? 900); return; }
      if (known?.code === "SIGNUP_EXPIRED" && onExpired) { onExpired(known.message); return; }
      setError(known?.message ?? OFFLINE);
      setExpired(known?.code === "CODE_EXPIRED");
      setBusy(false);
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
  const resend: { via: CodeChannel; label: string; icon: IconName } = channel === "AUTO"
    ? { via: "AUTO", label: "Pedir otro código", icon: "refresh" }
    : { via: channel, label: `Enviar otro por ${CHANNEL_NAME[channel]}`, icon: channel === "SMS" ? "sms" : channel === "EMAIL" ? "mail" : "chat" };
  const note = (copy.note ?? SIGN_IN_COPY.note)(channel, phone);

  return (
    <form className={s.flow} noValidate onSubmit={(event) => void confirm(event)}>
      <div className={`${s.content} ${s.codeContent}`}>
        <button type="button" className={s.round} aria-label={copy.back} disabled={busy} onClick={onBack}><Icon name="back" /></button>
        <Head title={copy.title} textId={`${id}-sent`}>
          {copy.text(sentTo(channel, phone), expired)}
        </Head>
        {note && <p className={s.plainNote}><Icon name="mail" size={18} /><span>{note}</span></p>}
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
              : <button type="button" disabled={sending} value={resend.via} onClick={again}><Icon name={resend.icon} size={18} />{resend.label}</button>}
            {fallback && <button type="button" disabled={sending || left > 0} value={fallback} onClick={again}>¿No te llega al correo? Enviar por {CHANNEL_NAME[fallback]}</button>}
          </div>
        )}
        {testCode && <p className={s.note} role="status"><Icon name="alert" size={18} /><span>Modo de prueba: no se envía ningún mensaje. Tu código es <b>{testCode}</b>.</span></p>}
        <p className={s.note}><Icon name="shield" size={18} /><span>No compartas este código. FastPay nunca te lo pide por llamada ni por chat.</span></p>
      </div>
      <div className={s.actions}>
        <button type="submit" className={s.primary} disabled={code.length !== 6 || busy || Boolean(error)}>
          {busy ? <><span className={s.spinner} aria-hidden="true" />{copy.busy}</> : copy.submit}
        </button>
        {!busy && <button type="button" className={s.quiet} onClick={onOther}>{copy.other}</button>}
      </div>
    </form>
  );
}

function emailProblem(email: string) {
  if (!email || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return undefined;
  return /^[^\s@]+@[^\s@.]+$/.test(email) ? "Revisa el correo: le falta el final, como .com." : "Revisa el correo: debe ser como nombre@correo.com.";
}

/** «Completa tus datos»: after the phone code, or with what Google or Apple told us and the phone still to confirm. */
function ProfileStep({ draft, via, phone, confirmEmail, form, errors, busy, alert, onPhone, onForm, onErrors, onBack, onSubmit }: {
  draft: OauthDraft | null; via: CodeChannel; phone: string; /** The address is required and gets a code next (signing up with the phone). */ confirmEmail: boolean; form: ProfileForm; errors: ProfileErrors; busy: boolean; alert: string | null;
  onPhone: (value: string) => void; onForm: (form: ProfileForm) => void; onErrors: (errors: ProfileErrors) => void; onBack: () => void; onSubmit: () => void;
}) {
  const id = useId();
  const element = useRef<HTMLFormElement>(null);
  const provider = draft && PROVIDER_NAME[draft.provider];
  const emailGiven = draft?.email ?? null;
  const hidden = emailGiven !== null && shownEmail(emailGiven) !== emailGiven;

  useEffect(() => {
    if (Object.values(errors).some(Boolean)) element.current?.querySelector<HTMLElement>('input[aria-invalid="true"]')?.focus();
  }, [errors]);
  function edit(field: ProfileField, change: Partial<ProfileForm>) {
    if (errors[field]) onErrors({ ...errors, [field]: undefined });
    onForm({ ...form, ...change });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const found: ProfileErrors = {
      firstName: form.firstName.trim() ? undefined : "Escribe tu nombre.",
      lastName: form.lastName.trim() ? undefined : "Escribe tu apellido.",
      email: emailGiven ? undefined : confirmEmail && !form.email.trim() ? "Escribe tu correo." : emailProblem(form.email.trim()),
      phone: draft && !isPhone(phone) ? "phone" : undefined,
      terms: form.acceptTerms ? undefined : "Acepta los términos para crear tu cuenta.",
    };
    onErrors(found);
    if (!Object.values(found).some(Boolean)) onSubmit();
  }

  const name = draft?.firstName && draft.lastName;
  const intro = !draft ? "Los pedimos una sola vez para tus pedidos en cualquier tienda."
    : !name ? `${provider} no nos dio tu nombre. Escríbelo junto con tu celular.`
    : hidden ? "Trajimos tu nombre de Apple y mantenemos tu correo oculto. Solo falta tu celular."
    : emailGiven ? `Trajimos tu nombre y tu correo de ${provider}. Solo falta tu celular.`
    : `Trajimos tu nombre de ${provider}. Solo falta tu celular.`;
  const email = confirmEmail
    ? <TextField label="Correo" value={form.email} onChange={(value) => edit("email", { email: value })} error={errors.email} disabled={busy} required
      type="email" autoComplete="email" maxLength={254} placeholder="nombre@correo.com" help="Te enviaremos un código para confirmarlo. Después, tus códigos de ingreso llegan aquí." />
    : emailGiven
    ? <TextField label="Correo" value={shownEmail(emailGiven) ?? ""} locked help={hidden ? "Apple nos reenvía los avisos a tu correo." : `Viene de tu cuenta de ${provider}.`} />
    : <TextField label={<>Correo <span>(opcional)</span></>} value={form.email} onChange={(value) => edit("email", { email: value })} error={errors.email} disabled={busy}
      type="email" autoComplete="email" maxLength={254} placeholder="nombre@correo.com" help="Te avisaremos por aquí si cambia algo en tu cuenta." />;

  return (
    <form ref={element} className={s.flow} noValidate onSubmit={submit}>
      <div className={s.content}>
        <button type="button" className={s.round} aria-label={draft ? "Volver a Ingresar" : "Volver al celular"} disabled={busy} onClick={onBack}><Icon name="back" /></button>
        <Head title="Completa tus datos">{intro}</Head>
        {alert && <Alert>{alert}</Alert>}
        <div className={s.form}>
          <TextField label="Nombre" value={form.firstName} onChange={(value) => edit("firstName", { firstName: value })} error={errors.firstName} disabled={busy} autoComplete="given-name" maxLength={60} required />
          <TextField label="Apellido" value={form.lastName} onChange={(value) => edit("lastName", { lastName: value })} error={errors.lastName} disabled={busy} autoComplete="family-name" maxLength={60} required />
          {draft ? <>
            {email}
            <PhoneField value={phone} invalid={Boolean(errors.phone)} disabled={busy}
              help="Confirmaremos que es tuyo con un código."
              onChange={(value) => { if (errors.phone) onErrors({ ...errors, phone: undefined }); onPhone(value); }} />
          </> : <>
            <div className={s.field}>
              <label htmlFor={`${id}-phone`}>Celular</label>
              <div className={`${s.input} ${s.locked}`}>
                <span className={s.prefix}>+591</span>
                <input id={`${id}-phone`} value={showPhone(phone)} readOnly aria-describedby={`${id}-phone-ok`} />
                <Icon name="lock" size={16} />
              </div>
              <p id={`${id}-phone-ok`} className={s.ok}><Icon name="check" size={16} />Verificado</p>
            </div>
            {email}
          </>}
        </div>
        <div className={s.consents}>
          <label className={s.check}>
            <input type="checkbox" checked={form.acceptTerms} disabled={busy} aria-invalid={Boolean(errors.terms)} aria-describedby={errors.terms ? `${id}-terms` : undefined}
              onChange={(event) => edit("terms", { acceptTerms: event.target.checked })} />
            <span>Acepto los Términos y la Política de privacidad.</span>
          </label>
          {errors.terms && <FieldError id={`${id}-terms`}>{errors.terms}</FieldError>}
          <LegalLinks />
          <label className={s.check}>
            <input type="checkbox" checked={form.marketing} disabled={busy} onChange={(event) => onForm({ ...form, marketing: event.target.checked })} />
            <span>Quiero recibir promociones de FastPay por WhatsApp.</span>
          </label>
        </div>
      </div>
      <div className={s.actions}>
        <button type="submit" className={s.primary} disabled={busy}>
          {busy ? <><span className={s.spinner} aria-hidden="true" />{draft || confirmEmail ? "Enviando código…" : "Creando tu cuenta…"}</> : draft ? `Enviar código por ${CHANNEL_NAME[via]}` : confirmEmail ? "Continuar" : "Crear mi cuenta"}
        </button>
      </div>
    </form>
  );
}
