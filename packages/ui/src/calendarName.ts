/** What a calendar is called on screen. Google names an account's main calendar by the account's address, which
 * reads as a person, not a calendar: that one is "Main calendar". Every other keeps its own name. */
import { t } from "./i18n/index.ts";

export function calendarName(name: string, account: string): string {
  return name.trim().toLowerCase() === account.trim().toLowerCase() ? t("cal.main") : name;
}

/** The account a calendar todo's source names: `calendar:<account>:<event id>` (todo types). */
export const calendarAccountOf = (ref: string) => ref.split(":")[1] ?? "";
