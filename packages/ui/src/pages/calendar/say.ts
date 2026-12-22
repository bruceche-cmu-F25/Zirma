/** Puts an event in the line under the page: a day, an hour or "an hour later" moves it at once (shell/say.ts), as
 * saving it in the editor would; words that say more go to Zirma with the event. */
import type { CalendarPending } from "@zirma/module-calendar/types";
import type { Client } from "../../api.ts";
import { t } from "../../i18n/index.ts";
import type { PageLine } from "../../shell/about.ts";
import { eventChange } from "../../shell/say.ts";
import { addDays, mondayOf, parse, whenText, type Shown } from "./model.ts";
import { calendarRefusal } from "../../shell/calendarRefusal.ts";

export function sayAbout(api: Pick<Client, "op">, line: PageLine, event: Shown, today: string, sent: (change: CalendarPending) => void): void {
  const nextMonday = addDays(mondayOf(today), 7);
  line.attach({
    key: `cal:say:${event.account}|${event.id}`, label: event.title.length > 24 ? `${event.title.slice(0, 23)}…` : event.title, placeholder: t("say.placeholder"),
    chips: [...(event.allDay ? [] : [t("say.later")]), t("todo.tomorrow"), t("todo.nextWeekday", { day: t("todo.weekdays").split(",")[parse(nextMonday).getDay()] })],
    send: async (words) => {
      const when = eventChange(words, today, event);
      if (!when) { await line.ask(t("say.goal.event", { title: event.title, when: whenText(event), text: words }), { id: `calendar:${event.id}`, title: event.title.slice(0, 200) }); return; }
      const { result } = await api.op("calendar.edit", { account: event.account, id: event.id, when }).catch((error: unknown) => { throw calendarRefusal(error); });
      // Nothing to change: nothing was sent.
      if ((result as { queued: string | null }).queued) sent({ id: event.id, account: event.account, calendarId: event.calendarId, added: false, when });
    },
  });
}
