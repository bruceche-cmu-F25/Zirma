/** The stretch of days on the page: today, a week or a month, and stepping through them. */
import { useMemo, useState } from "react";
import { PHONE } from "../../shell/layout.ts";
import { addDays, addMonths, dayDiff, firstOf, mondayOf } from "./model.ts";

export type View = "today" | "week" | "month";
const VIEW_KEY = "zirma.calendar.view";
function savedView(): View {
  try {
    const saved = localStorage.getItem(VIEW_KEY);
    if (saved === "today" || saved === "week" || saved === "month") return saved;
  } catch { /* use the device default */ }
  return window.matchMedia(PHONE).matches ? "today" : "week";
}

export interface Period {
  view: View;
  /** The week shown, as its Monday; the month shown, as its first day. */
  week: string;
  month: string;
  /** The week's seven days, and the month's weeks, whole: from the Monday on or before its first day. */
  days: string[];
  monthDays: string[];
  /** The days on the page, and the first and last of them. */
  visible: string[];
  first: string;
  last: string;
  /** Changes the view; with `day`, to the week or month that holds it. */
  show(view: View, day?: string): void;
  /** A week or a month back or forward. */
  step(n: number): void;
  /** Whether the page is on the week or month that holds today, and going back to it. */
  atNow: boolean;
  toNow(): void;
}

export function usePeriod(today: string): Period {
  const [view, setView] = useState<View>(savedView);
  const [week, setWeek] = useState(() => mondayOf(today));
  const [month, setMonth] = useState(() => firstOf(today));

  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(week, index)), [week]);
  const monthDays = useMemo(() => {
    const start = mondayOf(month);
    const weeks = Math.ceil((dayDiff(start, addDays(addMonths(month, 1), -1)) + 1) / 7);
    return Array.from({ length: weeks * 7 }, (_, index) => addDays(start, index));
  }, [month]);
  const visible = view === "today" ? [today] : view === "month" ? monthDays : days;
  const first = visible[0], last = visible[visible.length - 1];

  return {
    view, week, month, days, monthDays, visible, first, last,
    show(next, day) {
      // Today always opens on the snapshot's date. Week and month share the current browsing position.
      if (next === view && !day) return;
      const here = today >= first && today <= last;
      if (next === "month") setMonth(firstOf(day ?? (here ? today : addDays(week, 3))));
      if (next === "week") setWeek(mondayOf(day ?? (here ? today : month)));
      setView(next);
      try { localStorage.setItem(VIEW_KEY, next); } catch { /* this view only */ }
    },
    step: (n) => (view === "month" ? setMonth(addMonths(month, n)) : setWeek(addDays(week, 7 * n))),
    atNow: view === "month" ? month === firstOf(today) : week === mondayOf(today),
    toNow: () => (view === "month" ? setMonth(firstOf(today)) : setWeek(mondayOf(today))),
  };
}
