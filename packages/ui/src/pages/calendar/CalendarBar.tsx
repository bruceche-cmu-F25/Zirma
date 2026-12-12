/** The row above the calendar: back and forward, what stretch of days is shown, the three views, and a new event. */
import { t } from "../../i18n/index.ts";
import { Icon } from "../../shell/icons.tsx";
import { dayLabel } from "./model.ts";
import type { Period } from "./usePeriod.ts";

const VIEWS = ["today", "week", "month"] as const;

export function CalendarBar({ period, today, add }: {
  period: Period; today: string;
  /** The button for a new event: absent while no calendar is connected. */
  add?: { disabled: boolean; onAdd(): void };
}) {
  const { view, week, month, days } = period;
  const monthly = view === "month";
  return (
    <div className="cal-bar">
      {view !== "today" && <div className="cal-nav">
        <button type="button" className="icon-btn" onClick={() => period.step(-1)} aria-label={t(monthly ? "cal.prevMonth" : "cal.prev")}>‹</button>
        <button type="button" className="ghost small" disabled={period.atNow} onClick={period.toNow}>{t(monthly ? "cal.thisMonth" : "cal.thisWeek")}</button>
        <button type="button" className="icon-btn" onClick={() => period.step(1)} aria-label={t(monthly ? "cal.nextMonth" : "cal.next")}>›</button>
      </div>}
      <b className="cal-period">{view === "today" ? dayLabel(today, { weekday: "short", month: "short", day: "numeric" })
        : monthly ? dayLabel(month, { year: "numeric", month: "long" })
        : t("cal.week", { from: dayLabel(week, { month: "short", day: "numeric" }), to: dayLabel(days[6], { month: "short", day: "numeric" }) })}</b>
      <div className="cal-tools">
        <div className="mode-switch cal-view" role="group" aria-label={t("cal.view")}>
          {VIEWS.map((each) => <button type="button" key={each} aria-pressed={view === each} onClick={() => period.show(each)}>{t(`cal.view.${each}`)}</button>)}
        </div>
        {add && <button type="button" className="new-pill cal-add" disabled={add.disabled} onClick={add.onAdd} aria-label={t("cal.newEvent")}><Icon name="plus" /><span>{t("cal.new")}</span></button>}
      </div>
    </div>
  );
}
