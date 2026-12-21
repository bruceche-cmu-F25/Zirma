/** "08:20" today, "yesterday", or the date ("11月16日" / "Nov 16"). */
import { intlLocale, t } from "../i18n/index.ts";
import { localTime } from "../time.ts";

export function when(iso: string): string {
  const at = new Date(iso), now = new Date();
  const day = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  if (days === 0) return localTime(at);
  if (days === 1) return t("nav.yesterday");
  return at.toLocaleDateString(intlLocale(), { month: "short", day: "numeric" });
}
