/** The calendars this device has hidden: remembered, since the card that shows them is closed most of the time. */
import { useState } from "react";
import { storedNames, storeJson } from "../../stored.ts";

const HIDDEN_KEY = "zirma.calendar.hidden";

export function useHiddenCalendars(): { hidden: ReadonlySet<string>; toggle(calendar: string): void } {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set(storedNames(HIDDEN_KEY)));
  const toggle = (calendar: string) => setHidden((current) => {
    const next = new Set(current);
    if (!next.delete(calendar)) next.add(calendar);
    storeJson(HIDDEN_KEY, [...next]);
    return next;
  });
  return { hidden, toggle };
}
