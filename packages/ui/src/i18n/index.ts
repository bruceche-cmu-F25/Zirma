/** The UI's side of the dictionary: everything in dict.ts, plus a hook that re-renders when the language changes. */
import { useSyncExternalStore } from "react";
import { getLocale, onLocale, type Locale } from "@zirma/words/dict";

export * from "@zirma/words/dict";

export function useLocale(): Locale {
  return useSyncExternalStore(onLocale, getLocale);
}
