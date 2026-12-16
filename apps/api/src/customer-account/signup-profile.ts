import { HttpStatus } from '@nestjs/common';

import { accountError } from './phone-code.service';
import { TERMS_VERSION } from './terms';

export interface SignupInput {
  firstName?: unknown;
  lastName?: unknown;
  email?: unknown;
  marketing?: unknown;
  acceptTerms?: unknown;
  termsVersion?: unknown;
}

/** «Completa tus datos»: name and last name are required, the email is optional with a verified phone. */
export function signupProfile(input: SignupInput | undefined) {
  const text = (value: unknown) =>
    typeof value === 'string'
      ? value.normalize('NFC').trim().replace(/\s+/g, ' ')
      : '';
  const bad = (code: string, message: string) =>
    accountError(HttpStatus.BAD_REQUEST, code, message);
  const name = (value: unknown, code: string, message: string) => {
    const clean = text(value);
    if (
      !clean ||
      clean.length > 60 ||
      !/\p{L}/u.test(clean) ||
      /[\p{C}<>]/u.test(clean)
    )
      throw bad(code, message);
    return clean;
  };
  const firstName = name(input?.firstName, 'FIRST_NAME', 'Escribe tu nombre.');
  const lastName = name(input?.lastName, 'LAST_NAME', 'Escribe tu apellido.');
  const email = text(input?.email).toLowerCase() || null;
  if (
    email &&
    (email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(email))
  )
    throw bad('EMAIL', 'Revisa el correo: debe ser como nombre@correo.com.');
  if (input?.acceptTerms !== true)
    throw bad('TERMS', 'Acepta los términos para crear tu cuenta.');
  if (input.termsVersion !== TERMS_VERSION)
    throw accountError(
      HttpStatus.CONFLICT,
      'TERMS_CHANGED',
      'Los términos cambiaron. Recarga la página para leerlos y aceptarlos.',
    );
  return { firstName, lastName, email, marketing: input.marketing === true };
}
