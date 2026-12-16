"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

import { accountApi, showPhone, type OauthProvider } from "../../../lib/account-api";
import { Icon } from "./fp-icons";
import s from "./account.module.css";

/* Pieces shared by the steps of «Ingresar» (sign-in.tsx). */

export const PROVIDER_NAME: Record<OauthProvider, string> = { GOOGLE: "Google", APPLE: "Apple" };

export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return <p id={id} role="alert" className={s.error}><Icon name="alert" size={16} /><span>{children}</span></p>;
}

/** It can be far above the button that was just pressed: it takes the focus, which also brings it into view. */
export function Alert({ children }: { children: string }) {
  const element = useRef<HTMLParagraphElement>(null);
  useEffect(() => { element.current?.focus(); }, [children]);
  return <p ref={element} tabIndex={-1} role="alert" className={s.alert}><Icon name="alert" size={18} /><span>{children}</span></p>;
}

export function Head({ title, textId, children }: { title: string; textId?: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Each step replaces the last one: a screen reader starts at its title.
  useEffect(() => { heading.current?.focus(); }, []);
  return <div className={s.head}><h1 ref={heading} tabIndex={-1}>{title}</h1><p id={textId}>{children}</p></div>;
}

export function LegalLinks() {
  return (
    <div className={s.legal}>
      <a href="/terminos" target="_blank" rel="noreferrer">Términos</a>
      <a href="/privacidad" target="_blank" rel="noreferrer">Política de privacidad</a>
    </div>
  );
}

export function TextField({ label, value, onChange, error, help, disabled, locked, ...input }: {
  label: ReactNode; value: string; onChange?: (value: string) => void; error?: string; help?: string; disabled?: boolean; locked?: boolean;
  type?: string; autoComplete?: string; maxLength?: number; placeholder?: string; required?: boolean;
}) {
  const id = useId();
  return (
    <div className={s.field}>
      <label htmlFor={id}>{label}</label>
      <div className={`${s.input} ${locked ? s.locked : ""}`} data-invalid={Boolean(error)}>
        <input {...input} id={id} value={value} disabled={disabled} readOnly={locked} aria-invalid={Boolean(error)} aria-describedby={error || help ? `${id}-help` : undefined}
          onChange={(event) => onChange?.(event.target.value)} />
        {locked && <Icon name="lock" size={16} />}
      </div>
      {error ? <FieldError id={`${id}-help`}>{error}</FieldError> : help && <p id={`${id}-help`} className={s.help}>{help}</p>}
    </div>
  );
}

export const PHONE_ERROR = "Escribe un celular de Bolivia: 8 dígitos que empiezan en 6 o 7.";
export const isPhone = (digits: string) => /^[67]\d{7}$/.test(digits);

/** The eight digits of a Bolivian mobile, with +591 already written. */
export function PhoneField({ value, onChange, onBlur, invalid, disabled, help }: {
  value: string; onChange: (digits: string) => void; onBlur?: () => void; invalid: boolean; disabled: boolean; help: string;
}) {
  const id = useId();
  return (
    <div className={s.field}>
      <label htmlFor={id}>Celular</label>
      <div className={s.input} data-invalid={invalid}>
        <span className={s.prefix}>+591</span>
        <input id={id} type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="7 000 0000" value={showPhone(value)} disabled={disabled}
          aria-invalid={invalid} aria-describedby={`${id}-help`} onBlur={onBlur}
          onChange={(event) => onChange(event.target.value.replace(/\D/g, "").replace(/^(?:00591|591)(?=[67])/, "").slice(0, 8))} />
      </div>
      {invalid ? <FieldError id={`${id}-help`}>{PHONE_ERROR}</FieldError> : <p id={`${id}-help`} className={s.help}>{help}</p>}
    </div>
  );
}

/** Official marks, with their own colors (Pencil tA1m7 and BxxmG). */
export function ProviderLogo({ provider }: { provider: OauthProvider }) {
  return provider === "APPLE" ? (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="#000"><path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" /></svg>
  ) : (
    <svg aria-hidden="true" viewBox="0 0 48 48" width="20" height="20">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/** «Continuar con Apple» and «Continuar con Google», the same size: they leave for the provider's page. */
export function ProviderButtons({ providers, next, disabled, onLeave }: { providers: OauthProvider[]; next?: string; disabled?: boolean; onLeave?: () => void }) {
  return (
    <div className={s.providers}>
      {providers.map((provider) => (
        <a key={provider} className={s.provider} href={disabled ? undefined : accountApi.oauthStart(provider, next)} aria-disabled={disabled || undefined} onClick={onLeave}>
          <ProviderLogo provider={provider} />Continuar con {PROVIDER_NAME[provider]}
        </a>
      ))}
    </div>
  );
}
