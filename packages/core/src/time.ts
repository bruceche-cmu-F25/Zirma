/** Days and hours on the home node's clock: a day is `YYYY-MM-DD` on the local calendar, an hour `HH:MM`. Never
 * `toISOString()` for a day: that is the UTC date, a day off for part of every day outside UTC. Devices have the same
 * in packages/ui/src/time.ts. */

/** An instant as stored (ISO text), as a timestamp, or as a Date. */
export type Instant = Date | string | number;
const dateOf = (at: Instant) => (at instanceof Date ? at : new Date(at));

/** Two digits: 7 → "07". */
export const pad2 = (n: number) => String(n).padStart(2, "0");

/** The local day of an instant: "2026-12-07". */
export function localDate(at: Instant = new Date()): string {
  const date = dateOf(at);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** The local hour of an instant: "09:05". */
export function localTime(at: Instant = new Date()): string {
  const date = dateOf(at);
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** The local day and hour of an instant: "2026-12-07 09:05". */
export const localStamp = (at: Instant = new Date()) => `${localDate(at)} ${localTime(at)}`;
