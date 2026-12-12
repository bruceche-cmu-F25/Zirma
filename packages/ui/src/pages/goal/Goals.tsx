/** The place for long-term things (docs/design/workbench.md §3; W2). With nothing named in the address it shows the
 * folders (the design calls this the shelf; the page itself has no name for it), on a desk that is the whole window
 * under the top bar, with no sidebar beside it (page.tsx `whole`): one for each thing, drawn as a folder in its
 * colour, its name and a quiet line on its front; the ones put down or finished on a lower row, smaller; last, 「新的」, which starts a folder from a
 * template (§7). A folder is dragged among the others of its row to where the user wants it, and stays there.
 *
 * A folder opens on its desk (§16.5; D2, OpenDesk.tsx): its own pages at the left, a row of what is out, and the work
 * in the middle, one page or two side by side; with nothing in the middle its workbench is laid out there, the
 * folder's cover (§4). It opens as it was left: the sheet that showed in the shut folder comes out and grows into the
 * desk, and goes back in when the folder is left. Everything in it is the notes' own page shown inside the one folder
 * (Notes' `scope` and `part`): the same tree, editor and history, nothing of them copied here. The cover is a page
 * of the notes whose components are laid out in three places; 「摆桌子」 rearranges them by hand (§4.3), 「原文」 shows
 * the page as the blocks it is, and any bench can be kept as a template. A phone has no desk (§16.9): there a folder
 * is its pages and its cover, one at a time, as the notes show a page on a phone.
 *
 * A thing is a folder of the notes and every page in it is the user's. Nothing here asks a model for anything; the
 * bar under the page does (page.tsx `ask`), and a folder's page is handed it as a page of the notes is. */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { CoreEvent, Proposal, Run } from "@zirma/protocol";
import { GOAL_HUES, GOAL_STATES, type GoalDetail, type GoalHue, type GoalOp, type GoalShelfLine, type GoalsSnapshot, type GoalState, type GoalSummary, type GoalTemplate, type GoalTemplates } from "@zirma/module-goals/types";
import { parsePage, widgetOf } from "@zirma/module-notes/markdown";
import type { HistoryEntry, NoteOp, NotePage, NotesSnapshot, PageDetail } from "@zirma/module-notes/types";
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
import { HistoryPanel, usePageHistory } from "../note/History.tsx";
import { NoteEditor, type EditorHandle, type SaveState } from "../note/NoteEditor.tsx";
import { Notes } from "../note/Notes.tsx";
import { dayOf, undoWhy } from "../note/notesModel.ts";
import type { PickLink } from "../note/pickLinks.ts";
import { widgetKind } from "../note/widgets/kinds.ts";
import { WidgetWorldContext, type WidgetWorld } from "../note/widgets/world.ts";
import { Icon } from "../../shell/icons.tsx";
import { Pop } from "../../shell/Pop.tsx";
import { ReadFailed } from "../../shell/ReadFailed.tsx";
import "../note/notes.css";
import "./goals.css";
import { useReorder, type Reorder } from "./reorder.ts";
import { OpenDesk } from "./OpenDesk.tsx";
import { keptInUse } from "./onDesk.ts";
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

export function Goals({ snapshot, notes, things, modules, areas, item, go, side, ...forNotes }: {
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
        ? <Folder key={where.goal} id={where.goal} where={where} listed={listed} notes={notes} things={things} templates={snapshot?.templates} side={side} go={go} phone={phone} {...forNotes} />
        : <Shelf goals={goals} templates={snapshot?.templates} notes={notes} covers={things.covers} lines={lines} onLines={setLines} fresh={where.fresh} go={go} phone={phone} onMade={(id) => made.current.set(id, Date.now())} />}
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
      // Opening waits a moment for what the folder opens on to be read (its workbench, or the page that was in use
      // when it was left), so that what grows out of the folder is the desk itself.
      if (way === "open") await drawn(".gl-bench .bw, .gl-empty, .dk-sheet .nt-doc", 500);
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

function Shelf({ goals, templates, notes, covers, lines, onLines, fresh, go, phone, onMade }: {
  goals: readonly GoalSummary[]; templates: GoalTemplates | undefined; notes: NotesSnapshot | undefined;
  /** The things' workbenches, which are pages of the notes but are not counted among a folder's pages. */
  covers: ReadonlySet<string>;
  lines: Readonly<Record<string, GoalShelfLine>>; onLines(lines: Record<string, GoalShelfLine>): void;
  /** The card for a new folder is open. */
  fresh: boolean;
  go(page: string, item?: string): void; onMade(id: string): void;
  /** No desk to open a folder on (a phone): it opens on its cover. */
  phone: boolean;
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
  // When each closed folder was last worked in comes from its own pages: read when the folders come into view, and
  // again when a page of one of the things changes. Not read, they only do not say it.
  const changed = useMemo(() => {
    const folders = goals.map((goal) => `${goal.folder}/`);
    let last = 0;
    for (const page of notes?.pages ?? []) if (page.mtime > last && folders.some((folder) => page.id.startsWith(folder))) last = page.mtime;
    return `${goals.map((goal) => goal.id).join(",")}:${last}`;
  }, [goals, notes?.pages]);
  useEffect(() => {
    // Read again when a thing's pages change, which `changed` says.
    void changed;
    let live = true;
    void quietly(api.query<Record<string, GoalShelfLine>>("goal.shelf", {}).then((found) => { if (live) onLines(found); }), "refresh");
    return () => { live = false; };
  }, [api, changed, onLines]);
  // A folder opens as it was left (workbench.md §16.5): with the page that was in use on its desk, else its workbench.
  const open = (id: string) => moving("open", id, () => {
    const goal = phone ? undefined : goals.find((one) => one.id === id);
    go(PAGE, goal ? deskItem(goal, keptInUse(id)) : id);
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
      {fresh && <NewCard templates={templates} onClose={() => go(PAGE)} onMade={(id) => { onMade(id); open(id); }} />}
    </section>
  );
}

/** What a template lays out, in a line: its components by name, then how many pages it starts with. */
function shapeOf(template: GoalTemplate): string {
  const kinds = parsePage(template.bench).blocks.flatMap((source) => { const widget = widgetOf(source.block); return widget ? [widget.kind] : []; });
  const names = kinds.map((kind) => { const known = widgetKind(kind); return known ? t(known.name) : kind; });
  return [...names, ...(template.pages.length ? [t("shelf.tpl.pages", { n: template.pages.length })] : [])].join(" · ");
}

/** A new folder: its name, and the template it starts from (docs/design/workbench.md §7). The templates are the
 * user's: one can be deleted here, and the first ones brought back. */
function NewCard({ templates, onClose, onMade }: { templates: GoalTemplates | undefined; onClose(): void; onMade(id: string): void }) {
  const op = useOp();
  const tell = useTell();
  const act = useAct();
  const list = templates?.list ?? [];
  const [name, setName] = useState("");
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
  /** The templates set to another list (null: the first ones again), said at the foot with the way back. */
  const set = act(async (next: readonly GoalTemplate[] | null, said: string) => {
    const was = templates?.custom ? list : null;
    await op("goal.templates_set", { list: next });
    tell.say({ text: said, undo: () => void act(() => op("goal.templates_set", { list: was }))() });
  });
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

function Folder({ id, where, listed, notes, things, templates, side, go, phone, ...forNotes }: {
  id: string; where: ThingPlace;
  /** The thing as the home node lists it; undefined for the moment after it was made here. */
  listed: GoalSummary | undefined;
  notes: NotesSnapshot | undefined; things: ThingPages; templates: GoalTemplates | undefined;
  side: HTMLElement | null; go(page: string, item?: string): void;
  phone: boolean;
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
  // An older address named the big picture or the plan: each is a page of the folder now.
  const old = where.old, oldPage = old && goal ? goal.pages[old] : undefined;
  useEffect(() => {
    if (!old || !goal) return;
    go(PAGE, oldPage ? `${id}/p/${oldPage.slice(goal.pages.folder.length + 1)}` : id);
  }, [old, oldPage, goal, id, go]);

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
  // Above the folder's pages: the way back to the folders, then whose folder it is and what it is for, each in its own
  // size (§16.5 「侧栏」). The name is written here and nowhere else on the desk; pressed, it opens the thing's card.
  const head: ReactNode = (
    <div className="gl-fhead" data-k={shown.hue}>
      <button type="button" className="gl-fback" onClick={() => moving("close", id, () => go(PAGE))}><Icon name="back" /><span>{t("shelf.all")}</span></button>
      <button type="button" className="gl-fname" onClick={() => setCard(true)} disabled={!goal} title={t("goals.obj.title")}>
        <Icon name="folder" /><b>{shown.name}</b>
        {line ? <span className="gl-fline">{line}</span> : <span className="gl-fline gl-obj-none">{t("goals.obj.none")}</span>}
      </button>
    </div>
  );
  /** The thing's workbench. On a phone, where no side stands beside it, the thing's own line is over it. */
  const bench = (onPage: (page: string) => void): ReactNode => (goal
    ? <Desk key={goal.id} goal={goal} templates={templates} mtime={(notes?.pages ?? []).find((one) => one.id === goal.pages.bench)?.mtime} linked={linked} onPage={onPage} onMade={reload}
      top={phone ? (
        <button type="button" className="gl-objb" data-k={shown.hue} onClick={() => setCard(true)} disabled={!goal} title={t("goals.obj.title")}>
          <b>{shown.name}</b>{line ? <span>{line}</span> : <span className="gl-obj-none">{t("goals.obj.none")}</span>}
        </button>
      ) : null} />
    : readFailed ? <div className="gl-col"><ReadFailed error={readFailed} retry={reload} /></div> : null);
  return (
    <>
      {phone
        ? <Notes snapshot={notes} item={where.page ? `${shown.folder}/${where.page}` : null} go={within} side={side} covers={covers}
          scope={{ root: shown.folder, name: shown.name, head, home: bench((page) => go("note.list", page)) }} {...forNotes} />
        : <OpenDesk thing={shown} where={where} notes={notes} covers={covers} hidden={things.hidden} side={side} go={go} head={head} bench={bench} forNotes={forNotes} />}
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

/** What is said above a page of the notes written here when a save did not go through: the file changed elsewhere
 * (the user chooses), or it was not saved. */
function SaveLines({ save, onTheirs }: { save: SaveState; onTheirs(current: { text: string; fp: string }): void }) {
  if (save.kind === "changed") {
    const current = save.current;
    return (
      <div className="nt-banner" role="alert">
        <span>{t("goals.edit.changed")}</span>
        {current && <button type="button" className="nt-btn" onClick={() => onTheirs(current)}>{t("goals.edit.theirs")}</button>}
      </div>
    );
  }
  return save.kind === "failed" || save.kind === "library" || save.kind === "unsaved" ? <p className="nt-banner" role="alert">{t("goals.edit.notSaved")}</p> : null;
}

/** A thing's workbench: its folder's cover (docs/design/workbench.md §4), the page 工作台 in the notes' own editor, its
 * components in three places. Over it: the thing's line (its card) and 「摆桌子」; behind ···, what is done less often:
 * 「原文」 (the same page as the blocks it is, to change by hand), its history and 「存成模板」. A folder with no cover
 * yet offers to set one up; nothing is written into the user's notes before they ask. */
function Desk({ goal, top, templates, mtime, linked, onPage, onMade }: {
  goal: GoalDetail;
  /** The thing's own line, at the left of the row over the bench; none where the folder's side says it (a desk). */
  top: ReactNode;
  templates: GoalTemplates | undefined;
  /** When the cover's file last changed, as the notes' page list has it. */
  mtime: number | undefined;
  linked(target: string): NotePage | undefined;
  onPage(id: string): void;
  /** The cover was just made: the goal is read again. */
  onMade(): void;
}) {
  const api = useClient();
  const op = useOp();
  const noteOp = useOpAnswer<NoteOp, { ok?: boolean; reason?: string }>();
  const tell = useTell();
  const act = useAct();
  const bench = goal.pages.bench;
  const [page, setPage] = useState<PageDetail | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [tries, setTries] = useState(0);
  const [save, setSave] = useState<SaveState>({ kind: "saved" });
  const [source, setSource] = useState(false);
  const [arranging, setArranging] = useState(false);
  const [keeping, setKeeping] = useState(false);
  const [busy, setBusy] = useState(false);
  // What is done to the bench less often sits behind ···, as a page's does on Notes.
  const [menu, setMenu] = useState(false);
  const menuAt = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (down: PointerEvent) => { if (!menuAt.current?.contains(down.target as Node)) setMenu(false); };
    const pressed = (press: KeyboardEvent) => { if (press.key === "Escape") setMenu(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", pressed);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", pressed); };
  }, [menu]);
  const editor = useRef<EditorHandle>(null);
  const loadedAt = useRef(0);
  const history = usePageHistory(bench, mtime);

  useEffect(() => {
    setPage(null);
    setFailed(null);
    if (!bench) return;
    let live = true;
    api.query<PageDetail & { error?: string }>("note.page", { id: bench }).then((found) => {
      if (!live) return;
      if (found.error) { setFailed(refusal(found)); return; }
      loadedAt.current = found.mtime;
      setPage(found);
    }, (error: unknown) => { if (live) setFailed(error); });
    return () => { live = false; };
  }, [api, bench, tries]);
  // Changed elsewhere (in the notes, by another device): taken in while nothing here is waiting to be saved.
  useEffect(() => {
    if (!bench || !page || mtime === undefined || mtime <= loadedAt.current) return;
    loadedAt.current = mtime;
    void quietly(api.query<PageDetail>("note.page", { id: bench }).then((found) => {
      if (found.fp === editor.current?.fp() || editor.current?.dirty()) return;
      editor.current?.load(found.text, found.fp);
    }), "refresh");
  }, [api, bench, page, mtime]);

  const make = act(async () => {
    setBusy(true);
    try {
      const made = await op("goal.page", { id: goal.id, which: "bench" });
      if (made.error) tell.failed(refusal(made)); else onMade();
    } finally { setBusy(false); }
  });
  /** A change in the cover's history taken back, or done again: the bench shows the page as it is after it. */
  const flip = act(async (entry: HistoryEntry) => {
    if (!bench) return;
    await editor.current?.flush();
    const answer = await noteOp("note.undo", { entry: entry.id, redo: entry.undone });
    if (answer.ok === false) tell.say({ text: t(undoWhy(answer.reason)) });
    const found = await api.query<PageDetail>("note.page", { id: bench });
    editor.current?.load(found.text, found.fp);
    loadedAt.current = found.mtime;
    history.refresh();
  });

  if (!bench) {
    return (
      <div className="gl-col">
        {top && <div className="gl-bench-top">{top}</div>}
        <div className="gl-empty">
          <p className="gl-empty-title">{t("bench.none")}</p>
          <p>{t("bench.noneHint")}</p>
          <button type="button" className="nt-btn nt-pri" disabled={busy} onClick={() => void make()}><Icon name="desk" />{t("bench.make")}</button>
        </div>
      </div>
    );
  }
  if (!page) return failed ? <div className="gl-col"><ReadFailed error={failed} retry={() => setTries((n) => n + 1)} /></div> : null;
  return (
    <div className="gl-col gl-bench" data-arranging={arranging || undefined}>
      <div className="gl-bench-top">
        {top ?? <span className="gl-grow" />}
        <span className="gl-saved" data-state={save.kind} role="status">{save.kind === "saving" ? t("goals.edit.saving") : ""}</span>
        <span className="gl-bench-tools">
          {arranging ? <button type="button" className="nt-btn nt-pri" onClick={() => setArranging(false)}><Icon name="check" />{t("bench.arrange.done")}</button> : (
            <>
              {source
                ? <button type="button" className="chip bench-as" aria-pressed="true" onClick={() => setSource(false)}><Icon name="code" />{t("bench.source")}</button>
                : <button type="button" className="chip bench-arrange" onClick={() => { history.close(); setArranging(true); }}><Icon name="grid" />{t("bench.arrange")}</button>}
              <span className="nt-menu-wrap" ref={menuAt}>
                <button type="button" className="nt-ib" onClick={() => setMenu((was) => !was)} aria-label={t("notes.more")} aria-expanded={menu}><Icon name="more" /></button>
                {menu && (
                  <div className="nt-menu" role="menu">
                    {!source && <button type="button" role="menuitem" className="bench-as" onClick={() => { setMenu(false); history.close(); setSource(true); }}>{t("bench.source")}</button>}
                    <button type="button" role="menuitem" onClick={() => { setMenu(false); history.toggle(); }}>{t("notes.history")}</button>
                    {!source && <button type="button" role="menuitem" onClick={() => { setMenu(false); setKeeping(true); }}>{t("bench.saveAs")}</button>}
                  </div>
                )}
              </span>
            </>
          )}
        </span>
      </div>
      <SaveLines save={save} onTheirs={(current) => { editor.current?.load(current.text, current.fp); setSave({ kind: "saved" }); }} />
      <NoteEditor key={`${page.library}:${page.id}`} detail={page} readOnly={false} mode={source ? "page" : "bench"} arranging={arranging} handle={editor} onState={setSave}
        onLink={(target) => { const to = linked(target); if (to) void editor.current?.flush().then(() => onPage(to.id)); }}
        exists={(target) => !!linked(target)} onError={(message) => tell.say({ text: message })} />
      {/* The page as it is written is one press away (「原文」); a tidying's original is not something a cover has. */}
      {history.open && <HistoryPanel history={history} onMarkdown={() => { history.close(); setSource(true); }} onOriginal={() => undefined} onFlip={(entry) => void flip(entry)} />}
      {keeping && <TemplateCard goal={goal} templates={templates} before={() => editor.current?.flush() ?? Promise.resolve()} onClose={() => setKeeping(false)} />}
    </div>
  );
}

/** 「存成模板」 (docs/design/workbench.md §7): this bench's arrangement kept under a name, without what is on it. One
 * of that name already is replaced, which is how a template is changed. */
function TemplateCard({ goal, templates, before, onClose }: {
  goal: GoalDetail; templates: GoalTemplates | undefined;
  /** What is not saved of the bench yet is, first: the home node reads the page as it is kept. */
  before(): Promise<void>;
  onClose(): void;
}) {
  const op = useOp();
  const tell = useTell();
  const [name, setName] = useState(goal.name);
  const [busy, setBusy] = useState(false);
  const named = name.trim();
  const replaces = (templates?.list ?? []).some((one) => one.name.toLowerCase() === named.toLowerCase());
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!named || busy) return;
    setBusy(true);
    try {
      await before();
      const answer = await op("goal.template_save", { id: goal.id, name: named });
      if (answer.error) { tell.failed(refusal(answer)); return; }
      tell.say({ text: t("bench.saveAs.done", { name: named }) });
      onClose();
    } catch (error) { tell.failed(error); } finally { setBusy(false); }
  };
  return (
    <Pop onClose={onClose}>
      <form className="ev-edit gl-card" data-k="violet" onSubmit={(event) => void submit(event)} aria-label={t("bench.saveAs")}>
        <p className="gl-card-title">{t("bench.saveAs")}</p>
        <label className="gl-field">
          <span>{t("bench.saveAs.name")}</span>
          <input autoFocus value={name} maxLength={40} onChange={(event) => setName(event.target.value)} onFocus={(event) => event.target.select()} />
        </label>
        <p className="gl-hint">{t(replaces ? "bench.saveAs.replaces" : "bench.saveAs.hint")}</p>
        <div className="gl-foot">
          <span className="gl-grow" />
          <button type="button" className="nt-btn" onClick={onClose}>{t("common.cancel")}</button>
          <button type="submit" className="nt-btn nt-pri" disabled={busy || !named}>{t("bench.saveAs.go")}</button>
        </div>
      </form>
    </Pop>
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
