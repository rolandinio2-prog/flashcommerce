/**
 * Version of the Terms and the Privacy policy. It is stored with each acceptance, so change it whenever
 * the text changes, also in apps/api/src/customer-account/terms.ts. While `draft` is true the pages say so,
 * search engines skip them and only the buyer sign-in links to them, which production cannot turn on yet.
 * Set it to false once the text, the company name and a contact for data requests are approved.
 */
export const LEGAL = {
  version: "2026-12-23",
  since: "23 de diciembre de 2026",
  draft: true,
} as const;

/** Who runs FastPay, as the Terms and the Privacy policy name it. */
export const COMPANY = {
  name: "CLEANCODE S.R.L.",
  taxId: "697173022",
  address: "calle Baudelaire 1330, Santa Cruz de la Sierra, Bolivia",
  phone: "+591 72111008",
  supportEmail: "soporte@fastpay.com.bo",
  privacyEmail: "privacidad@fastpay.com.bo",
} as const;
