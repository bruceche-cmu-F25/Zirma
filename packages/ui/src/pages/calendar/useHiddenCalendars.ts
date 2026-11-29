/** The calendars this device has hidden: remembered, since the card that shows them is closed most of the time. */
import { useState } from "react";

const HIDDEN_KEY = "zirma.calendar.hidden";
function savedHidden(): ReadonlySet<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "[]");
    return new Set(Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
  } catch { return new Set(); }
}

export function useHiddenCalendars(): { hidden: ReadonlySet<string>; toggle(calendar: string): void } {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(savedHidden);
  const toggle = (calendar: string) => setHidden((current) => {
    const next = new Set(current);
    if (!next.delete(calendar)) next.add(calendar);
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next])); } catch { /* this view only */ }
    return next;
  });
  return { hidden, toggle };
}
