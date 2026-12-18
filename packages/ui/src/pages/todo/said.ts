/** What the todo page shows of the lines typed under it (useSaid.ts, docs/design/one-line.md 2.2): which todos Zirma
 * is reading, the event that waits for a tap on a todo's row, and what the line at the window's foot says once a line
 * has been read. Nothing drawn and nothing asked of the home node here. */
import type { Proposal, Run } from "@zirma/protocol";
import type { CalendarEvent } from "@zirma/module-calendar/types";
import { t } from "../../i18n/index.ts";
import { standing } from "../../shell/ask.ts";
import { localDate, localTime } from "../../time.ts";
import { dayWord, md, weekdayName } from "./days.ts";
import type { Item } from "./model.ts";

/** An event Zirma proposes for a line typed here, waiting for one tap on the row of the todo it belongs to
 * (one-line.md 2.4): when it is, and what already in the calendar it runs into. */
export interface Slip { proposal: Proposal; when: EventWhen; clash: string[] }
type EventWhen = { start: string; end: string } | { date: string; endDate?: string };
/** What the rows show of the lines being read: the todos Zirma is reading now, and the slips by todo. */
export interface Said { reading: ReadonlySet<string>; slips: ReadonlyMap<string, Slip> }
export const NOTHING_SAID: Said = { reading: new Set(), slips: new Map() };

/** The todo a run's message was put down as, when it was. */
export function landedTodo(run: Pick<Run, "context">): string | null {
  const picked = run.context?.selection;
  return picked?.action === "landed" && picked.id.startsWith("todo:") ? picked.id.slice("todo:".length) : null;
}

/** The todo a proposed event belongs to: the one on its day at its hour (the todo list makes or moves one as the
 * event is proposed), told from another at the same time by its name. */
function eventTodo(event: { title?: string; when: EventWhen }, todos: readonly Item[]): string | undefined {
  const day = "start" in event.when ? localDate(event.when.start) : event.when.endDate ?? event.when.date;
  const at = "start" in event.when ? localTime(event.when.start) : undefined;
  const there = todos.filter((todo) => !todo.done && todo.due === day && (todo.at ?? undefined) === at);
  return (there.find((todo) => todo.title === event.title) ?? there[0])?.id;
}

/** The names of what is already in the calendar during an event with hours. */
function clashing(when: EventWhen, events: readonly CalendarEvent[]): string[] {
  if (!("start" in when)) return [];
  const from = Date.parse(when.start), to = Date.parse(when.end);
  return [...new Set(events.filter((event) => !event.allDay && event.start && event.end && Date.parse(event.start) < to && Date.parse(event.end) > from).map((event) => event.title))];
}

/** When a slip's event is, as the row says it: "Sat 9:00–13:00". */
export function slipWhen(when: EventWhen, today: string): string {
  if (!("start" in when)) return `${dayWord(when.date, today)} · ${t("todo.allDay")}`;
  return `${dayWord(localDate(when.start), today)} ${localTime(when.start)}–${localTime(when.end)}`;
}

/** What the rows show, from the runs and proposals the home node lists. */
export function saidOf(runs: readonly Run[], proposals: readonly Proposal[], todos: readonly Item[], events: readonly CalendarEvent[] = []): Said {
  const reading = new Set<string>(), slips = new Map<string, Slip>(), landed = new Map<string, string>();
  for (const run of runs) {
    const todo = landedTodo(run);
    if (!todo) continue;
    landed.set(run.id, todo);
    if (standing(run) === "busy") reading.add(todo);
  }
  for (const proposal of proposals) {
    const from = proposal.runId ? landed.get(proposal.runId) : undefined;
    if (!from || proposal.state !== "open" || proposal.quiet) continue;
    const event = proposal.steps.find((step) => step.op === "calendar.add")?.input as { title?: string; when?: EventWhen } | undefined;
    if (event?.when) slips.set(eventTodo({ ...event, when: event.when }, todos) ?? from, { proposal, when: event.when, clash: clashing(event.when, events) });
  }
  return reading.size || slips.size ? { reading, slips } : NOTHING_SAID;
}

/** Where a todo is now, in a few words: "today", "Sat 9:00", "later". */
function whereWord(todo: Item, today: string): string {
  if (!todo.due) return t("todo.g.someday");
  const day = dayWord(todo.due, today);
  // A bare date says its weekday too: "12/27 Sun".
  const said = day === md(todo.due) ? `${day} ${weekdayName(todo.due)}` : day;
  return todo.at ? `${said} ${todo.at}` : said;
}
const short = (title: string) => ([...title].length > 24 ? `${[...title].slice(0, 23).join("")}…` : title);
/** What the line at the foot says once Zirma has read: where the one todo went, or how many were put down. */
export function toldText(added: readonly Item[], today: string): string {
  return added.length === 1 ? t("said.put", { title: short(added[0].title), where: whereWord(added[0], today) }) : t("take.did.n", { n: added.length });
}
