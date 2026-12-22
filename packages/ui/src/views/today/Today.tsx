import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Todo } from "@zirma/module-todo/types";
import type { AwayDigest, Proposal, StateResponse } from "@zirma/protocol";
import { useClient } from "../../client.tsx";
import { Detail } from "./Detail.tsx";
import { inboxItems } from "../../shell/inbox.ts";
import { Pop } from "../../shell/Pop.tsx";
import type { PageLine } from "../../shell/about.ts";
import { DoorButton } from "../../shell/Door.tsx";
import { EventSlip } from "../../shell/EventSlip.tsx";
import { landedTodo, slipFor, type Said } from "../../shell/said.ts";
import { useSaidLine } from "../../shell/useSaid.ts";
import { Icon, type IconName } from "../../shell/icons.tsx";
import { when as ago } from "../../shell/when.ts";
import { dayStrip, todayFocus, todayLine, todayModel, untilText, type DayStrip, type LineRow, type TodayFocus, type TodayModel } from "../../shell/today.ts";
import { assistantNameFor, intlLocale, t } from "../../i18n/index.ts";
import { plainText } from "@zirma/words/markdown";
import "./today.css";
import { snapshotOf } from "../../modules.ts";
import { openSettings } from "../../shell/settingsTab.ts";
import { failureText, refusal } from "../../failure.ts";
import { calendarRefusal } from "../../shell/calendarRefusal.ts";
import { useNow } from "../../shell/useNow.ts";
import { siteOf } from "../../site.ts";
import { localDate, localTime } from "../../time.ts";
import { inboxTarget } from "@zirma/words/notice";
import { welcomeLines } from "@zirma/words/welcome";
import { quietly } from "../../failure.ts";
import type { Told } from "../../workspace/useNotices.ts";

export interface TodayProps {
  state: StateResponse;
  name: string | null;
  /** To another page, and to one thing on it (an Inbox item, a letter). */
  go(page: string, item?: string): void;
  onOpenConversation(conversationId: string, runId?: string): void;
  /** The bar under the page: changing a proposal is said there. */
  line: PageLine;
  /** A thing to open in its card when the page comes up (a notification, the figure, a proposal elsewhere):
   * `p:<proposal id>`, `r:<run id>`, `n:<notice id>`. */
  focus: string | null;
  onFocused(): void;
  /** What Zirma would have come up to say while this page is in front (workspace/useNotices.ts): it is said here,
   * where the thing lives, and nothing comes up over the page (docs/design/today-and-inbox.md 3.1d). */
  told: Told;
}

/** How soon a thing is "in a few minutes": its hour reads as the minutes left, as the sentence at the top does. */
const SOON_MS = 15 * 60_000;
/** The time left until "HH:MM" today, when that is within `SOON_MS`. */
function soon(at: string | undefined, now: number): number | null {
  if (!at) return null;
  const [h, m] = at.split(":").map(Number), then = new Date(now);
  then.setHours(h, m || 0, 0, 0);
  const left = then.getTime() - now;
  return left > 0 && left <= SOON_MS ? left : null;
}

/** A link out of Zirma drawn as a button: an event's call, or the event in its calendar. */
function Out({ href, children, solid }: { href: string; children: ReactNode; solid?: boolean }) {
  return <a className="today-btn" data-solid={solid || undefined} href={href} target="_blank" rel="noreferrer noopener">{children}</a>;
}

/** An event's place is often a web address (a problem list, a form, a room's page): then it is a way in, named by
 * its site, not a line of text to copy. */
function placeLink(location?: string): { href: string; site: string } | null {
  const text = location?.trim() ?? "";
  if (!/^https?:\/\/\S+$/i.test(text)) return null;
  const site = siteOf(text);
  return site === null ? null : { href: text, site };
}

/** Whether no model can be used yet (none signed in, no key): asked when the page opens and when the window comes
 * back, since connecting one happens in Settings or in another window. */
function useNoModel(): boolean {
  const api = useClient();
  const [none, setNone] = useState(false);
  useEffect(() => {
    let alive = true;
    const check = () => { api.models().then((response) => { if (alive) setNone(response.models.length === 0); }, () => {}); };
    check();
    window.addEventListener("focus", check);
    return () => { alive = false; window.removeEventListener("focus", check); };
  }, []);
  return none;
}

/** 一句: a greeting, then the one thing that is next, with the way in under it. */
function Lede({ model, focus, over, name, go, doing, noModel, back, line }: {
  model: TodayModel; focus: TodayFocus; over: number; name: string | null; go: TodayProps["go"]; doing: Doing; noModel: boolean;
  /** The line under the page, where the page's door sends you. */
  line: PageLine;
  /** The user is back after a while away: the greeting says so, and what went on meanwhile. */
  back: string | null;
}) {
  const hello = back ?? t(`today.hi.${model.part}`) + (name ? t("today.hi.name", { name }) : "") + t("today.stop");
  const decision = focus.kind === "decision" ? focus.item : undefined;
  // An event from a line typed under a page is decided right here (one-line.md 2.4), not in a card.
  const slip = slipFor(doing.said, decision?.proposal?.id);
  const lead = focus.kind === "event" ? focus.event : undefined;
  const imminent = focus.kind === "event" && focus.imminent;
  const place = placeLink(lead?.event.location);
  let said: ReactNode;
  if (decision) {
    said = <b>{decision.title}</b>;
  } else if (model.current) {
    said = <>
      <b>{t("today.now", { title: model.current.event.title })}</b><span>{t("today.now.until", { until: model.current.until })}</span>
      {model.next && <span> {t("today.then", { at: model.next.at, title: model.next.event.title })}{t("today.stop")}</span>}
    </>;
  } else if (model.next) {
    said = <><b>{t("today.next", { at: model.next.at, title: model.next.event.title })}</b><span>{t("today.next.in", { left: untilText(model.next.startMs - model.now) })}</span></>;
  } else if (noModel) {
    // Without a model Zirma can do nothing it is asked: that comes before the calendar.
    said = <><b>{t("today.noModel")}</b><span>{t("today.noModel.hint")}</span></>;
  } else if (model.calendar === "none") {
    said = <><b>{t("today.noCalendar")}</b><span>{t("today.noCalendar.hint")}</span></>;
  } else if (model.turned) {
    // Evening, and today is over: the sentence is about tomorrow.
    said = <>
      <b>{model.tomorrow ? t("today.tomorrow.first", { at: model.tomorrow.at, title: model.tomorrow.event.title }) : t("today.tomorrow.none")}</b>
      <span>{t("today.stop")}{over > 0 && ` ${t("today.passed", { n: over })}`}</span>
    </>;
  } else if (model.tomorrow) {
    said = <><span>{t("today.free")}{t("today.stop")}</span> <b>{t("today.tomorrow.first", { at: model.tomorrow.at, title: model.tomorrow.event.title })}</b><span>{t("today.stop")}</span></>;
  } else {
    said = <><b>{t("today.free")}</b><span>{t("today.stop")}</span></>;
  }
  return (
    <section className="today-lede" data-notice-item={decision?.id} data-new={(decision && doing.arrived.has(decision.id)) || undefined} data-k={decision ? "warm" : undefined}>
      <div className="today-lede-top">
        <p className="today-hi" data-new={back ? "" : undefined}>{hello}</p>
        {/* The page's door, beside the greeting: Today has no row of its own (one-line.md 7.3). Not while there is no
            model: the card's own button, to connect one, is the step to take then. */}
        {!noModel && <DoorButton line={line} label={t("door.today")} hint={t("door.today.hint")} />}
      </div>
      <h2 className="today-next">{said}</h2>
      {decision && slip ? (
        <div className="today-way"><EventSlip slip={slip} title={decision.title} today={model.date} onError={doing.onError} /></div>
      ) : decision ? (
        <>
          {decision.summary && <p className="today-reason">{decision.summary}</p>}
          <div className="today-way">
            <button type="button" className="today-btn" data-solid aria-haspopup="dialog" onClick={() => doing.onOpen(decision.id)}>
              {decision.proposal ? t("today.reviewChange") : decision.run?.request ? t("notice.answer") : t("notice.view")}
            </button>
          </div>
        </>
      ) : lead ? (
        <div className="today-way">
          {lead.event.meeting ? <Out href={lead.event.meeting} solid={imminent}>{t("today.join")}</Out>
            : place ? <Out href={place.href} solid={imminent}>{place.site}</Out>
            : lead.event.link ? <Out href={lead.event.link}>{t("today.openEvent")}</Out> : null}
          {lead.event.location && !place && <span className="today-where">{lead.event.location}</span>}
        </div>
      ) : noModel && !model.current && !model.next ? (
        <div className="today-way"><button type="button" className="today-btn" data-solid onClick={() => openSettings("models")}>{t("today.connectModel")}</button></div>
      ) : model.calendar === "none" ? (
        <div className="today-way"><button type="button" className="today-btn" onClick={() => go("calendar.week")}>{t("page.calendar")}</button></div>
      ) : null}
      {model.calendar === "error" && <p className="today-problem">{t("today.calError")}</p>}
    </section>
  );
}

/** Today as a strip of hours, in the first block's right half on a wide page: what has an hour, in its colour (what is
 * over is faint), a todo's hour as a small ring, now as a line; over it, how many are still to come and how much is
 * free. Drawn for the eye: the rows under it say the same in words, so it is one picture to a screen reader. */
function Strip({ strip, onOpen }: { strip: DayStrip; onOpen(): void }) {
  const at = (minute: number) => `${((minute - strip.from) / (strip.to - strip.from)) * 100}%`;
  const hour = (minute: number) => `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:00`;
  const hours = Array.from({ length: Math.floor(strip.to / 240) - Math.ceil(strip.from / 240) + 1 }, (_, index) => (Math.ceil(strip.from / 240) + index) * 240);
  const said = [strip.left > 0 ? t("today.strip.left", { n: strip.left }) : "", strip.free >= 15 ? t("today.strip.free", { until: hour(strip.to), span: untilText(strip.free * 60_000) }) : ""].filter(Boolean);
  return (
    <button type="button" className="today-strip" onClick={onOpen} aria-label={said.join(" · ") || t("page.today")}>
      <span className="today-strip-said">{said.map((words) => <span key={words}>{words}</span>)}</span>
      <span className="today-strip-bar" aria-hidden="true">
        {strip.blocks.map((block) => (
          <i key={block.key} className="today-strip-block" data-k={block.k ?? undefined} data-past={block.past || undefined} title={`${block.at} ${block.title}`}
            style={{ left: at(block.a), width: `calc(${at(block.b)} - ${at(block.a)})` }} />
        ))}
        {strip.marks.map((mark) => <i key={mark.key} className="today-strip-mark" data-k={mark.k ?? undefined} data-past={mark.past || undefined} title={`${mark.at} ${mark.title}`} style={{ left: at(mark.minute) }} />)}
        <i className="today-strip-now" style={{ left: at(strip.now) }} />
      </span>
      <span className="today-strip-hours" aria-hidden="true">
        {hours.map((minute) => <i key={minute} style={{ left: at(minute) }} data-edge={minute === strip.from ? "start" : minute === strip.to ? "end" : undefined}>{hour(minute).slice(0, 2)}</i>)}
      </span>
    </button>
  );
}

interface RowProps {
  when?: string;
  /** How the hour reads: it has gone by (or the day has), or it is going on now. */
  tone?: "late" | "now";
  /** What kind of thing, said by the icon of the page it lives on, in that thing's colour. */
  icon?: IconName;
  k?: string | null;
  /** A todo: its ring ticks it off. */
  onTick?: () => void;
  ticked?: boolean;
  /** Still going. */
  pulse?: boolean;
  what: string;
  why?: string;
  /** A way in that leaves Zirma: a call, a site. */
  out?: { href: string; label: string };
  past?: boolean;
  /** A line that only says there is more. */
  quiet?: boolean;
  /** It is open: what it opens into follows it. */
  open?: boolean;
  /** The thing of Zirma's this row is (a waiting thing, a result): while the row is in view, Zirma does not also
   * come up to say it (workspace/useNotices.ts, docs/design/status-and-speech.md §8). */
  item?: string;
  /** It came in while the page was open: the row is lit for a moment, in place of being said. */
  fresh?: boolean;
  /** One thing done from the row itself; `note` is said before it, quietly (the hour that is free). */
  act?: { label: string; note?: string; onAct(): void };
  /** Typed in the line under a page, and Zirma is still reading it. */
  reading?: boolean;
  /** Under the words, above the row's own button: an event's yes and no. */
  below?: ReactNode;
  onOpen(): void;
}

/** The one shape of row on this page: when · what kind · what it is, and a word of why · the way in. The whole row
 * opens the thing (the button's ::before covers it); the ring and the link out sit above that. */
function Row({ when, tone, icon, k, onTick, ticked, pulse, what, why, out, past, quiet, open, item, fresh, act, reading, below, onOpen }: RowProps) {
  return (
    <li className="today-row" data-notice-item={item} data-new={fresh || undefined} data-k={k ?? undefined} data-tone={tone} data-past={past || undefined} data-quiet={quiet || undefined} data-done={ticked || undefined} data-open={open || undefined}>
      <span className="today-when">{when}</span>
      {onTick
        ? <button type="button" className="today-kind today-tick" role="checkbox" aria-checked={!!ticked} aria-label={t("today.tick", { title: what })} disabled={ticked}
            onClick={(event) => { const row = event.currentTarget.closest("li"); row?.style.setProperty("--h", `${row.offsetHeight}px`); onTick(); }} />
        : <span className="today-kind">{pulse ? <i className="today-pulse" /> : icon ? <Icon name={icon} /> : null}</span>}
      <button type="button" className="today-what" aria-expanded={open} onClick={onOpen}><span className="today-text"><b>{what}</b>{why && <span>{why}</span>}{reading && <span className="working-label" role="status">{t("todo.reading")}</span>}</span></button>
      {act && <button type="button" className="today-go today-act" onClick={act.onAct}>{act.note && <em>{act.note} · </em>}{act.label}</button>}
      {out && <a className="today-go" href={out.href} target="_blank" rel="noreferrer noopener">{out.label}<span aria-hidden="true"> ↗</span></a>}
      {below && <div className="today-below">{below}</div>}
    </li>
  );
}

/** The last day of something that runs on: its weekday while that is within the week, else its date. */
function dayName(date: string): string {
  const [y, m, d] = date.split("-").map(Number), day = new Date(y, m - 1, d);
  const near = day.getTime() - Date.now() < 6 * 86_400_000;
  return day.toLocaleDateString(intlLocale(), near ? { weekday: "short" } : { month: "numeric", day: "numeric" });
}

/** What the rows need from the page: where things lead, and the three things done in place. */
interface Doing {
  go: TodayProps["go"];
  ticked: ReadonlySet<string>;
  onTick(id: string): void;
  /** Opens a waiting thing (or a result to read) in its card over the page. */
  onOpen(id: string): void;
  /** The waiting things that came in while the page was open. */
  arrived: ReadonlySet<string>;
  /** The things a reminder just said (`e:<event>`, `t:<todo>`, `m:<letter>`): their rows are lit. */
  lit: ReadonlySet<string>;
  /** Now, and today's date as the rows' keys carry it: a row of today's within a few minutes says how many. */
  now: number;
  date: string;
  /** Suggested hours the user has taken, by todo; and taking one, where a calendar can be written to. */
  placed: ReadonlyMap<string, string>;
  onPlace?: (todo: Todo, hour: string) => void;
  /** The lines typed under the page: what is being read, and the events that wait for a tap (shell/said.ts). */
  said: Said;
  onError(problem: unknown): void;
}

function Rows({ rows, doing }: { rows: LineRow[]; doing: Doing }) {
  const { go } = doing;
  /** For a row of today's due in a few minutes: the minutes left as its hour, in the colour of now, the hour said after. */
  const near = (row: LineRow, at: string | undefined, why: string) => {
    const left = row.key.startsWith(`${doing.date}:`) ? soon(at, doing.now) : null;
    return left === null ? { when: at, why } : { when: untilText(left), tone: "now" as const, why: [at, why].filter(Boolean).join(" · ") };
  };
  return <>{rows.map((row) => {
    if (row.kind === "wait") {
      // Decided here: the row opens its card (Detail.tsx) over the page (docs/design/status-and-speech.md §6).
      const slip = slipFor(doing.said, row.item.proposal?.id);
      if (slip) return <Row key={row.key} icon="cal" k="warm" item={row.item.id} fresh={doing.arrived.has(row.item.id)} what={row.item.title} below={<EventSlip slip={slip} title={row.item.title} today={doing.date} onError={doing.onError} />} onOpen={() => doing.onOpen(row.item.id)} />;
      return <Row key={row.key} icon="inbox" k="warm" item={row.item.id} fresh={doing.arrived.has(row.item.id)} what={row.item.title} why={row.item.summary} onOpen={() => doing.onOpen(row.item.id)} />;
    }
    if (row.kind === "event") {
      const { event } = row;
      const place = placeLink(event.location);
      const out = event.meeting && !row.past ? { href: event.meeting, label: t("today.join") } : place ? { href: place.href, label: place.site } : undefined;
      const why = [row.now && row.until ? t("today.until", { until: row.until }) : "", row.through ? t("today.through", { day: dayName(row.through) }) : "", place ? "" : event.location ?? ""].filter(Boolean).join(" · ");
      const due = row.now || row.past ? { when: row.at, why } : near(row, row.at, why);
      return <Row key={row.key} tone={row.now ? "now" : undefined} {...due} when={due.when ?? t("cal.allDay")} icon="cal" k={event.k} what={event.title} out={out} past={row.past} fresh={doing.lit.has(`e:${event.id}`)} onOpen={() => go("calendar.week")} />;
    }
    if (row.kind === "todo") {
      const { todo } = row;
      const tick = { ticked: doing.ticked.has(todo.id), onTick: () => doing.onTick(todo.id) };
      if (row.block) {
        // Its hour is an event of the same name: one row, the todo's ring and the event's way in.
        const place = placeLink(row.block.location);
        const out = row.block.meeting ? { href: row.block.meeting, label: t("today.join") } : place ? { href: place.href, label: place.site } : undefined;
        return <Row key={row.key} {...near(row, row.at, place ? "" : row.block.location ?? "")} k={row.k} what={todo.title} out={out} {...tick} fresh={doing.lit.has(`t:${todo.id}`) || doing.lit.has(`e:${row.block.id}`)} onOpen={() => go("calendar.week")} />;
      }
      if (row.overdue) return <Row key={row.key} when={t(row.overdue > 99 ? "today.overdue.long" : "today.overdue.days", { n: row.overdue })} tone="late" k={row.k} what={todo.title} {...tick} onOpen={() => go("todo.list")} />;
      // Just typed: it says so, and is offered no hour while its own may still be read out of it.
      if (doing.said.reading.has(todo.id)) return <Row key={row.key} when={row.at} k={row.k} what={todo.title} reading {...tick} onOpen={() => go("todo.list")} />;
      const taken = doing.placed.get(todo.id);
      if (taken) return <Row key={row.key} when={taken} k={row.k} what={todo.title} why={t("today.placed")} {...tick} onOpen={() => go("todo.list")} />;
      if (row.guess) {
        // A half hour that is free is offered on the row; it is not on the day until it is taken.
        const hour = row.guess, free = t("today.free.at", { at: hour });
        const offer = doing.onPlace ? { act: { note: free, label: t("today.place"), onAct: () => doing.onPlace!(todo, hour) } } : { why: free };
        return <Row key={row.key} k={row.k} what={todo.title} {...offer} {...tick} onOpen={() => go("todo.list")} />;
      }
      const due = row.late ? { when: row.at, tone: "late" as const, why: t("today.overdue") } : near(row, row.at, doing.said.inCalendar.has(todo.id) ? t("todo.inCalendar") : "");
      return <Row key={row.key} {...due} k={row.k} what={todo.title} {...tick} fresh={doing.lit.has(`t:${todo.id}`)} onOpen={() => go("todo.list")} />;
    }
    if (row.kind === "link") {
      return <Row key={row.key} icon="link" k={row.k ?? undefined} what={row.clip.title} why={`${row.topic} · ${row.clip.site}`} out={{ href: row.clip.url, label: t("today.open") }} onOpen={() => go("link.list")} />;
    }
    const { message } = row;
    return <Row key={row.key} icon="mail" k="teal" what={message.from} why={message.subject} fresh={doing.lit.has(`m:${message.id}`)} onOpen={() => go("mail.inbox", `${message.account}|${message.id}`)} />;
  })}</>;
}

/** A count in words, its number in ink. */
const Counted = ({ text }: { text: string }) => <>{text.split(/(\d+)/).map((part, index) => (index % 2 ? <b key={index}>{part}</b> : part))}</>;

const NO_TODOS: never[] = [], NO_PROPOSALS: Proposal[] = [];

type Rest = "mail" | "doing" | "done";
/** How long a todo ticked here stays on the line: its ring fills, its words are struck through, and after a beat the
 * row folds away (today.css `today-leave`: 240ms after 560ms), the same as on the todo page (Todos.tsx). With reduced
 * motion it does not fold: it goes once the ring is seen. */
const LEAVE_MS = 800;
const LEAVE_REDUCED_MS = 260;

/** One group of the page under its small name: a few words beside the name (or counts that open, for a group that
 * is counted), and one thing at the line's end. `mark`: the group is Zirma's own, and its mark stands for the name. */
function Group({ g, k, name, mark, sub, end, children }: { g: string; k?: string; name: string; mark?: IconName; sub?: ReactNode; end?: ReactNode; children?: ReactNode }) {
  return (
    <section className="today-group" data-g={g} data-k={k}>
      <h3 className="today-name">
        {mark ? <span className="today-sign" role="img" aria-label={name}><Icon name={mark} /></span> : <span>{name}</span>}
        {typeof sub === "string" ? sub && <small>{sub}</small> : sub}{end}
      </h3>
      {children}
    </section>
  );
}

/** 今天: the note Zirma writes about everything (docs/design/today-and-inbox.md, 3.1d). One sentence on what is
 * next; then groups under small names, every row the same shape: today by the hour, todos with no hour, tomorrow in
 * a line; and, beside them on a wide page, what waits on the user, what Zirma is doing and has done, and the mail.
 * A narrow page reads the same groups in one column, what waits first. Nothing empty is shown. */
export function Today({ state, name, go, onOpenConversation, line: bar, focus: asked, onFocused, told }: TodayProps) {
  const api = useClient();
  const now = useNow(30_000);
  // What is typed in the line lands here at once as a todo for today, and Zirma reads it (one-line.md 2.8).
  const todoList = snapshotOf(state, "todo");
  const typed = useSaidLine({
    line: todoList ? bar : undefined, runs: state.runs, proposals: state.proposals ?? NO_PROPOSALS, receipts: state.receipts,
    todos: todoList?.todos ?? NO_TODOS, calendar: snapshotOf(state, "calendar"), today: todoList?.today ?? localDate(new Date(now)),
  });
  // An event this window is writing in by itself is not one that waits on the user.
  const settled = useMemo(() => (typed.writing.size ? { ...state, proposals: state.proposals?.filter((proposal) => !typed.writing.has(proposal.id)) } : state), [state, typed.writing]);
  const noModel = useNoModel();
  // A todo ticked here is struck through at once and stays for a moment, then folds away (today.css `today-leave`),
  // as on the todo page; after that the home node's state, where it is done, takes it off the line.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const model = useMemo(() => todayModel(settled, now, leaving), [settled, now, leaving]);
  const line = useMemo(() => todayLine(model), [model]);
  const focus = todayFocus(model);
  const waiting = focus.kind === "decision" ? line.wait.filter((row) => row.kind !== "wait" || row.item.id !== focus.item.id) : line.wait;
  const [pastOpen, setPastOpen] = useState(false);
  const [rest, setRest] = useState<Rest | null>(null);
  // What a thing done here answered with ("Sent", or why it could not be), until the next one.
  const [said, setSaid] = useState<{ text: string; problem?: boolean } | null>(null);
  const tick = (id: string) => {
    setTicked((current) => new Set(current).add(id));
    setLeaving((current) => new Set(current).add(id));
    window.setTimeout(() => setLeaving((current) => { const next = new Set(current); next.delete(id); return next; }),
      matchMedia("(prefers-reduced-motion: reduce)").matches ? LEAVE_REDUCED_MS : LEAVE_MS);
    // Not done after all: the strike comes off, and the line says why.
    const untick = (why: unknown) => {
      setTicked((current) => { const next = new Set(current); next.delete(id); return next; });
      setSaid({ text: failureText(why).text, problem: true });
    };
    api.op("todo.complete", { id }).then(({ result }) => {
      const answer = result as { error?: string; code?: string } | null;
      if (answer?.error) untick(refusal(answer));
    }, untick);
  };
  // The thing open in its card over the page; one the page was asked to open comes up in it.
  const [open, setOpen] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the page is asked to open a thing
  useEffect(() => { if (asked) { setOpen(asked); setSaid(null); onFocused(); } }, [asked]);
  const items = useMemo(() => inboxItems(settled), [settled]);
  const opened = open ? items.find((item) => item.id === open) ?? null : null;
  // "And n more": the rest of what waits, on this page too.
  const [allWaiting, setAllWaiting] = useState(false);
  // What waits is on this page, so a new one is not said over it (useNotices.ts): its row is lit for a moment
  // instead. What was already waiting when the page opened is not new.
  const known = useRef<Set<string> | null>(null);
  const [arrived, setArrived] = useState<ReadonlySet<string>>(new Set());
  const waitingIds = useMemo(() => items.filter((item) => item.kind === "decide").map((item) => item.id), [items]);
  useEffect(() => {
    const before = known.current;
    known.current = new Set([...(before ?? []), ...waitingIds]);
    const came = before ? waitingIds.filter((id) => !before.has(id)) : [];
    if (came.length) setArrived(new Set(came));
  }, [waitingIds]);
  // The same for what has just finished: 「刚办完」 opens with the new one on top, lit.
  const knownDone = useRef<Set<string> | null>(null);
  const [finished, setFinished] = useState<ReadonlySet<string>>(new Set());
  const doneKeys = model.done.map((item) => item.key).join("\n");
  useEffect(() => {
    const before = knownDone.current, keys = doneKeys ? doneKeys.split("\n") : [];
    knownDone.current = new Set([...(before ?? []), ...keys]);
    const came = before ? keys.filter((key) => !before.has(key)) : [];
    if (came.length) { setFinished(new Set(came)); setRest("done"); }
  }, [doneKeys]);
  // What Zirma would have come up to say (TodayProps.told), said in place: a reminder lights the rows of what it is
  // about; a welcome back is the greeting, with what it counts lit where it is. Shown is told, as when its card is
  // closed; a thing still to be handled keeps its notice until it is.
  const [lit, setLit] = useState<ReadonlySet<string>>(new Set());
  const [back, setBack] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: when notices are handed over; the rest is read as it is then
  useEffect(() => {
    for (const notice of told.notices) {
      if (notice.kind === "reminder") {
        const items = Array.isArray(notice.payload.items) ? notice.payload.items as Array<{ source: string; id: string }> : [];
        setLit(new Set(items.map((item) => `${item.source === "event" ? "e" : item.source === "todo" ? "t" : "m"}:${item.id}`)));
      }
      if (notice.kind === "welcome") {
        const digest = notice.payload as unknown as AwayDigest;
        const { greeting, summary } = welcomeLines(digest, name);
        setBack(/[。！？]$/.test(greeting) ? greeting + summary : `${greeting} ${summary}`);
        const talks = new Set((digest.runs.results ?? []).map((result) => result.conversationId));
        const counted = model.done.filter((item) => item.conversationId && talks.has(item.conversationId)).map((item) => item.key);
        if (counted.length) { setFinished(new Set(counted)); setRest("done"); }
        if (digest.waiting) setArrived(new Set(waitingIds));
      }
      if (!inboxTarget(notice)) quietly(api.acknowledge(notice.id), "receipt");
      told.taken(notice);
    }
  }, [told]);
  // A suggested hour is taken by putting half an hour on the calendar. The event reaches this page with the next
  // sync, so until then the page remembers that it was taken.
  const [placed, setPlaced] = useState<ReadonlyMap<string, string>>(new Map());
  // biome-ignore lint/correctness/useExhaustiveDependencies: the calendar's own part of the state, not every change to it
  const target = useMemo(() => {
    for (const source of snapshotOf(state, "calendar")?.sources ?? []) {
      const calendar = source.canWrite ? source.calendars.find((one) => one.writable && one.varied) ?? source.calendars.find((one) => one.writable) : undefined;
      if (calendar) return { account: source.account, calendarId: calendar.id };
    }
    return null;
  }, [state.modules.calendar]);
  const place = (todo: Todo, hour: string) => {
    const [h, m] = hour.split(":").map(Number), [y, mo, d] = model.date.split("-").map(Number);
    const start = new Date(y, mo - 1, d, h, m);
    setPlaced((current) => new Map(current).set(todo.id, hour));
    const undo = () => setPlaced((current) => { const next = new Map(current); next.delete(todo.id); return next; });
    api.op("calendar.create", { ...target, title: todo.title, when: { start: start.toISOString(), end: new Date(start.getTime() + 30 * 60_000).toISOString() } }).then((response) => {
      const error = (response.result as { error?: string } | null)?.error;
      if (!error) return setSaid(null);
      undo();
      setSaid({ text: failureText(calendarRefusal({ error })).text, problem: true });
    }).catch((reason: Error) => { undo(); setSaid({ text: failureText(reason).text, problem: true }); });
  };
  const inPlace: Doing = {
    go, ticked, onTick: tick, onOpen: (id) => { setOpen(id); setSaid(null); }, arrived, lit, now, date: model.date, placed, onPlace: target ? place : undefined,
    said: typed, onError: (problem) => setSaid(problem ? { text: failureText(problem).text, problem: true } : null),
  };
  const shownWaiting = new Set([...waiting.flatMap((row) => (row.kind === "wait" ? [row.item.id] : [])), ...(focus.kind === "decision" ? [focus.item.id] : [])]);
  const restWaiting: LineRow[] = allWaiting
    ? items.filter((item) => item.kind === "decide" && !shownWaiting.has(item.id)).map((item) => ({ key: `w:${item.id}`, kind: "wait", item }))
    : [];
  const rows = (list: LineRow[]) => <Rows rows={list} doing={inPlace} />;

  const date = new Date(now);
  const clock = localTime(date);
  const [y, m, d] = model.ahead.date.split("-").map(Number);
  const tomorrowDay = new Date(y, m - 1, d).toLocaleDateString(intlLocale(), { weekday: "short" });

  const { mail, done } = model;
  // A line being read says so on its own row: it is not also one of the things Zirma is doing.
  const doing = model.doing.filter(({ run }) => !typed.reading.has(landedTodo(run) ?? ""));
  const mailShown = mail.state === "ok" && mail.today > 0;
  // The letters already on the page are not said again when the count opens.
  const onPage = new Set(line.mail.flatMap((row) => (row.kind === "mail" ? [`${row.message.account}|${row.message.id}`] : [])));
  const mailMore = mail.rows.filter((message) => !onPage.has(`${message.account}|${message.id}`));
  const mailLeft = mail.unread - mail.machine - mail.rows.length;
  const mailOpens = mailMore.length > 0 || mail.machine > 0 || mailLeft > 0;
  const calendarSetup = focus.kind === "decision" && model.calendar === "none";
  const hasDay = line.past.length + line.ahead.length > 0 || calendarSetup;
  const loose = line.todos.filter((row) => row.kind === "todo" && !row.overdue).length;
  const hasWait = waiting.length + line.moreWaiting > 0;
  const hasMail = mailShown || mail.state === "error" || line.mail.length > 0;
  const hasSide = hasWait || doing.length + done.length > 0 || hasMail;
  const strip = useMemo(() => dayStrip(model), [model]);
  const count = (key: Rest, text: string) => (
    <button type="button" className="today-count" aria-expanded={rest === key} onClick={() => setRest(rest === key ? null : key)}><Counted text={text} /></button>
  );
  /** A row of tomorrow said in a few words: its hour, if it has one, and its name. */
  const brief = (row: LineRow): [string | undefined, string] => (row.kind === "event" ? [row.at, row.event.title] : row.kind === "todo" ? [row.at, row.todo.title] : [undefined, ""]);

  return (
    <div className="today">
      <div className="today-col" data-two={hasSide || undefined}>
        {/* The first block, on a light sheet across both columns: the sentence, and beside it the day as a strip. */}
        <header className="today-head">
          <Lede model={model} focus={focus} over={line.past.length} name={name} go={go} doing={inPlace} noModel={noModel} back={back} line={bar} />
          {strip && <Strip strip={strip} onOpen={() => go("calendar.week")} />}
        </header>
        <div className="today-main">
          {said && <p className="today-said" data-problem={said.problem || undefined} role="status">{said.text}</p>}
          {model.advice && (
            // What today's result in sections said to start with (docs/design/user-defined.md §6.3): one line, the way into it whole.
            <button type="button" className="today-advice" data-k={model.advice.k} title={t("today.advice.open")}
              onClick={() => (model.advice!.inbox ? inPlace.onOpen(model.advice!.inbox) : go("core.automations"))}>
              <Icon name="bulb" />
              <span><b>{model.advice.name}</b>{plainText(model.advice.text)}</span>
            </button>
          )}

          {/* Today by the hour: only what has one. What is over folds into the group's name line. */}
          {hasDay && (
            <Group g="day" name={t("page.today")} sub={t("today.mark.now", { at: clock })}
              end={line.past.length > 0 && <button type="button" className="today-fold" aria-expanded={pastOpen} onClick={() => setPastOpen(!pastOpen)}><Icon name="down" />{t("today.over", { n: line.past.length })}</button>}>
              <ol className="today-line">
                {pastOpen && rows(line.past)}
                {rows(line.ahead)}
                {calendarSetup && <Row quiet what={t("today.connectCalendar")} onOpen={() => go("calendar.week")} />}
              </ol>
            </Group>
          )}
          {/* Todos with no hour, a free one offered on the row; then the overdue ones. */}
          {line.todos.length > 0 && (
            <Group g="todos" name={t("page.todos")} sub={[loose > 0 ? t("today.loose", { n: loose }) : "", model.late > 0 ? t("today.late", { n: model.late }) : ""].filter(Boolean).join(" · ")}>
              <ol className="today-line">
                {rows(line.todos)}
                {line.moreOverdue > 0 && <Row quiet what={t("today.overdue.more", { n: line.moreOverdue })} onOpen={() => go("todo.list")} />}
              </ol>
            </Group>
          )}
          {line.links.length > 0 && <Group g="links" name={t("page.links")}><ol className="today-line">{rows(line.links)}</ol></Group>}
          {/* Tomorrow in a line by day; row by row once the evening has turned to it. */}
          {line.tomorrow.length > 0 && (
            <Group g="tomorrow" name={t("today.tomorrow")} sub={tomorrowDay}>
              {model.turned ? (
                <ol className="today-line">
                  {rows(line.tomorrow)}
                  {line.moreTomorrow > 0 && <Row quiet what={t("today.tomorrow.more", { n: line.moreTomorrow })} onOpen={() => go("calendar.week")} />}
                </ol>
              ) : (
                <button type="button" className="today-brief" onClick={() => go("calendar.week")}>
                  {line.tomorrow.map((row) => { const [hour, what] = brief(row); return <span key={row.key}>{hour && <time>{hour}</time>}{what}</span>; })}
                  {line.moreTomorrow > 0 && <span className="today-brief-more">{t("today.tomorrow.more", { n: line.moreTomorrow })}</span>}
                </button>
              )}
            </Group>
          )}
        </div>

        {/* Beside the day on a wide page, so that something coming in never moves the day down. */}
        <aside className="today-side">
          {hasWait && (
            <Group g="wait" k="warm" name={t("today.wait")} sub={t("today.count", { n: model.waiting.count })}>
              <ol className="today-line">
                {rows(waiting)}
                {line.moreWaiting > 0 && !allWaiting && <Row quiet what={t("today.wait.more", { n: line.moreWaiting })} onOpen={() => setAllWaiting(true)} />}
                {rows(restWaiting)}
              </ol>
            </Group>
          )}
          {doing.length + done.length > 0 && (
            // Zirma's own: its mark, not its name (icons.tsx "zirma"), and the counts on the same line.
            <Group g="zirma" name={assistantNameFor(state.settings)} mark="zirma" sub={(
              <span className="today-rest">
                {doing.length > 0 && count("doing", t("today.c.doing", { n: doing.length }))}
                {done.length > 0 && count("done", t("today.c.done", { n: done.length }))}
              </span>
            )}>
              {rest === "doing" && doing.length > 0 && (
                <ol className="today-more">
                  {doing.map(({ run, title, sub, session }) => (
                    <Row key={run.id} pulse what={title} why={[session ? t("today.session") : "", sub].filter(Boolean).join(" · ")} onOpen={() => onOpenConversation(run.conversationId, run.id)} />
                  ))}
                </ol>
              )}
              {rest === "done" && done.length > 0 && (
                <ol className="today-more">
                  {done.map((item) => (
                    <Row key={item.key} when={ago(item.at)} icon="check" k="green" item={item.inbox} fresh={finished.has(item.key)} what={item.title} why={[item.session ? t("today.session") : "", item.sub].filter(Boolean).join(" · ")}
                      onOpen={() => (item.inbox ? inPlace.onOpen(item.inbox) : onOpenConversation(item.conversationId!))} />
                  ))}
                </ol>
              )}
            </Group>
          )}
          {hasMail && (
            <Group g="mail" name={t("page.mail")} sub={(
              <span className="today-rest">
                {mailShown && (mailOpens
                  ? count("mail", mail.unread ? t("today.c.mailUnread", { n: mail.today, unread: mail.unread }) : t("today.c.mail", { n: mail.today }))
                  : <button type="button" className="today-count" onClick={() => go("mail.inbox")}><Counted text={mail.unread ? t("today.c.mailUnread", { n: mail.today, unread: mail.unread }) : t("today.c.mail", { n: mail.today })} /></button>)}
                {mail.state === "error" && <button type="button" className="today-count" data-k="now" onClick={() => go("mail.inbox")}><b>{t("today.mail.error")}</b></button>}
              </span>
            )}>
              {line.mail.length > 0 && <ol className="today-line">{rows(line.mail)}</ol>}
              {rest === "mail" && mailShown && mailOpens && (
                <ol className="today-more">
                  {mailMore.map((message) => (
                    <Row key={`${message.account}|${message.id}`} when={ago(message.receivedAt)} icon="mail" k="teal" what={message.from} why={message.subject} onOpen={() => go("mail.inbox", `${message.account}|${message.id}`)} />
                  ))}
                  {mailLeft > 0 && <Row quiet what={t("today.mail.more", { n: mailLeft })} onOpen={() => go("mail.inbox")} />}
                  {mail.machine > 0 && <Row quiet what={t("today.mail.machine", { n: mail.machine })} onOpen={() => go("mail.inbox")} />}
                </ol>
              )}
            </Group>
          )}
        </aside>
      </div>
      {opened && (
        <Pop onClose={() => setOpen(null)}>
          <div className="ev-edit today-pop" role="dialog" aria-modal="true" aria-label={opened.title}>
            <div className="ev-card-head"><span /><button type="button" className="icon-btn" onClick={() => setOpen(null)} aria-label={t("common.close")} title={t("common.close")}><Icon name="close" /></button></div>
            <Detail key={opened.id} item={opened} mail={snapshotOf(state, "mail")} line={bar} onOpenConversation={onOpenConversation}
              conversationTitle={state.conversations.find((conversation) => conversation.id === opened.conversationId)?.title}
              onDone={(message) => { setOpen(null); setSaid(message ? { text: message } : null); }} />
          </div>
        </Pop>
      )}
    </div>
  );
}
