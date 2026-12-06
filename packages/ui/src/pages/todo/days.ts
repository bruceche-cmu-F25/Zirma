/** Days on the todo page: dates as the home node writes them (`YYYY-MM-DD`, on its own calendar), and how they are
 * said. Weeks start on Monday. */
import { t } from "../../i18n/index.ts";

export const parse = (date: string) => { const [y, m, d] = date.split("-").map(Number); return new Date(y, m - 1, d); };
export const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
export function addDays(date: string, days: number): string { const next = parse(date); next.setDate(next.getDate() + days); return iso(next); }
export const between = (from: string, to: string) => Math.round((parse(to).getTime() - parse(from).getTime()) / 864e5);
export const weekdayOf = (date: string) => parse(date).getDay();
export const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;
export const weekdayName = (date: string) => t("todo.weekdays").split(",")[weekdayOf(date)];
/** Days from `today` to the Sunday that ends its week. */
export const toSunday = (today: string) => (7 - weekdayOf(today)) % 7;
/** An instant's hour on this device: "09:05". */
export const hhmm = (instant: string) => { const at = new Date(instant); return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`; };
/** An instant's minute of its day on this device. */
export const minuteOf = (instant: string) => { const at = new Date(instant); return at.getHours() * 60 + at.getMinutes(); };

/** "Today", "Tomorrow", "Sat", "Next Tue", "12/3". */
export function dayWord(date: string, today: string): string {
  const days = between(today, date);
  if (days === 0) return t("todo.today");
  if (days === 1) return t("todo.tomorrow");
  if (days < 0) return t("todo.overdue", { date: md(date) });
  const end = toSunday(today);
  if (days <= end || days < 7) return weekdayName(date);
  if (days <= end + 7) return t("todo.nextWeekday", { day: weekdayName(date) });
  return md(date);
}

/** A stretch of time in words, to the minute: "2 d 3 h", "45 min". */
export function span(minutes: number): string {
  const abs = Math.abs(Math.round(minutes)), d = Math.floor(abs / 1440), h = Math.floor((abs % 1440) / 60), m = abs % 60;
  if (d >= 1) return h ? t("todo.span.dh", { d, h }) : t("todo.span.d", { d });
  if (h >= 1) return m ? t("todo.span.hm", { h, m }) : t("todo.span.h", { h });
  return t("todo.span.m", { m });
}
