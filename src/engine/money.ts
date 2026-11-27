/** All monetary values in the engine are integer US cents. */
export type Cents = number;

export const usd = (dollars: number): Cents => Math.round(dollars * 100);

export function assertCents(v: number, label = 'amount'): Cents {
  if (!Number.isInteger(v)) throw new Error(`${label} must be integer cents, got ${v}`);
  return v;
}

const fmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/** "$70,000" / "−$20,000" (true minus sign). */
export function fmtUSD(c: Cents, opts: { sign?: boolean } = {}): string {
  const dollars = Math.round(c / 100);
  const body = '$' + fmt.format(Math.abs(dollars));
  if (dollars < 0) return '−' + body;
  if (opts.sign && dollars > 0) return '+' + body;
  return body;
}

/** Axis notation: $0, $50k, $100k. */
export function fmtUSDk(c: Cents): string {
  const k = c / 100 / 1000;
  return (k < 0 ? '−' : '') + '$' + fmt.format(Math.abs(k)) + 'k';
}
