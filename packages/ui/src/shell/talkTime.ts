/** When a conversation happened, said quietly (docs/design/notes-agent.md §3.1b): a relative time beside it in a
 * list, and inside it, a time between two turns only where the talk paused. */
import { intlLocale, t } from "../i18n/index.ts";

const MINUTE = 60_000, HOUR = 60 * MINUTE;
/** Two turns this far apart, or on different days, have the time between them. */
export const PAUSE_MS = HOUR;

const dayOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
/** Whole calendar days from that day to today, in local time. */
const daysBefore = (at: Date, now: Date) => Math.round((dayOf(now) - dayOf(at)) / 86_400_000);
const clock = (at: Date) => `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
const date = (at: Date, now: Date) => at.toLocaleDateString(intlLocale(), {
  month: "short", day: "numeric", ...(at.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
});

/** In a list: "just now", "5 min ago", "2 h ago" (today), "yesterday", then the date ("Dec 1"; the year when not this
 * one). */
export function ago(iso: string, now: number = Date.now()): string {
  const at = new Date(iso), today = new Date(now);
  const since = now - at.getTime();
  if (since < MINUTE) return t("time.justNow");
  const days = daysBefore(at, today);
  if (days <= 0) return since < HOUR ? t("time.minutesAgo", { n: Math.floor(since / MINUTE) }) : t("time.hoursAgo", { n: Math.floor(since / HOUR) });
  if (days === 1) return t("nav.yesterday");
  return date(at, today);
}

/** Between turns: "21:40" today, "Yesterday 21:40", "Dec 1 21:40", with the year when not this one. */
export function turnTime(iso: string, now: number = Date.now()): string {
  const at = new Date(iso), today = new Date(now);
  const days = daysBefore(at, today);
  if (days <= 0) return clock(at);
  if (days === 1) return t("time.yesterdayAt", { time: clock(at) });
  return t("time.dateAt", { date: date(at, today), time: clock(at) });
}

/** The exact time of one turn, shown when it is pointed at: "21:43". */
export const exactTime = (iso: string): string => clock(new Date(iso));

/** A turn after `before` gets the time over it: the first turn always, a later one after a pause or on another day. */
export function pausedBefore(before: string | undefined, at: string): boolean {
  if (!before) return true;
  const a = new Date(before), b = new Date(at);
  return b.getTime() - a.getTime() >= PAUSE_MS || dayOf(a) !== dayOf(b);
}
