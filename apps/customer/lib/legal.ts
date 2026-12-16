/**
 * Version of the Terms and the Privacy policy. It is stored with each acceptance, so change it whenever
 * the text changes, also in apps/api/src/customer-account/terms.ts. While `draft` is true the pages say so,
 * search engines skip them and only the buyer sign-in links to them, which production cannot turn on yet.
 * Set it to false once the text, the company name and a contact for data requests are approved.
 */
export const LEGAL = {
  version: "2026-12-15",
  since: "15 de diciembre de 2026",
  draft: true,
} as const;
