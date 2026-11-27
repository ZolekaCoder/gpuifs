/**
 * Simulation calendar. Day 0 is Monday 04 Jan 2027, the original Site A
 * energisation date. The comparison window is the four-week delay:
 * days 0..27 (04 Jan – 31 Jan 2027). Site A power arrives on day 28.
 */
export const DAY0_UTC = Date.UTC(2027, 0, 4);
export const WINDOW_DAYS = 28;
export const LAST_DAY = WINDOW_DAYS - 1;
export const SITE_A_POWER_DAY = 28;

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function dayToDate(day: number): Date {
  return new Date(DAY0_UTC + day * 86_400_000);
}

export function isoDay(day: number): string {
  return dayToDate(day).toISOString().slice(0, 10);
}

/** "Mon 04 Jan 2027" */
export function fmtDay(day: number): string {
  const d = dayToDate(day);
  return `${DOW[d.getUTCDay()]} ${String(d.getUTCDate()).padStart(2, '0')} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "04 Jan" */
export function fmtDayShort(day: number): string {
  const d = dayToDate(day);
  return `${String(d.getUTCDate()).padStart(2, '0')} ${MON[d.getUTCMonth()]}`;
}

export const clampDay = (d: number, lo = 0, hi = LAST_DAY) => Math.max(lo, Math.min(hi, Math.round(d)));
