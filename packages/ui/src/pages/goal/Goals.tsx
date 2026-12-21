/** A goal opens on its last live desk. Its Home remains directly accessible. The shelf
 * and the goal switcher share local desk IDs and the same originals as the editor.
 * Phones keep their cover and page list (desk.md §14). */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import type { Conversation, CoreEvent, Proposal, Run } from "@zirma/protocol";
import { GOAL_HUES, GOAL_STATES, type GoalDetail, type GoalHue, type GoalOp, type GoalShelfLine, type GoalsSnapshot, type GoalState, type GoalSummary, type GoalTemplates } from "@zirma/module-goals/types";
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
import { Cover } from "./Cover.tsx";
import { homePage } from "./Home.tsx";
import { Inside, type FolderActions } from "./Inside.tsx";
import type { DeskTalk } from "./TalkSheet.tsx";
import { Preview } from "./Preview.tsx";
import { activeRow, addDesk, deskScope, loadDesks, newId, saveDesks, type Desks } from "./desks.ts";
import { EMPTY, halfOf, inUse, intoUse, keepDesk, readDesk, replaceHalf, sidesOf, toBeside, type OnDesk, type Half } from "./onDesk.ts";
import { nameOf } from "./names.tsx";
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
  /** What a conversation on a folder's Desk or Home is drawn with (PageProps.chat). */
  talk: DeskTalk;
  /** Every conversation: a desk names its own by its title. */
  conversations?: readonly Conversation[];
} & NotesProps) {
  const goals = useMemo(() => snapshot?.goals ?? [], [snapshot?.goals]);
  const where = thingPlace(item);
  /** A phone has no desk (workbench.md §16.9): a folder there is its pages and its cover, one at a time. */
  const phone = useMedia(PHONE);
  /** What each closed folder says of when it was last worked in, as last read: kept while a folder is open, so that
   * the folders are whole the moment it is left. */
  const [lines, setLines] = useState<Record<string, GoalShelfLine>>({});
  const world = useMemo<WidgetWorld>(() => ({ pages: notes?.pages ?? [], modules, areas, open: (id) => go("note.list", id) }), [notes?.pages, modules, areas, go]);
  const actions = useRef<FolderActions | null>(null);
  const [finding, setFinding] = useState(false);
  useEffect(() => {
    if (phone) return;
    const key = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k" || event.isComposing) return;
      if (!finding && document.querySelector(".ev-pop")) return;
      event.preventDefault();
      event.stopPropagation();
      setFinding(value => !value);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [phone, finding]);
  const [peek, setPeek] = useState<{ goal: GoalSummary; key: string; book: Desks; layout: OnDesk; page: string } | null>(null);
  const leaving = (open: () => void) => {
    if (actions.current) actions.current.leave(open); else open();
  };
  const jump = (id: string, desk?: string | null, page?: string) => {
    setFinding(false);
    const goal = goals.find(one => one.id === id);
    if (!goal) return;
    if (page && where.goal === id && actions.current) { actions.current.preview(page); return; }
    const book = loadDesks(id);
    const key = desk === null ? null : desk ?? book.last;
    const layout = key ? readDesk(deskScope(id, key)) : EMPTY;
    if (page && key && inUse(layout) && !halfOf(layout, page)) {
      setPeek({ goal, book, layout, key, page });
      return;
    }
    const open = () => go(PAGE, key ? deskItem(goal, page ?? inUse(layout), key) : page ? deskItem(goal, page) : id);
    if (!where.goal) moving("open", id, open); else leaving(open);
  };
  const material = (id: string, page: string) => jump(id, undefined, page);
  // Looking up a page in a different folder must not displace either of its sheets.
  const external = () => {
    if (!peek || !notes?.pages.some(one => one.id === peek.page)) return null;
    const { goal, book, layout, key, page } = peek;
    const titleOf = (id: string) => nameOf(id, notes.pages.find(one => one.id === id), layout.web, () => t("desk.talk"));
    const place = (to: Half | "add" | "new") => leaving(() => {
      const target = to === "new" ? newId() : key;
      const next = to === "new" ? intoUse(EMPTY, page) : to === "add" ? toBeside(layout, page, true) : replaceHalf(layout, to, page);
      keepDesk(deskScope(goal.id, target), next);
      if (to === "new") saveDesks(goal.id, addDesk(book, target, titleOf(page)));
      setPeek(null);
      go(PAGE, deskItem(goal, page, target));
    });
    return <Preview desk={layout} target={page} name={goal.name + " · " + (activeRow(book, key)?.name || t("thing.desk"))}
      titleOf={titleOf} dismiss={() => setPeek(null)} place={place} />;
  };
  const listed = where.goal ? goals.find((goal) => goal.id === where.goal) : undefined;
  // An address that names a thing opens its folder even while the list here does not have it: the list catches up a
  // moment after a folder is made or brought back, here or elsewhere. The folder reads the thing itself, and only a
  // thing the home node no longer has turns the address into the folders' own (Folder).
  return (
    <WidgetWorldContext value={world}>
      {where.goal
        ? <Folder actions={actions} find={() => setFinding(true)} key={where.goal} id={where.goal} where={where} listed={listed} notes={notes} things={things} templates={snapshot?.templates} side={side} bar={bar} go={go} phone={phone} talk={talk} conversations={conversations} {...forNotes} />
        : <Shelf openPage={material} phone={phone} goals={goals} templates={snapshot?.templates} notes={notes} covers={things.covers} lines={lines} onLines={setLines} fresh={where.fresh} go={go} side={phone ? null : side} />}
      {external()}
      {finding && !phone && <Pop onClose={() => setFinding(false)}><div className="ev-edit gl-card gl-finder">
        <ShelfSide goals={goals} pages={notes?.pages ?? []} covers={things.covers} focus onThing={jump} onPage={material}
          onNew={() => { setFinding(false); leaving(() => go(PAGE, "new")); }} />
      </div></Pop>}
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

/** One such movement at a time. */
let under = false;

/** Going into a folder and coming back out of it is one movement (goals.css "Into a folder"). Opening: the sheet in
 * the folder drawn for `id` grows out of it into the inside at once, in one motion (it no longer waits for the front
 * to lean open first: that stop half way read as a stutter, the user 2026-12-16). Closing: the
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
      // Opening waits a moment for what the folder opens on to be read (its Home; without a desk, its
      // cover; a page of it, from the sidebar, on its desk), so that what grows out of the folder is that itself.
      if (way === "open") await drawn(".hm-in, .dk-sheet .nt-doc, .gl-bench .bw, .gl-empty", 500);
      else { folder = find(); if (folder) folder.dataset.moving = ""; }
    }).finished.then(done, done);
  };
  if (way === "open") folder = find();
  if (way === "open" && folder) folder.dataset.moving = "";
  go();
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
function FolderCard({ phone, notes, goal, line, pages, nth, sort, onOpen }: { phone: boolean; notes?: NotesSnapshot; goal: GoalSummary; line: GoalShelfLine | undefined; pages: number | undefined; nth: number; sort: Reorder; onOpen(key?: string | null): void }) {
  const [choosing, choose] = useState(false);
  const book = useMemo(() => phone ? null : loadDesks(goal.id), [goal.id, phone]);
  const last = book && activeRow(book, book.last);
  const rows = book?.rows.filter(row => !row.archived) ?? [];
  const materials = (key: string) => {
    const desk = readDesk(deskScope(goal.id, key));
    return sidesOf(desk).flatMap(one => one ? [nameOf(one.page, notes?.pages.find(page => page.id === one.page), desk.web, () => t("desk.talk"))] : []).join(" · ");
  };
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
    <div className="gl-tile">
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
          {last ? <small className="gl-folder-sub">{materials(last.id) || last.name || t("thing.desk")}</small> : pages !== undefined && <small className="gl-folder-sub">{t("shelf.pages", { n: pages })}</small>}
          {goal.state === "done" && <Icon name="check" />}
        </span>
      </span>
    </button>
    {last && <div className="gl-ways">
      {rows.length > 1 && <button type="button" title={t("desks.all")} onClick={() => choose(true)}>{rows.length}</button>}
      <button type="button" title={t("thing.home")} aria-label={t("thing.home")} onClick={() => onOpen(null)}><Icon name="home" /></button>
    </div>}
    {last?.next && <div className="gl-memo">{t("desks.next")} · {last.next}</div>}
    {choosing && <Pop onClose={() => choose(false)}><div className="ev-edit gl-card gl-options">
      <b>{goal.name}</b>
      {rows.map(row => <button type="button" key={row.id} onClick={() => { choose(false); onOpen(row.id); }}>{row.name || t("thing.desk")}<small>{materials(row.id)}</small></button>)}
    </div></Pop>}
    </div>
  );
}

/** The folders have been in view since the app was opened: their papers settle in the first time only. */
let seen = false;

function Shelf({ openPage, phone, goals, templates, notes, covers, lines, onLines, fresh, go, side }: {
  openPage(id: string, page: string): void;
  phone: boolean; goals: readonly GoalSummary[]; templates: GoalTemplates | undefined; notes: NotesSnapshot | undefined;
  /** The things' workbenches, which are pages of the notes but are not counted among a folder's pages. */
  covers: ReadonlySet<string>;
  lines: Readonly<Record<string, GoalShelfLine>>; onLines(lines: Record<string, GoalShelfLine>): void;
  /** The card for a new folder is open. */
  fresh: boolean;
  go(page: string, item?: string): void;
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
  useEffect(() => {
    // Read again when a thing's pages change, which `changed` says.
    void changed;
    let live = true;
    void quietly(api.query<Record<string, GoalShelfLine>>("goal.shelf", {}).then((found) => { if (live) onLines(found); }), "refresh");
    return () => { live = false; };
  }, [api, changed, onLines]);
  const open = (id: string, chosen?: string | null) => moving("open", id, () => {
    const goal = goals.find(one => one.id === id);
    const key = phone || chosen === null ? null : chosen ?? loadDesks(id).last;
    go(PAGE, goal && key ? deskItem(goal, inUse(readDesk(deskScope(id, key))), key) : id);
  });
  /** How many pages each thing has, as its Home's 「笔记」 counts them (`homePage`): not its cover, nor its goal's own file. */
  const counts = useMemo(() => {
    const found = new Map<string, number>();
    if (!notes) return found;
    for (const goal of goals) found.set(goal.id, notes.pages.reduce((n, page) => (homePage(page, goal, covers) ? n + 1 : n), 0));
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
              {active.map((goal, nth) => <FolderCard phone={phone} notes={notes} key={goal.id} goal={goal} line={lines[goal.id]} pages={counts.get(goal.id)} nth={nth} sort={upper} onOpen={key => open(goal.id, key)} />)}
              <button type="button" className="gl-folder-new" onClick={() => go(PAGE, "new")} title={t("shelf.newThing")}>
                <i className="gl-fn-tab" aria-hidden="true" /><span className="gl-fn-body"><Icon name="plus" /><span>{t("shelf.new")}</span></span>
              </button>
            </div>
            {resting.length > 0 && (
              <>
                <h3 className="gl-shelf-h">{t("shelf.resting")}</h3>
                <div className="gl-folders" data-resting="" ref={lower.row} data-arriving={arriving ? "" : undefined}>
                  {resting.map((goal, nth) => <FolderCard phone={phone} notes={notes} key={goal.id} goal={goal} line={lines[goal.id]} pages={counts.get(goal.id)} nth={active.length + 1 + nth} sort={lower} onOpen={key => open(goal.id, key)} />)}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      {fresh && <NewCard templates={templates} name={named} onTemplates={() => { go(PAGE); setTpls(true); }} onClose={() => go(PAGE)} onMade={open} />}
      {tpls && <TemplatesCard templates={templates} onClose={() => setTpls(false)} />}
      {side && createPortal(
        <ShelfSide goals={inOrder} pages={notes?.pages ?? []} covers={covers} onThing={open} onPage={openPage}
          onNew={(name) => { setNamed(name ?? ""); go(PAGE, "new"); }} />,
        side,
      )}
    </section>
  );
}

/** A new folder: its name, and the template it starts from (docs/design/workbench.md §7). The templates are the
 * user's: one can be deleted here, and the first ones brought back. */
function NewCard({ templates, name: given, onTemplates, onClose, onMade }: {
  templates: GoalTemplates | undefined;
  /** What the name starts as: typed in the sidebar's search, or nothing. */
  name: string;
  /** The templates' own card, to rename them (the folders' sidebar no longer has a row for them: the user, 2026-12-16). */
  onTemplates(): void;
  onClose(): void; onMade(id: string): void;
}) {
  const op = useOp();
  const tell = useTell();
  const list = templates?.list ?? [];
  const [name, setName] = useState(given);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The one picked, while it is still there; else one that starts with no pages, as a new thing starts empty (desk.md
  // v0.7 §3.3); else the first.
  const chosen = list.find((one) => one.id === picked) ?? list.find((one) => !one.pages.length) ?? list[0] ?? null;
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
          <div className="gl-field-head">
            <span>{t("shelf.new.from")}</span>
            {list.length > 0 && <button type="button" className="link" onClick={onTemplates}>{t("shelf.tpl.manage")}</button>}
          </div>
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

function Folder({ actions, find, id, where, listed, notes, things, templates, side, bar, go, phone, talk, conversations, ...given }: {
  actions: { current: FolderActions | null }; find(): void; id: string; where: ThingPlace;
  /** The thing as the home node lists it; undefined until the list here has it (a moment after it is made or brought
   * back, here or elsewhere), or once it is gone. */
  listed: GoalSummary | undefined;
  notes: NotesSnapshot | undefined; things: ThingPages; templates: GoalTemplates | undefined;
  side: HTMLElement | null; bar: PageBar | null; go(page: string, item?: string): void;
  phone: boolean; talk: DeskTalk; conversations?: readonly Conversation[];
} & NotesProps) {
  // A page in the folder shows the conversations put in it as their cards (notes-links-chats.md §4).
  const forNotes = { ...given, conversations };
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
      // Gone (deleted elsewhere, or never there): back to the folders, which do not have it.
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
  // its colour (§16.17 「侧栏」); the name opens the goal switcher. The same on the Home and the Desk: what is
  // done to the cover less often is on the Home's own head (Cover.tsx).
  const all = () => {
    const back = () => moving("close", id, () => go(PAGE));
    if (actions.current) actions.current.leave(back); else back();
  };
  const head: ReactNode = (
    <div className="gl-fhead" data-k={shown.hue}>
      <div className="gl-fhead-row">
        <button type="button" className="gl-fback" onClick={all}><Icon name="back" /><span>{t("shelf.all")}</span></button>
        <button type="button" className="nt-ib gl-settings" onClick={() => setCard(true)} disabled={!goal} aria-label={t("goals.obj.title")} title={t("goals.obj.title")}><Icon name="more" /></button>
      </div>
      <button type="button" className="gl-fname" onClick={find} title={t("shelf.find")}>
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
        : <Inside actions={actions} thing={shown} main={goal} reread={reload} sentence={line} problem={readFailed ? <ReadFailed error={readFailed} retry={reload} /> : null} where={where} notes={notes} covers={covers} hidden={things.hidden} side={side} bar={bar} go={go} head={head} forNotes={forNotes} talk={talk} conversations={conversations}
          reads={goal?.reads ?? null} setReads={setReads} />}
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
