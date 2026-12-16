/** The place for long-term things (docs/design/workbench.md §3; W2). With nothing named in the address it shows the
 * folders (the design calls this the shelf; the page itself has no name for it): one for each thing, drawn as a folder
 * in its colour, its name and a quiet line on its front; the ones put down or finished on a lower row, faded; last,
 * 「新的」, which starts a folder from a template (§7). A folder is dragged among the others of its row to where the
 * user wants it, and stays there. Beside them the goals' sidebar (§16.14, ShelfSide.tsx), with only what the folders do
 * not show: a search over the things and their pages, the pages lately written in, the templates; a thing opened, the
 * sidebar goes into it.
 *
 * A folder opens on its overview (§16.17; OpenDesk.tsx, Overview.tsx): at the left its side, a row for its overview and
 * one for its desk, then its own pages; beside it where the thing stands, what its desk was left with, and the
 * components of its workbench page (the folder's cover: §4; Cover.tsx) as cards. Its desk (§16.5, §16.15) has what is
 * out as the folder's tabs in the top bar, and the work in the middle, one page or two side by side, as it was left.
 * The sheet that showed in the shut folder comes out and grows into the overview, and goes back in when the folder is
 * left. Everything in it is the notes' own page shown inside the one folder (Notes' `scope` and `part`): the same
 * tree, editor and history, nothing of them copied here. 「摆桌子」 arranges the cards by hand (§4.3), 「原文」 shows
 * the cover as the blocks it is, and any cover can be kept as a template. A phone has no desk (§16.9): there a folder is its pages and its cover
 * with the components in three places, one at a time, as the notes show a page on a phone.
 *
 * A thing is a folder of the notes and every page in it is the user's. Nothing here asks a model for anything; the
 * bar under the page does (page.tsx `ask`), and a folder's page is handed it as a page of the notes is. */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import type { Conversation, CoreEvent, Proposal, Run } from "@zirma/protocol";
import { GOAL_HUES, GOAL_STATES, type GoalDetail, type GoalHue, type GoalOp, type GoalRecent, type GoalShelfLine, type GoalsSnapshot, type GoalState, type GoalSummary, type GoalTemplates } from "@zirma/module-goals/types";
import type { NotePage, NotesSnapshot } from "@zirma/module-notes/types";
import type { Area } from "@zirma/protocol";
import { PickerPill } from "../../shell/AddBar.tsx";
import { useAct, useTell } from "../../shell/Tell.tsx";
import { quietly, refusal } from "../../failure.ts";
import { useClient } from "../../client.tsx";
import { intlLocale, t } from "../../i18n/index.ts";
import { deskItem, thingPlace, type ThingPages, type ThingPlace } from "../../modules.ts";
import { PHONE, useMedia } from "../../shell/layout.ts";
import type { PageLine } from "../../shell/about.ts";
import { useOpAnswer } from "../../shell/useOpAnswer.ts";
import { Notes } from "../note/Notes.tsx";
import { dayOf } from "../note/notesModel.ts";
import type { PickLink } from "../note/pickLinks.ts";
import { WidgetWorldContext, type WidgetWorld } from "../note/widgets/world.ts";
import { Icon } from "../../shell/icons.tsx";
import type { PageBar } from "../../shell/page.ts";
import { Pop } from "../../shell/Pop.tsx";
import { ReadFailed } from "../../shell/ReadFailed.tsx";
import "../note/notes.css";
import "./goals.css";
import { useReorder, type Reorder } from "./reorder.ts";
import { Cover, CoverCards } from "./Cover.tsx";
import { OpenDesk } from "./OpenDesk.tsx";
import type { DeskTalk } from "./TalkSheet.tsx";
import { ShelfSide } from "./ShelfSide.tsx";
import { shapeOf, TemplatesCard, useSetTemplates } from "./TemplatesCard.tsx";
import { localDate } from "../../time.ts";

const PAGE = "goal.home";

type Answer = { error?: string; code?: string; id?: string; page?: string; entry?: string | null; ok?: boolean };
/** A goal op, answered with its result alone. */
const useOp = () => useOpAnswer<GoalOp, Answer>();


/** The last day of the month `months` from now: a deadline is a rough day, not an exact one. */
const monthEnd = (months: number, now = new Date()) => localDate(new Date(now.getFullYear(), now.getMonth() + months + 1, 0));

/** A deadline in words: "the end of May" when it is a month's last day, the date otherwise; the year when it is not this one. */
function dateWord(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(y, m - 1, d), sameYear = y === new Date().getFullYear();
  if (new Date(y, m, 0).getDate() === d) return t(sameYear ? "goals.monthEnd" : "goals.monthEndYear", { m, y, month: date.toLocaleDateString(intlLocale(), { month: "long" }) });
  return date.toLocaleDateString(intlLocale(), sameYear ? { month: "long", day: "numeric" } : { year: "numeric", month: "long", day: "numeric" });
}
/** What the thing is for, in the user's sentence, with its deadline before it; nothing while they have not said. */
const objective = (goal: Pick<GoalSummary, "sentence" | "deadline">) => (goal.deadline && goal.sentence ? t("goals.objective", { date: dateWord(goal.deadline), sentence: goal.sentence }) : goal.sentence);

/** What the notes' page needs besides the notes themselves, when it is shown inside a thing's folder. */
interface NotesProps {
  todos?: ReadonlyArray<{ source?: { kind: string; ref: string } }>;
  savedLinks?: readonly PickLink[];
  runs?: readonly Run[];
  receipts?: Readonly<Record<string, readonly CoreEvent[]>>;
  proposals?: readonly Proposal[];
  /** The bar under the page (docs/design/workbench.md §16.6; D1): a folder's pages ask Zirma as the notes' pages do. */
  line?: PageLine;
}

export function Goals({ snapshot, notes, things, modules, areas, item, go, side, bar, talk, conversations, ...forNotes }: {
  snapshot: GoalsSnapshot | undefined;
  notes: NotesSnapshot | undefined;
  /** Which pages of the notes are long-term things' (modules.ts `thingPages`): the covers among them are not listed. */
  things: ThingPages;
  /** Every module's snapshot and the user's areas, for the components on a bench (note/widgets/world.ts). */
  modules: Readonly<Record<string, unknown>>;
  areas: readonly Area[];
  item: string | null;
  go(page: string, item?: string): void;
  side: HTMLElement | null;
  /** The top bar's part that is the page's (PageProps.bar): an open folder's tabs go there. */
  bar: PageBar | null;
  /** What a conversation on a folder's desk or overview is drawn with (PageProps.chat). */
  talk: DeskTalk;
  /** Every conversation: a desk names its own by its title. */
  conversations?: readonly Conversation[];
} & NotesProps) {
  const goals = useMemo(() => snapshot?.goals ?? [], [snapshot?.goals]);
  const where = thingPlace(item);
  /** A phone has no desk (workbench.md §16.9): a folder there is its pages and its cover, one at a time. */
  const phone = useMedia(PHONE);
  /** Folders made here a moment ago: each counts as there until the list from the home node has it. */
  const made = useRef(new Map<string, number>());
  /** What each closed folder says of when it was last worked in, as last read: kept while a folder is open, so that
   * the folders are whole the moment it is left. */
  const [lines, setLines] = useState<Record<string, GoalShelfLine>>({});
  const world = useMemo<WidgetWorld>(() => ({ pages: notes?.pages ?? [], modules, areas, open: (id) => go("note.list", id) }), [notes?.pages, modules, areas, go]);
  const listed = where.goal ? goals.find((goal) => goal.id === where.goal) : undefined;
  const there = !!where.goal && (!!listed || !snapshot || Date.now() - (made.current.get(where.goal) ?? 0) < 5000);
  // An address that names a thing no longer there shows the folders, so it becomes the folders' own address: by the
  // address the whole window is theirs (page.tsx `whole`).
  const gone = !!where.goal && !there;
  useEffect(() => { if (gone) go(PAGE); }, [gone, go]);
  return (
    <WidgetWorldContext value={world}>
      {there && where.goal
        ? <Folder key={where.goal} id={where.goal} where={where} listed={listed} notes={notes} things={things} templates={snapshot?.templates} side={side} bar={bar} go={go} phone={phone} talk={talk} conversations={conversations} {...forNotes} />
        : <Shelf goals={goals} templates={snapshot?.templates} notes={notes} covers={things.covers} lines={lines} onLines={setLines} fresh={where.fresh} go={go} side={phone ? null : side} onMade={(id) => made.current.set(id, Date.now())} />}
    </WidgetWorldContext>
  );
}

/* ── Into a folder and back out ── */

const still = matchMedia("(prefers-reduced-motion: reduce)");

/** Waits until something matching is on the page, for `ms` at most. */
const drawn = (selector: string, ms: number) => new Promise<void>((resolve) => {
  if (document.querySelector(selector)) { resolve(); return; }
  const done = () => { watcher.disconnect(); clearTimeout(timer); resolve(); };
  const watcher = new MutationObserver(() => { if (document.querySelector(selector)) done(); });
  const timer = setTimeout(done, ms);
  watcher.observe(document.body, { childList: true, subtree: true });
});

/** How long a folder is given to open and let its paper out, before the paper starts to grow (goals.css: its
 * transition is 240ms on an ease that is nearly there by now). */
const OUT_MS = 130;
/** One such movement at a time. */
let under = false;

/** Going into a folder and coming back out of it is one movement (goals.css "Into a folder"). Opening: the folder
 * drawn for `id` leans open and a sheet comes up out of it, then that sheet grows into the workbench. Closing: the
 * workbench shrinks back to the sheet held out of its folder, which then drops in, out of sight, while the folder shuts. `change` is the going
 * itself. With no folder for `id` on the page (one just made) the workbench only comes into view. Without view
 * transitions, with reduced motion, with the window out of view or with one such movement under way, it just goes. */
function moving(way: "open" | "close", id: string, change: () => void): void {
  const root = document.documentElement;
  if (typeof document.startViewTransition !== "function" || still.matches || document.visibilityState !== "visible" || under) { change(); return; }
  under = true;
  const find = () => document.querySelector<HTMLElement>(`.gl-folder[data-id="${CSS.escape(id)}"]`);
  let folder: HTMLElement | null = null;
  // Both marks go at once: the folder, no longer held open, shuts on its own transition.
  const done = () => { delete root.dataset.folder; if (folder) delete folder.dataset.moving; under = false; };
  const go = () => {
    root.dataset.folder = way;
    document.startViewTransition(async () => {
      flushSync(change);
      // Opening waits a moment for what the folder opens on to be read (its overview's cards; without a desk, its
      // cover; a page of it, from the sidebar, on its desk), so that what grows out of the folder is that itself.
      if (way === "open") await drawn(".ov-cards .bw, .ov-nocover, .dk-sheet .nt-doc, .gl-bench .bw, .gl-empty", 500);
      else { folder = find(); if (folder) folder.dataset.moving = ""; }
    }).finished.then(done, done);
  };
  if (way === "open") folder = find();
  if (way === "open" && folder) { folder.dataset.moving = ""; setTimeout(go, OUT_MS); } else go();
}

/* ── The folders ── */

/** When a closed folder was last worked in, by the day as Recent says days: the day of the week, the date. */
function lastWord(mtime: number): string {
  const { day, at } = dayOf(mtime);
  return day === "today" ? t("shelf.lastToday") : t("shelf.last", { day: at });
}

/** A thing, closed: a folder in its colour and nothing else of its own to look at. A board with a blank tab at its
 * left end, and a front that leans a little toward the reader, so it is the wider; on the front, at the foot, its
 * name and how many pages are in it (`pages`; not said until the notes are read), and a tick when it is finished.
 * No paper shows in it: a sheet lies behind the front, comes up a little under the pointer, and is what grows into
 * the workbench when the folder is opened (`moving`). Its whole name, what it is for and when it was last worked in
 * are said when the pointer rests on it. Pressed and dragged, it moves among the others of its row (`sort`). */
function FolderCard({ goal, line, pages, nth, sort, onOpen }: { goal: GoalSummary; line: GoalShelfLine | undefined; pages: number | undefined; nth: number; sort: Reorder; onOpen(): void }) {
  // The name first: on the folder a long one is cut short, and nowhere else on this screen says it whole.
  const said = [
    goal.name,
    goal.sentence,
    [
      goal.state === "done" ? t("shelf.state.done") : null,
      line?.last ? lastWord(line.last) : null,
      goal.deadline && goal.state !== "done" ? t("shelf.by", { date: dateWord(goal.deadline) }) : null,
    ].filter((part): part is string => !!part).join(" · "),
  ].filter(Boolean).join("\n");
  return (
    <button type="button" className="gl-folder" data-k={goal.hue} data-state={goal.state} data-id={goal.id} style={{ "--i": nth } as CSSProperties} title={said}
      onPointerDown={(event) => sort.press(event, goal.id)} onClick={() => { if (!sort.dragged()) onOpen(); }}>
      <span className="gl-f-back" aria-hidden="true" />
      <span className="gl-f-tab" aria-hidden="true" />
      <span className="gl-f-sheet" aria-hidden="true" />
      {/* The front leans, the words on it do not: they are set over it, so they stay sharp. */}
      <span className="gl-f-face">
        <span className="gl-f-front" aria-hidden="true" />
        <span className="gl-f-label">
          <b className="gl-folder-name">{goal.name}</b>
          {pages !== undefined && <small className="gl-folder-sub">{t("shelf.pages", { n: pages })}</small>}
          {goal.state === "done" && <Icon name="check" />}
        </span>
      </span>
    </button>
  );
}

/** The folders have been in view since the app was opened: their papers settle in the first time only. */
let seen = false;

function Shelf({ goals, templates, notes, covers, lines, onLines, fresh, go, side, onMade }: {
  goals: readonly GoalSummary[]; templates: GoalTemplates | undefined; notes: NotesSnapshot | undefined;
  /** The things' workbenches, which are pages of the notes but are not counted among a folder's pages. */
  covers: ReadonlySet<string>;
  lines: Readonly<Record<string, GoalShelfLine>>; onLines(lines: Record<string, GoalShelfLine>): void;
  /** The card for a new folder is open. */
  fresh: boolean;
  go(page: string, item?: string): void; onMade(id: string): void;
  /** Where the goals' sidebar is drawn; none on a phone. */
  side: HTMLElement | null;
}) {
  const api = useClient();
  const op = useOp();
  const tell = useTell();
  /** The folders come into view on their own (not out of an open folder), for the first time since the app was
   * opened: their papers settle in. Seen every time the page is come to, it would only be in the way. */
  const [arriving] = useState(() => !seen && !document.documentElement.dataset.folder);
  useEffect(() => { seen = true; }, []);
  /** The order the user just dragged the folders into, until the home node's list says the same. */
  const [placed, setPlaced] = useState<readonly string[] | null>(null);
  /** The name typed in the sidebar for a new thing, which the card for it starts with; the templates' card. */
  const [named, setNamed] = useState("");
  const [tpls, setTpls] = useState(false);
  // When each closed folder was last worked in comes from its own pages: read when the folders come into view, and
  // again when a page of one of the things changes. Not read, they only do not say it.
  const changed = useMemo(() => {
    const folders = goals.map((goal) => `${goal.folder}/`);
    let last = 0;
    for (const page of notes?.pages ?? []) if (page.mtime > last && folders.some((folder) => page.id.startsWith(folder))) last = page.mtime;
    return `${goals.map((goal) => goal.id).join(",")}:${last}`;
  }, [goals, notes?.pages]);
  /** The pages lately written in, for the sidebar's 「最近」; undefined until read. */
  const [recent, setRecent] = useState<readonly GoalRecent[] | undefined>(undefined);
  useEffect(() => {
    // Read again when a thing's pages change, which `changed` says.
    void changed;
    let live = true;
    void quietly(api.query<Record<string, GoalShelfLine>>("goal.shelf", {}).then((found) => { if (live) onLines(found); }), "refresh");
    void quietly(api.query<GoalRecent[]>("goal.recent", {}).then((found) => { if (live) setRecent(found); }), "refresh");
    return () => { live = false; };
  }, [api, changed, onLines]);
  // A folder opens on its overview, every time (workbench.md §16.17); its desk is as it was left.
  const open = (id: string) => moving("open", id, () => go(PAGE, id));
  /** A page of a thing, from the sidebar: its folder opens on its desk, with that page in the middle. */
  const openPage = (id: string, page: string) => moving("open", id, () => {
    const goal = goals.find((one) => one.id === id);
    if (goal) go(PAGE, deskItem(goal, page));
  });
  /** How many pages are in each thing's folder, as its own list of them counts: the workbench is not one. */
  const counts = useMemo(() => {
    const found = new Map<string, number>();
    if (!notes) return found;
    for (const goal of goals) {
      const within = `${goal.folder}/`;
      found.set(goal.id, notes.pages.reduce((n, page) => (page.id.startsWith(within) && !covers.has(page.id) ? n + 1 : n), 0));
    }
    return found;
  }, [goals, notes, covers]);

  const listed = goals.map((goal) => goal.id).join(",");
  useEffect(() => { if (placed && placed.join(",") === listed) setPlaced(null); }, [placed, listed]);
  const inOrder = useMemo(() => (placed ? [...goals].sort((a, b) => placed.indexOf(a.id) - placed.indexOf(b.id)) : goals), [goals, placed]);
  const active = inOrder.filter((goal) => goal.state === "active"), resting = inOrder.filter((goal) => goal.state !== "active");
  /** A row dragged into a new order: drawn at once, then kept by the home node. Not kept, the folders go back. */
  const place = (ids: readonly string[]) => {
    flushSync(() => setPlaced(ids));
    op("goal.place", { ids: [...ids] }).then((answer) => { if (answer.error) { setPlaced(null); tell.failed(refusal(answer)); } }, (error: unknown) => { setPlaced(null); tell.failed(error); });
  };
  const upper = useReorder(active.map((goal) => goal.id), (ids) => place([...ids, ...resting.map((goal) => goal.id)]));
  const lower = useReorder(resting.map((goal) => goal.id), (ids) => place([...active.map((goal) => goal.id), ...ids]));
  return (
    <section className="goals" aria-label={t("page.goals")}>
      <div className="gl-main">
        <div className="gl-scroll">
          <div className="gl-col gl-wide gl-shelf">
            {!goals.length && <p className="gl-hint">{t("shelf.empty")}</p>}
            <div className="gl-folders" ref={upper.row} data-arriving={arriving ? "" : undefined}>
              {active.map((goal, nth) => <FolderCard key={goal.id} goal={goal} line={lines[goal.id]} pages={counts.get(goal.id)} nth={nth} sort={upper} onOpen={() => open(goal.id)} />)}
              <button type="button" className="gl-folder-new" onClick={() => go(PAGE, "new")} title={t("shelf.newThing")}><Icon name="plus" /><span>{t("shelf.new")}</span></button>
            </div>
            {resting.length > 0 && (
              <>
                <h3 className="gl-shelf-h">{t("shelf.resting")}</h3>
                <div className="gl-folders" data-resting="" ref={lower.row} data-arriving={arriving ? "" : undefined}>
                  {resting.map((goal, nth) => <FolderCard key={goal.id} goal={goal} line={lines[goal.id]} pages={counts.get(goal.id)} nth={active.length + 1 + nth} sort={lower} onOpen={() => open(goal.id)} />)}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      {fresh && <NewCard templates={templates} name={named} onClose={() => go(PAGE)} onMade={(id) => { onMade(id); open(id); }} />}
      {tpls && <TemplatesCard templates={templates} onClose={() => setTpls(false)} />}
      {side && createPortal(
        <ShelfSide goals={inOrder} pages={notes?.pages ?? []} covers={covers} recent={recent} templates={templates} onThing={open} onPage={openPage}
          onNew={(name) => { setNamed(name ?? ""); go(PAGE, "new"); }} onTemplates={() => setTpls(true)} />,
        side,
      )}
    </section>
  );
}

/** A new folder: its name, and the template it starts from (docs/design/workbench.md §7). The templates are the
 * user's: one can be deleted here, and the first ones brought back. */
function NewCard({ templates, name: given, onClose, onMade }: {
  templates: GoalTemplates | undefined;
  /** What the name starts as: typed in the sidebar's search, or nothing. */
  name: string;
  onClose(): void; onMade(id: string): void;
}) {
  const op = useOp();
  const tell = useTell();
  const list = templates?.list ?? [];
  const [name, setName] = useState(given);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The one picked, while it is still there; else the first.
  const chosen = list.find((one) => one.id === picked) ?? list[0] ?? null;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const named = name.trim();
    if (!named || busy) return;
    setBusy(true);
    try {
      const made = await op("goal.create", { name: named, ...(chosen ? { template: chosen.id } : {}) });
      if (made.id) onMade(made.id); else tell.failed(refusal(made));
    } catch (error) { tell.failed(error); } finally { setBusy(false); }
  };
  const set = useSetTemplates(templates);
  return (
    <Pop onClose={onClose}>
      <form className="ev-edit gl-card" data-k="violet" onSubmit={(event) => void submit(event)} aria-label={t("shelf.newThing")}>
        <p className="gl-card-title">{t("shelf.newThing")}</p>
        <label className="gl-field">
          <span>{t("goals.card.name")}</span>
          <input autoFocus value={name} maxLength={120} placeholder={t("shelf.new.nameHint")} onChange={(event) => setName(event.target.value)} />
        </label>
        <div className="gl-field">
          <span>{t("shelf.new.from")}</span>
          {list.length > 0 ? (
            <div className="gl-tpls" role="radiogroup" aria-label={t("shelf.new.from")}>
              {list.map((one) => (
                <div key={one.id} className="gl-tpl" data-picked={one.id === chosen?.id || undefined}>
                  <button type="button" className="gl-tpl-pick" role="radio" aria-checked={one.id === chosen?.id} onClick={() => setPicked(one.id)}>
                    <b>{one.name}</b><small>{shapeOf(one)}</small>
                  </button>
                  <button type="button" className="nt-ib" onClick={() => void set(list.filter((other) => other.id !== one.id), t("shelf.tpl.removed", { name: one.name }))}
                    aria-label={t("shelf.tpl.remove", { name: one.name })} title={t("shelf.tpl.remove", { name: one.name })}><Icon name="close" /></button>
                </div>
              ))}
            </div>
          ) : <p className="gl-hint">{t("shelf.new.none")}</p>}
        </div>
        <div className="gl-foot">
          {templates?.custom && <button type="button" className="link gl-remove" onClick={() => void set(null, t("shelf.tpl.restored"))}>{t("shelf.tpl.restore")}</button>}
          <span className="gl-grow" />
          <button type="button" className="nt-btn" onClick={onClose}>{t("common.cancel")}</button>
          <button type="submit" className="nt-btn nt-pri" disabled={busy || !name.trim()}>{t("shelf.new.go")}</button>
        </div>
      </form>
    </Pop>
  );
}

/* ── An open folder ── */

function Folder({ id, where, listed, notes, things, templates, side, bar, go, phone, talk, conversations, ...forNotes }: {
  id: string; where: ThingPlace;
  /** The thing as the home node lists it; undefined for the moment after it was made here. */
  listed: GoalSummary | undefined;
  notes: NotesSnapshot | undefined; things: ThingPages; templates: GoalTemplates | undefined;
  side: HTMLElement | null; bar: PageBar | null; go(page: string, item?: string): void;
  phone: boolean; talk: DeskTalk; conversations?: readonly Conversation[];
} & NotesProps) {
  const covers = things.covers;
  const api = useClient();
  const op = useOp();
  const tell = useTell();
  const act = useAct();
  const [detail, setDetail] = useState<GoalDetail | null>(null);
  /** Why the thing could not be read, while there is none to show (errors.md §4.4). */
  const [readFailed, setReadFailed] = useState<unknown>(null);
  const [tick, setTick] = useState(0);
  const [card, setCard] = useState(false);
  /** Beside the way back in the folder's head: where the overview puts what is done to the cover (Cover.tsx). */
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  // The thing as its files say it now; read again when the list says something about it changed.
  const stamp = JSON.stringify(listed ?? null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when what the list says of it changes (`stamp`), or after a change made here (`tick`)
  useEffect(() => {
    let alive = true;
    api.query<GoalDetail & { error?: string }>("goal.detail", { id }).then((found) => {
      if (!alive) return;
      setReadFailed(null);
      // Gone (deleted elsewhere): back to the folders, which no longer have it.
      if (found.error) { setDetail(null); go(PAGE); } else setDetail(found);
    }, (error: unknown) => { if (alive) setReadFailed(error); });
    return () => { alive = false; };
  }, [api, id, stamp, tick]);

  const goal = detail?.id === id ? detail : null;
  const shown: GoalSummary | null = goal ?? listed ?? null;
  /** 「让 Zirma 看这个网站」 on a web page of the desk: the sites it may read here, kept in the goal's file (D4). */
  const setReads = useCallback((reads: string[]) => void act(async () => {
    const answer = await op("goal.update", { id, reads });
    if (answer.error) tell.failed(refusal(answer)); else reload();
  })(), [act, op, id, tell, reload]);
  // An older address named the big picture or the plan: each is a page of the folder now.
  const old = where.old, oldPage = old && goal ? goal.pages[old] : undefined;
  useEffect(() => {
    if (!old || !goal) return;
    go(PAGE, oldPage ? `${id}/p/${oldPage.slice(goal.pages.folder.length + 1)}` : id);
  }, [old, oldPage, goal, id, go]);

  // The thing's id alone opens it (docs/design/desk.md §4.1 7): at its overview once its big picture and its method
  // both have words, at its main thread before. The address is replaced, so ‹ does not come back to it. A thing that
  // could not be read opens on its overview, which says so and offers to try again. A phone has neither (§10): the
  // folder shows there as before.
  const landTo = !where.land || phone ? null : goal ? (goal.written.picture && goal.written.route ? "o" : "m") : readFailed ? "o" : null;
  useEffect(() => { if (landTo) go(PAGE, `${id}/${landTo}`); }, [landTo, id, go]);

  // The notes' page, inside this folder, goes "to Recent" when it leaves a page: here that is the workbench.
  const within = useCallback((page: string, item?: string) => { if (page === "note.list" && !item) go(PAGE, id); else go(page, item); }, [go, id]);
  const linked = (target: string): NotePage | undefined => {
    const name = target.toLowerCase().replace(/\.md$/, "");
    return (notes?.pages ?? []).find((one) => one.id.toLowerCase() === name || one.title.toLowerCase() === name);
  };

  if (!shown) {
    return <section className="goals" aria-label={t("page.goals")}><div className="gl-main"><div className="gl-scroll">{readFailed ? <div className="gl-col"><ReadFailed error={readFailed} retry={reload} /></div> : null}</div></div></section>;
  }
  const line = objective(shown);
  // Above the side's search: the way back to the folders, then whose folder it is, its name after a small folder in
  // its colour (§16.17 「侧栏」); pressed, the name opens the thing's card. Across from the way back, on the overview: what is done to the
  // cover less often (原文, its history, 存成模板).
  const head: ReactNode = (
    <div className="gl-fhead" data-k={shown.hue}>
      <div className="gl-fhead-row">
        <button type="button" className="gl-fback" onClick={() => moving("close", id, () => go(PAGE))}><Icon name="back" /><span>{t("shelf.all")}</span></button>
        <span className="gl-fhead-tools" ref={setTools} />
      </div>
      <button type="button" className="gl-fname" onClick={() => setCard(true)} disabled={!goal} title={t("goals.obj.title")}>
        <Icon name="folder" /><b>{shown.name}</b>
      </button>
    </div>
  );
  /** When the cover's file last changed, as the notes' page list has it. */
  const coverAt = goal ? (notes?.pages ?? []).find((one) => one.id === goal.pages.bench)?.mtime : undefined;
  /** The thing's workbench by itself, where there is no desk (a phone): no side stands beside it, so the thing's own
   * line is over it. */
  const cover: ReactNode = goal
    ? <Cover key={goal.id} goal={goal} templates={templates} mtime={coverAt} linked={linked} onPage={(page) => go("note.list", page)} onMade={reload}
      top={(
        <button type="button" className="gl-objb" data-k={shown.hue} onClick={() => setCard(true)} disabled={!goal} title={t("goals.obj.title")}>
          <b>{shown.name}</b>{line ? <span>{line}</span> : <span className="gl-obj-none">{t("goals.obj.none")}</span>}
        </button>
      )} />
    : readFailed ? <div className="gl-col"><ReadFailed error={readFailed} retry={reload} /></div> : null;
  return (
    <>
      {phone
        ? <Notes snapshot={notes} item={where.page ? `${shown.folder}/${where.page}` : null} go={within} side={side} covers={covers}
          scope={{ root: shown.folder, name: shown.name, head, home: cover }} {...forNotes} />
        : <OpenDesk thing={shown} goal={goal} reload={reload} sentence={line} where={where} notes={notes} covers={covers} hidden={things.hidden} side={side} bar={bar} go={go} head={head} forNotes={forNotes} talk={talk} conversations={conversations}
          reads={goal?.reads ?? null} setReads={setReads}
          cards={(hands) => <CoverCards key={id} goal={goal} readFailed={readFailed} reload={reload} templates={templates} mtime={coverAt} linked={linked} tools={tools} {...hands} />} />}
      {card && goal && (
        <GoalCard goal={goal} onClose={() => setCard(false)} onSaved={reload} onFailed={(error) => tell.failed(error)}
          onRemoved={(entry) => {
            setCard(false);
            const name = goal.name;
            go(PAGE);
            tell.say({ text: t("goals.removed", { name }), undo: entry ? () => void act(async () => { const back = await op("goal.restore", { entry }); if (back.error) tell.failed(refusal(back)); else go(PAGE, id); })() : undefined });
          }} />
      )}
    </>
  );
}

const PACES = [1, 2, 3, 4, 5, 6, 7];
const AHEAD = [3, 6, 12] as const;

/** The thing's card: what the user wants to reach and why, in their words; a deadline and a pace if they want them;
 * where its folder stands on the shelf, its colour and its name. Every field is theirs: Zirma writes none of them. */
function GoalCard({ goal, onClose, onSaved, onRemoved, onFailed }: { goal: GoalDetail; onClose(): void; onSaved(): void; onRemoved(entry: string | null): void; onFailed(error: unknown): void }) {
  const op = useOp();
  const [sentence, setSentence] = useState(goal.sentence);
  const [why, setWhy] = useState(goal.why);
  const [deadline, setDeadline] = useState<string | null>(goal.deadline);
  const [pace, setPace] = useState<number | null>(goal.pace);
  const [name, setName] = useState(goal.name);
  const [state, setState] = useState<GoalState>(goal.state);
  const [hue, setHue] = useState<GoalHue>(goal.hue);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !name.trim()) return;
    const patch = {
      ...(sentence.trim() !== goal.sentence ? { sentence: sentence.trim() } : {}),
      ...(why.trim() !== goal.why ? { why: why.trim() } : {}),
      ...(deadline !== goal.deadline ? { deadline } : {}),
      ...(pace !== goal.pace ? { pace } : {}),
      ...(state !== goal.state ? { state } : {}),
      ...(hue !== goal.hue ? { hue } : {}),
      ...(name.trim() !== goal.name ? { name: name.trim() } : {}),
    };
    if (!Object.keys(patch).length) { onClose(); return; }
    setBusy(true);
    try {
      const answer = await op("goal.update", { id: goal.id, ...patch });
      if (answer.error) onFailed(refusal(answer)); else { onSaved(); onClose(); }
    } catch (error) { onFailed(error); } finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true);
    try {
      const answer = await op("goal.remove", { id: goal.id });
      if (answer.error) onFailed(refusal(answer)); else onRemoved(answer.entry ?? null);
    } catch (error) { onFailed(error); } finally { setBusy(false); }
  };
  return (
    <Pop onClose={onClose}>
      <form className="ev-edit gl-card" data-k="violet" onSubmit={(event) => void submit(event)} aria-label={t("goals.card.label")}>
        <label className="gl-field">
          <span>{t("goals.card.goal")}</span>
          <textarea value={sentence} rows={2} maxLength={500} onChange={(event) => setSentence(event.target.value)} />
        </label>
        <label className="gl-field">
          <span>{t("goals.card.why")}</span>
          <textarea value={why} rows={3} maxLength={4000} placeholder={t("goals.card.whyHint")} onChange={(event) => setWhy(event.target.value)} />
        </label>
        <div className="gl-field">
          <span>{t("goals.card.deadline")}</span>
          <div className="gl-chips">
            {AHEAD.map((months) => (
              <button type="button" key={months} className="chip" aria-pressed={deadline === monthEnd(months)} onClick={() => setDeadline(monthEnd(months))}>{t(`goals.card.in${months}`)}</button>
            ))}
            <PickerPill type="date" icon="day" value={deadline ?? ""} empty={t("goals.card.pickDay")} text={deadline ? dateWord(deadline) : undefined} label={t("goals.card.deadline")}
              onChange={(value) => setDeadline(value || null)} />
          </div>
        </div>
        <div className="gl-field">
          <span>{t("goals.card.pace")}</span>
          <div className="gl-chips" role="group" aria-label={t("goals.card.pace")}>
            {PACES.map((n) => (
              <button type="button" key={n} className="chip gl-n" aria-pressed={pace === n} onClick={() => setPace(pace === n ? null : n)}>{n}</button>
            ))}
            <span className="gl-unit">{t("goals.card.paceUnit")}</span>
          </div>
        </div>
        <div className="gl-field">
          <span>{t("goals.card.state")}</span>
          <div className="gl-chips" role="group" aria-label={t("goals.card.state")}>
            {GOAL_STATES.map((one) => <button type="button" key={one} className="chip" aria-pressed={state === one} onClick={() => setState(one)}>{t(`shelf.state.${one}`)}</button>)}
          </div>
        </div>
        <div className="gl-field">
          <span>{t("auto.colour")}</span>
          <div className="gl-chips" role="group" aria-label={t("auto.colour")}>
            {GOAL_HUES.map((one) => <button type="button" key={one} className="gl-hue" data-k={one} aria-pressed={hue === one} onClick={() => setHue(one)} aria-label={t(`areas.k.${one}`)} title={t(`areas.k.${one}`)} />)}
          </div>
        </div>
        <label className="gl-field">
          <span>{t("goals.card.name")}</span>
          <input value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />
        </label>
        {removing ? (
          <div className="gl-foot" role="alert">
            <span className="gl-ask">{t("goals.card.removeAsk")}</span>
            <button type="button" className="nt-btn" onClick={() => setRemoving(false)}>{t("common.cancel")}</button>
            <button type="button" className="nt-btn gl-bad" disabled={busy} onClick={() => void remove()}>{t("goals.card.removeYes")}</button>
          </div>
        ) : (
          <div className="gl-foot">
            <button type="button" className="link gl-remove" onClick={() => setRemoving(true)}>{t("goals.card.remove")}</button>
            <span className="gl-grow" />
            <button type="button" className="nt-btn" onClick={onClose}>{t("common.cancel")}</button>
            <button type="submit" className="nt-btn nt-pri" disabled={busy || !name.trim()}>{t("goals.card.save")}</button>
          </div>
        )}
      </form>
    </Pop>
  );
}
