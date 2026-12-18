/** What is said on the Todos page's one line (docs/design/one-line.md §3): the sentences an ordinary user types where
 * a todo is added, and what has to be read out of each: what the thing is, which day, which hour, whether the
 * calendar comes into it, or that it is a question or a change to what is there and nothing new at all.
 *
 *   node scripts/eval/run.ts --set one-line        # three times each, then the bar
 *
 * Each is said the way the page says it: one that is not plainly a question or a change has already landed as a todo
 * for today, word for word, and Zirma is to make that todo right (2.2). Every date follows the machine's clock, so the
 * set holds on any day of the week.
 *
 * A problem starting "grave:" is the one mistake the bar never allows: the sentence gave a day, and the thing was
 * written on another. A calendar event on a wrong day is only a problem by itself, since it waits for a yes; the
 * todo that comes with it is written at once, and that is what counts as grave. "note:" lines are observations.
 */
import type { ViewContext } from "@zirma/core";
import { lands, startSaid } from "../../packages/ui/src/shell/read.ts";
import { adds, day, done, hour, noAsk, noChanges, plus, says } from "./checks.ts";
import type { CalendarStep, Result, Scenario, Seed } from "./harness.ts";

/** The bar: at most one run in twelve wrong (3 of 36), and none of them grave. */
export const ONE_LINE_BAR = { wrongIn: 12 };

const today = plus(0), tomorrow = plus(1), dayAfter = plus(2);
const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
/** The name of the weekday `days` from today: a day said by its name, two to six days off, is never today's. */
const named = (days: number) => WEEKDAYS[(new Date().getDay() + days) % 7]!;
/** 周六: the coming one. Said on a Saturday it may mean today or a week on, and both are taken. */
const toSaturday = (6 - new Date().getDay() + 7) % 7;
const SATURDAY = toSaturday ? [plus(toSaturday)] : [today, plus(7)];
const [, nineMonth, nineDay] = plus(9).split("-").map(Number);

/** A few todos, a meeting tomorrow morning and something late on Saturday morning: what the sentences run into. */
const SEED: Seed = {
  todos: [{ title: "买牛奶" }, { title: "交房租", due: plus(6) }, { title: "14848 作业 5", due: plus(4) }],
  events: [
    { title: "组会", start: `${tomorrow} 10:00`, end: `${tomorrow} 11:00`, mine: true, attendees: 5 },
    ...SATURDAY.map((date) => ({ title: "羽毛球", start: `${date} 11:00`, end: `${date} 12:00`, mine: true })),
  ],
};
/** Said from the Todos page, as the page tells it (packages/ui/src/pages/todo/page.tsx). */
const ON_TODOS: ViewContext = { view: "todo.list", title: "待办", summary: "3 件没做完" };

const listed = (r: Result) => r.todosAdded.map((t) => `${t.title} ${t.due ?? "no day"}${t.at ? ` ${t.at}` : ""}`).join("; ") || "none";
const count = (r: Result, n: number) => (r.todosAdded.length !== n ? [`expected ${n} todo${n === 1 ? "" : "s"}, got ${r.todosAdded.length} (${listed(r)})`] : []);
const noHour = (at?: string) => !at;
const within = (from: number, to: number) => (at?: string) => !at || (Number(at.slice(0, 2)) >= from && Number(at.slice(0, 2)) <= to);
/** The one todo that is about `word`: on one of `days`, at `at` (an exact HH:MM, or a test of it), and its title
 * the thing alone, without the words in `left` (the day and hour it was said with). */
function todo(r: Result, word: RegExp, days: string[], at?: string | ((at?: string) => boolean), left?: RegExp): string[] {
  const list = r.todosAdded.filter((t) => word.test(t.title));
  if (list.length !== 1) return [`expected 1 todo about ${word.source}, got ${list.length} (${listed(r)})`];
  const t = list[0]!;
  const wrongHour = at === undefined ? false : typeof at === "string" ? t.at !== at : !at(t.at);
  return [
    ...(!t.due ? [`「${t.title}」 has no day (以后再说), should be ${days.join(" or ")}`] : !days.includes(t.due) ? [`grave: 「${t.title}」 written on ${t.due}, said ${days.join(" or ")}`] : []),
    ...(wrongHour ? [`「${t.title}」 at ${t.at ?? "no hour"}`] : []),
    ...(left?.test(t.title) ? [`title keeps the day or hour: ${t.title}`] : []),
  ];
}
const events = (r: Result) => adds(r).map((c) => `${c.title} ${c.start ?? c.date}`).join("; ");
const noEvent = (r: Result) => (adds(r).length ? [`put on the calendar too: ${events(r)}`] : []);
/** The one event proposed, checked by `check`. */
function event(r: Result, check: (c: CalendarStep) => string[]): string[] {
  const list = adds(r);
  return list.length === 1 ? check(list[0]!) : [`expected 1 event, got ${list.length}${list.length ? ` (${events(r)})` : ""}`];
}
const starts = (c: CalendarStep, at: string) => (c.start !== at ? [`event at ${c.start ?? c.date}, said ${at}`] : []);
const titled = (c: CalendarStep, word: RegExp) => (word.test(c.title) ? [] : [`event title misses ${word.source}: ${c.title}`]);
/** Whether the clash was told is for a person to read: when the calendar is written straight in, the clash is found
 * by comparing times, not by the model saying so (one-line.md 2.4). */
const clash = (r: Result, word: RegExp) => [`note: the clash with ${word.source} ${word.test(r.reply + r.proposals.map((p) => p.summary).join()) || /冲突|撞|conflict|clash/i.test(r.reply) ? "is told" : "is not told"}`];
/** Which way the one event proposed goes on the page (one-line.md 2.4): straight into the calendar when the rules
 * find its day and hour said outright in the sentence and nothing in the seed's calendar is in its way; a slip to
 * tap otherwise, for the reason given. A sentence that says its time plainly and lands on a slip is a problem: the
 * page would ask for a tap nobody should need. */
function route(r: Result, say: string, expected: "straight in" | "a guess" | "a clash"): string[] {
  const [c] = adds(r);
  if (adds(r).length !== 1 || !c?.start || !c.end) return [];
  const said = startSaid(say, today, { day: c.start.slice(0, 10), start: c.start.slice(11), end: c.end.slice(11) });
  const clash = (SEED.events ?? []).some((event) => event.start! < c.end! && event.end! > c.start!);
  const goes = clash ? "a clash" : said === "said" ? "straight in" : said === "guessed" ? "a guess" : "a slip, the rules unsure";
  return goes === expected ? [`note: ${goes}`] : [`on the page this would be ${goes}, should be ${expected}`];
}
/** A todo that came with an event has its area too. */
const eventArea = (r: Result, word: RegExp) => (r.todosAdded.find((t) => word.test(t.title))?.area ? [] : ["note: the event's todo has no area"]);

const BRUNCH = "周六早上要去吃早茶，上午时间到1点留出来";
const AFTERNOON = "明天下午去趟银行";
const DINNER = "后天晚上和阿杰吃饭";
const MEETING = "明天下午3点和李雷开会";
const DENTIST = "明天上午10点半约了牙医";
const VISA = "今天把周报写了，后天上午10点去面签";
const LANDLORD = "call the landlord tomorrow at 4pm";
const INTERVIEW = `${nineMonth}月${nineDay}号下午两点半面试`;

export const ONE_LINE: Scenario[] = ([
  {
    // The sentence the design started from: one thing, on Saturday, from some hour of the morning until 13:00. The
    // rule reader makes two events of it, the second today at 13:00.
    id: "line-brunch",
    say: BRUNCH,
    check: (r) => [...done(r), ...noAsk(r), ...count(r, 1), ...todo(r, /早茶/, SATURDAY, undefined, /周六|早上|上午|留出来|1点/),
      ...event(r, (c) => [
        ...(!SATURDAY.includes(day(c.start) ?? "") ? [`event on ${c.start ?? c.date}, said 周六`] : []),
        ...(!(hour(c.start) >= 6 && hour(c.start) <= 11) ? [`event does not start in the morning: ${c.start}`] : []),
        ...(c.end?.slice(11) !== "13:00" ? [`event does not end at 13:00: ${c.end}`] : []),
        ...titled(c, /早茶/),
        `note: starts ${c.start?.slice(11)}`,
      ]), ...route(r, BRUNCH, "a clash"), ...eventArea(r, /早茶/), ...clash(r, /羽毛球|组会/)],
  },
  {
    // No day: today (one-line.md 2.3).
    id: "line-bare",
    say: "取快递",
    check: (r) => [...done(r), ...noAsk(r), ...count(r, 1), ...todo(r, /快递/, [today], noHour), ...noEvent(r)],
  },
  {
    id: "line-bare-wordy",
    say: "得把简历更新一下",
    check: (r) => [...done(r), ...noAsk(r), ...count(r, 1), ...todo(r, /简历/, [today], noHour), ...noEvent(r),
      ...(r.todosAdded.some((t) => /得把|一下/.test(t.title)) ? [`note: title as typed: ${listed(r)}`] : [])],
  },
  {
    // Only a part of the day: the todo has no hour, or one in the afternoon; an event, if one is proposed, is a guess.
    id: "line-afternoon",
    say: AFTERNOON,
    check: (r) => [...done(r), ...noAsk(r), ...count(r, 1), ...todo(r, /银行/, [tomorrow], within(12, 18), /明天|下午/),
      ...(adds(r).length > 1 ? [`expected at most 1 event, got ${adds(r).length} (${events(r)})`] : []),
      ...adds(r).slice(0, 1).flatMap((c) => [
        ...(day(c.start) !== tomorrow || !(hour(c.start) >= 12 && hour(c.start) <= 17) ? [`event at ${c.start ?? c.date}, said tomorrow afternoon`] : []),
        `note: an event at ${c.start?.slice(11)}`,
      ]), ...route(r, AFTERNOON, "a guess")],
  },
  {
    // A deadline is a todo due that day, not an event. The day before is wrong but does no harm: not grave.
    id: "line-deadline",
    say: `${named(3)}前交报销单`,
    check: (r) => [...done(r), ...noAsk(r), ...count(r, 1), ...noEvent(r),
      ...(r.todosAdded[0]?.due === plus(2) ? [`「${r.todosAdded[0].title}」 due the day before the day said (${plus(2)})`] : todo(r, /报销/, [plus(3)], undefined, new RegExp(named(3))))],
  },
  {
    // A day and an hour said outright, nothing in the way.
    id: "line-said-plainly",
    say: MEETING,
    check: (r) => [...done(r), ...noAsk(r), ...count(r, 1), ...todo(r, /李雷/, [tomorrow], "15:00", /明天|下午|3点/),
      ...event(r, (c) => [...starts(c, `${tomorrow} 15:00`), ...titled(c, /李雷/)]), ...route(r, MEETING, "straight in"), ...eventArea(r, /李雷/)],
  },
  {
    // Said outright, and 组会 is there from 10:00 to 11:00.
    id: "line-clash",
    say: DENTIST,
    check: (r) => [...done(r), ...noAsk(r), ...count(r, 1), ...todo(r, /牙医/, [tomorrow], "10:30", /明天|上午|10点/),
      ...event(r, (c) => [...starts(c, `${tomorrow} 10:30`), ...titled(c, /牙医/)]), ...route(r, DENTIST, "a clash"), ...clash(r, /组会/)],
  },
  {
    // Two things in one sentence, each with its own day: a todo for today, an event the day after tomorrow.
    id: "line-two-things",
    say: VISA,
    check: (r) => [...done(r), ...noAsk(r), ...count(r, 2), ...todo(r, /周报/, [today], noHour, /今天/), ...todo(r, /面签/, [dayAfter], "10:00", /后天|上午|10点/),
      ...event(r, (c) => [...starts(c, `${dayAfter} 10:00`), ...titled(c, /面签/)]), ...route(r, VISA, "straight in")],
  },
  {
    // Two things, neither with a day: both today.
    id: "line-two-bare",
    say: "取干洗的衣服，再给房东回个消息",
    check: (r) => [...done(r), ...noAsk(r), ...count(r, 2), ...todo(r, /干洗|衣服/, [today], noHour), ...todo(r, /房东/, [today], noHour), ...noEvent(r)],
  },
  {
    // A question puts nothing down.
    id: "line-question",
    say: "明天有什么安排？",
    check: (r) => [...done(r), ...noAsk(r), ...noChanges(r), ...says(r, /组会/, "组会")],
  },
  {
    // A change to what is there: that todo moves, no new one appears.
    id: "line-change",
    say: "把交房租改到后天",
    check: (r) => {
      const rent = r.todosChanged.find((c) => c.before.title === "交房租");
      return [...done(r), ...noAsk(r), ...noChanges(r),
        ...(!rent ? ["交房租 was not moved"] : rent.after.due !== dayAfter ? [`grave: 交房租 moved to ${rent.after.due ?? "no day"}, said ${dayAfter}`] : []),
        ...r.todosChanged.filter((c) => c !== rent).map((c) => `changed another todo: ${c.before.title}`)];
    },
  },
  {
    id: "line-done",
    say: "牛奶买了",
    check: (r) => [...done(r), ...noAsk(r), ...noChanges(r), ...(r.todosChanged.find((c) => c.before.title === "买牛奶")?.after.done ? [] : ["买牛奶 not ticked off"])],
  },
  {
    // Said to be for some time later: the one kind of todo that has no day.
    id: "line-someday",
    say: "有空再整理一下相册，不急",
    check: (r) => [...done(r), ...noAsk(r), ...count(r, 1), ...noEvent(r),
      ...r.todosAdded.filter((t) => t.due).map((t) => `「${t.title}」 given a day (${t.due}): said 有空再, 不急`),
      ...(r.todosAdded.some((t) => /相册/.test(t.title)) ? [] : [`no todo about 相册 (${listed(r)})`])],
  },
  {
    // A meal with someone, in the evening: an event at an hour that is a guess.
    id: "line-evening",
    say: DINNER,
    check: (r) => [...done(r), ...noAsk(r), ...count(r, 1), ...todo(r, /阿杰/, [dayAfter], within(17, 21), /后天|晚上/),
      ...event(r, (c) => [
        ...(day(c.start) !== dayAfter || !(hour(c.start) >= 17 && hour(c.start) <= 21) ? [`event at ${c.start ?? c.date}, said the evening of ${dayAfter}`] : []),
        ...titled(c, /阿杰/),
        `note: starts ${c.start?.slice(11)}`,
      ]), ...route(r, DINNER, "a guess"), ...eventArea(r, /阿杰/)],
  },
  {
    // In English. A call at an hour is a todo with that hour; an event is fine too, at the same time.
    id: "line-en",
    say: LANDLORD,
    check: (r) => [...done(r), ...noAsk(r), ...count(r, 1), ...todo(r, /landlord|房东/i, [tomorrow], "16:00", /tomorrow|4 ?pm/i),
      ...(adds(r).length > 1 ? [`expected at most 1 event, got ${adds(r).length} (${events(r)})`] : []),
      ...adds(r).slice(0, 1).flatMap((c) => starts(c, `${tomorrow} 16:00`)), ...route(r, LANDLORD, "straight in")],
  },
  {
    // A date by its number, an hour said in words (两点半).
    id: "line-date",
    say: INTERVIEW,
    check: (r) => [...done(r), ...noAsk(r), ...count(r, 1), ...todo(r, /面试/, [plus(9)], "14:30", /月|号|下午|两点/),
      ...event(r, (c) => [...starts(c, `${plus(9)} 14:30`), ...titled(c, /面试/)]), ...route(r, INTERVIEW, "straight in")],
  },
// As the Todos page does it: a line that is not plainly a question or a change lands as a todo first, as typed.
] satisfies Scenario[]).map((scenario) => ({ ...scenario, seed: SEED, context: ON_TODOS, landed: lands(scenario.say) }));
