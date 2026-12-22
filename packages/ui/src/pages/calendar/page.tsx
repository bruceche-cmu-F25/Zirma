/** The calendar in the workspace: how its view is named, summed up in a line, and drawn. */
import type { CalendarSnapshot } from "@zirma/module-calendar/types";
import { t } from "../../i18n/index.ts";
import { snapshotOf } from "../../modules.ts";
import { modulePage } from "../../shell/page.ts";
import { Calendar } from "./Calendar.tsx";

/** Today's calendar as the page's lines need it: what is left today, tomorrow's count, and this week's. */
function calendarCounts(snapshot: CalendarSnapshot | undefined, now: number = Date.now()) {
  const { today = "", events = [], sources = [] } = snapshot ?? {};
  const [y, m, d] = (today || "1970-01-01").split("-").map(Number);
  const day = (offset: number) => { const date = new Date(y, m - 1, d + offset); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; };
  const sinceMonday = (new Date(y, m - 1, d).getDay() + 6) % 7;
  const monday = day(-sinceMonday), sunday = day(6 - sinceMonday);
  const mine = events.filter((event) => event.response !== "declined");
  const todays = mine.filter((event) => event.startDate <= today && event.endDate >= today);
  const left = todays.filter((event) => event.start && event.startDate === today && Date.parse(event.end ?? event.start) > now).sort((a, b) => a.start!.localeCompare(b.start!));
  return {
    sources, today: todays.length, left, broken: sources.some((source) => source.error),
    tomorrow: mine.filter((event) => event.startDate <= day(1) && event.endDate >= day(1)).length,
    week: mine.filter((event) => event.endDate >= monday && event.startDate <= sunday).length,
  };
}

export const calendarPages = [
  modulePage("calendar", {
    key: "calendar.week", get title() { return t("page.calendar"); }, icon: "cal", k: "now", group: "work",
    summary: (snapshot) => {
      const counts = calendarCounts(snapshot);
      return counts.sources.length ? t("cal.sum", { today: counts.today, week: counts.week }) : t("src.notConnected.cal");
    },
    headline: (snapshot) => {
      const counts = calendarCounts(snapshot);
      if (!counts.sources.length) return t("head.cal.connect");
      if (counts.broken) return t("head.cal.error");
      const next = counts.left[0];
      if (next) return t("head.cal.next", { at: new Date(next.start!).toTimeString().slice(0, 5), title: next.title, n: counts.left.length - 1 });
      return t(counts.today ? "head.cal.doneToday" : "head.cal.free", { n: counts.tomorrow });
    },
    // Only with a calendar to write in: before one is connected, the page's own words say to connect one.
    hint: (snapshot) => calendarCounts(snapshot).sources.length ? ["line.cal.job", "line.cal.rest"] : undefined,
    suggestions: (snapshot) => calendarCounts(snapshot).sources.length ? ["sug.cal.dinner", "sug.cal.coffee", "sug.cal.freeDay"] : [],
    render: ({ snapshot, line, state }) => <Calendar snapshot={snapshot} line={line} proposals={state.proposals} runs={state.runs} receipts={state.receipts} todos={snapshotOf(state, "todo")} />,
  }),
];
