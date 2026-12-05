/**
 * Money as the FastPay apps show it (same format as the customer app, design v3): "Bs 43", "Bs 12.50", "Bs 1200".
 * Whole amounts without decimals, otherwise two decimals with a point; no thousands separator.
 */
export function formatMoney(value: number, currency = 'BOB'): string {
  const unit = currency === 'BOB' ? 'Bs' : currency;
  const amount = Number.isInteger(value) ? String(value) : value.toFixed(2);
  return `${unit} ${amount}`;
}
