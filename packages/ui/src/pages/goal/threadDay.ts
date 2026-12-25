/** A day in words, the month and the day: when something was agreed in a main thread. */
import { intlLocale } from "../../i18n/index.ts";

export const dayOf = (at: string): string => new Date(at).toLocaleDateString(intlLocale(), { month: "long", day: "numeric" });
