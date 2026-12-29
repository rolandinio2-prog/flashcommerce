/** Cash received in Caja. The server decides again: this only guides the person who collects. */

const AMOUNT = /^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/;
const cents = (value: number) => Math.round(value * 100);

/** «200», «200,50» as the API expects it, or null when it is not an amount. */
export function normalizeAmount(text: string): string | null {
  const value = text.trim().replace(",", ".");
  return AMOUNT.test(value) ? value : null;
}

export type CashCheck =
  | { state: "EMPTY" } | { state: "INVALID" }
  | { state: "SHORT"; missing: number }
  | { state: "OK"; amount: string; change: number };

export function checkCash(text: string, total: number): CashCheck {
  if (!text.trim()) return { state: "EMPTY" };
  const amount = normalizeAmount(text);
  if (!amount) return { state: "INVALID" };
  const difference = cents(Number(amount)) - cents(total);
  return difference < 0 ? { state: "SHORT", missing: -difference / 100 } : { state: "OK", amount, change: difference / 100 };
}

/** The next amounts a customer usually pays with: for Bs 145, 150 and 200. */
export function quickAmounts(total: number): number[] {
  const next = [10, 20, 50, 100, 200].map((note) => Math.ceil(cents(total) / (note * 100)) * note).filter((value) => cents(value) > cents(total));
  const unique = [...new Set(next)].sort((a, b) => a - b);
  // Two are enough: the closest one and the next that saves looking for change.
  return unique.length <= 2 ? unique : [unique[0], unique.find((value) => value % 100 === 0 && value !== unique[0]) ?? unique[1]];
}
