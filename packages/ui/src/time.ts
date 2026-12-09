/** Days and hours as this device writes them: a day is `YYYY-MM-DD` on the local calendar, an hour `HH:MM` on the local
 * clock. Never `toISOString()` for a day: that is the UTC date, a day off for part of every day outside UTC.
 * The home node has the same two in `@zirma/core` (time.ts). */

/** An instant as the home node sends it (ISO text), as a timestamp, or as a Date. */
export type Instant = Date | string | number;
const dateOf = (at: Instant) => (at instanceof Date ? at : new Date(at));

/** Two digits: 7 → "07". */
export const pad2 = (n: number) => String(n).padStart(2, "0");

/** The local day of an instant: "2026-12-07". */
export const localDate = (at: Instant = new Date()) => {
  const date = dateOf(at);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
};

/** The local hour of an instant: "09:05". */
export const localTime = (at: Instant = new Date()) => {
  const date = dateOf(at);
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
};

/** A local day's midnight, on this device. */
export const parseDay = (day: string) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d); };

/** The day `n` days after `day` (before, when negative). */
export const addDays = (day: string, n: number) => { const date = parseDay(day); date.setDate(date.getDate() + n); return localDate(date); };

/** Whole days from one local day to another (negative when `to` is earlier). */
export const daysBetween = (from: string, to: string) => Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / 86_400_000);
