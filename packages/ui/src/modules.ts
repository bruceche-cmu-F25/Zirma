/** The modules this UI knows how to draw, and what each hands devices: its snapshot (StateResponse.modules[id]) and
 * the operations a device may ask of it. The wire carries snapshots as `unknown`; this is the one place that says
 * which type each one is, so pages read them through `snapshotOf` instead of casting.
 *
 * Each module's own `types` entry defines both. The home node's tests check the operation lists against the modules
 * themselves (packages/server/test/module-types.test.ts); each module's `snapshot()` is declared with its type.
 */
import type { CalendarOp, CalendarSnapshot } from "@zirma/module-calendar/types";
import { MAIN_THREAD, type GoalOp, type GoalsSnapshot, type GoalSummary } from "@zirma/module-goals/types";
import type { LinkOp, LinksSnapshot } from "@zirma/module-links/types";
import type { MailOp, MailSnapshot } from "@zirma/module-mail/types";
import { isBenchName, type NoteOp, type NotesSnapshot } from "@zirma/module-notes/types";
import type { TodoOp, TodoSnapshot } from "@zirma/module-todo/types";

export interface ModuleSnapshots {
  todo: TodoSnapshot;
  calendar: CalendarSnapshot;
  mail: MailSnapshot;
  link: LinksSnapshot;
  note: NotesSnapshot;
  goal: GoalsSnapshot;
}
export type ModuleId = keyof ModuleSnapshots;

/** An operation a device may ask of a module (POST /api/ops/<name>). */
export type OpName = TodoOp | CalendarOp | MailOp | LinkOp | NoteOp | GoalOp;

/** A module's snapshot as the state holds it; undefined when this home node has no such module, or has not sent it. */
export function snapshotOf<K extends ModuleId>(state: { modules: Record<string, unknown> } | null | undefined, id: K): ModuleSnapshots[K] | undefined {
  return state?.modules[id] as ModuleSnapshots[K] | undefined;
}

/** Where the pages of long-term things are (docs/design/workbench.md §3; W2). Each goal keeps one folder of the
 * notes; its pages are reached from that thing's own place, so the Notes page leaves them out of its lists (the
 * tree, 「最近」, the pages under a page). The files stay where they are, ⌘K still finds them and links still lead to
 * them. This is the one place that says which pages those are. */
export interface ThingPages {
  /** What the Notes page does not list: each thing's folder and every page in it, and the category above them
   * (目标 / Goals) while nothing else is in it: a page the user keeps there themselves stays listed, under it. */
  hidden: ReadonlySet<string>;
  /** The covers among them: each folder's own (§4.1), and its workbenches' pages under it (docs/design/desk.md §17.7),
   * which no list of pages shows, a search included. A page of that name anywhere else, and a page the user keeps
   * under a cover, is a page like any other. */
  covers: ReadonlySet<string>;
}

export type AppState = { modules: Record<string, unknown> } | null | undefined;
const NO_PAGES: ReadonlySet<string> = new Set();
const NO_THINGS: ThingPages = { hidden: NO_PAGES, covers: NO_PAGES };
/** Read once for each pair of snapshots the home node sends: a page draws many times between two of them. */
const thingsOf = new WeakMap<object, { goals: object; things: ThingPages }>();

export function thingPages(state: AppState): ThingPages {
  const goals = snapshotOf(state, "goal"), notes = snapshotOf(state, "note");
  if (!goals?.goals.length || !notes) return NO_THINGS;
  const known = thingsOf.get(notes);
  if (known?.goals === goals) return known.things;
  const folders = goals.goals.map((goal) => goal.folder);
  const inside = (id: string) => folders.some((folder) => id === folder || id.startsWith(`${folder}/`));
  const hidden = new Set<string>(), covers = new Set<string>();
  for (const page of notes.pages) {
    if (!inside(page.id)) continue;
    hidden.add(page.id);
    if (page.parent !== null && folders.includes(page.parent) && isBenchName(page.title)) covers.add(page.id);
  }
  for (const goal of goals.goals) for (const bench of goal.benches) { hidden.add(bench.page); covers.add(bench.page); }
  // The category the folders are in is only their holder: hidden with them unless it is a page itself or holds
  // something that is not a thing's.
  for (const root of new Set(folders.flatMap((folder) => (folder.includes("/") ? [folder.slice(0, folder.lastIndexOf("/"))] : [])))) {
    const own = notes.pages.find((page) => page.id === root);
    if (own && !own.file && !notes.pages.some((page) => page.id.startsWith(`${root}/`) && !hidden.has(page.id))) hidden.add(root);
  }
  const things = { hidden, covers };
  thingsOf.set(notes, { goals, things });
  return things;
}

/** The covers alone, for what offers pages by name (the ask bar, ⌘K). */
export const coverPages = (state: AppState): ReadonlySet<string> => thingPages(state).covers;

/** The long-term thing a page of the notes is in, and the page's address in that thing's place (the goals page's
 * item: the thing alone for its folder or its cover, the desk for a workbench's own page, `<thing>/p/<the page within
 * the folder>` otherwise). Told by the folder alone, so a page made a moment ago, which no list has yet, is placed too. Null for a page of the notes' own.
 * `page` may end in `#<a to-do on the page>`, which the address keeps. */
export function thingOf(state: AppState, page: string): { id: string; name: string; item: string } | null {
  const hash = page.indexOf("#"), id = hash === -1 ? page : page.slice(0, hash);
  const goal = (snapshotOf(state, "goal")?.goals ?? []).find((one) => id === one.folder || id.startsWith(`${one.folder}/`));
  if (!goal) return null;
  const bench = goal.benches.find((one) => one.page === id);
  if (bench) return { id: goal.id, name: goal.name, item: deskItem(goal, null, bench.id) };
  const within = id.slice(goal.folder.length + 1);
  return { id: goal.id, name: goal.name, item: !within || isBenchName(within) ? goal.id : `${goal.id}/p/${within}${hash === -1 ? "" : page.slice(hash)}` };
}

/** The address of the folders put away (docs/design/desk.md §17.1). No thing's id is it. */
export const ARCHIVED = "archived";

/** Where an address of the goals page points: the folders (nothing named; `new`: with the card for a new folder
 * open; `archived`: those put away), or a thing: its overview (its id alone; docs/design/desk.md §17.2), or what is open in it: one of its pages
 * (`<id>/p/<the page within its folder>`, which may end in `#<a to-do on it>`), a page of the notes from outside its
 * folder (`<id>/n/<the page>`), a web page (`<id>/w/<its address>`), a conversation with Zirma (`<id>/t/<its id>`; its
 * main thread is `<id>/t/main`), one of its workbenches (`<id>/d/<its id>`, then which of its two is in use, written the
 * same way), or what was open last (`<id>/d`). An address from before the folders (`<id>/desk`, `/picture`, `/route`)
 * still names the thing: its overview, or the page of that kind once the folder is read. What `thingOf` and `deskItem`
 * write, read back. */
export interface ThingPlace {
  /** One of its workbenches (desk.md §17.4). */
  deskId?: string;
  /** The folders put away. */
  archived?: true;
  goal: string | null; fresh: boolean; page: string | null; note: string | null; old: "picture" | "route" | null;
  /** A web page in use, by the address it was opened at. */
  web?: string;
  /** A conversation with Zirma in use, as the desk names it (`talkThing`). */
  talk?: string;
  /** Something is open in it, or its workbench named: not its overview, which the thing's own id alone is. */
  desk: boolean;
}
export function thingPlace(item: string | null): ThingPlace {
  if (item === ARCHIVED) return { goal: null, fresh: false, archived: true, page: null, note: null, old: null, desk: false };
  if (!item || item === "new") return { goal: null, fresh: item === "new", page: null, note: null, old: null, desk: false };
  const cut = item.indexOf("/");
  const goal = cut === -1 ? item : item.slice(0, cut), rest = cut === -1 ? "" : item.slice(cut + 1);
  const desk = /^d\/([a-zA-Z0-9_-]+)(?:\/([pnwt]\/.+))?$/.exec(rest);
  if (desk) {
    const at = thingPlace(goal + "/" + (desk[2] ?? "d"));
    if (at.desk) return { ...at, deskId: desk[1] };
  }
  if (rest.startsWith("p/")) return { goal, fresh: false, page: rest.slice(2) || null, note: null, old: null, desk: true };
  if (rest.startsWith("n/")) return { goal, fresh: false, page: null, note: rest.slice(2) || null, old: null, desk: true };
  if (rest.startsWith("w/") && isWeb(rest.slice(2))) return { goal, fresh: false, page: null, note: null, old: null, web: rest.slice(2), desk: true };
  if (rest.startsWith("t/") && rest.length > 2) return { goal, fresh: false, page: null, note: null, old: null, talk: talkThing(rest.slice(2)), desk: true };
  if (rest === "d") return { goal, fresh: false, page: null, note: null, old: null, desk: true };
  return { goal, fresh: false, page: null, note: null, old: rest === "picture" || rest === "route" ? rest : null, desk: false };
}

/** A thing out on a desk that is a web page: its address, http or https. A conversation with Zirma is `talk:` and its
 * id (`talkThing`). Anything else out on a desk is a page of the notes, by its id, which never starts so. */
export const isWeb = (thing: string): boolean => /^https?:\/\//i.test(thing);
/** A conversation out on a desk (workbench.md §16.17 6), as the desk names it. */
export const talkThing = (conversationId: string): string => `talk:${conversationId}`;
export const isTalk = (thing: string): boolean => thing.startsWith("talk:") && thing.length > 5;
/** A thing's main thread, whichever conversation that is by then (desk.md §17.3): a page of its own in the thing's side. */
export const MAIN_TALK = talkThing(MAIN_THREAD);
/** The conversation a thing out on a desk is, if it is one. */
export const talkOf = (thing: string): string | null => (isTalk(thing) ? thing.slice(5) : null);

/** The address of what is open in a thing (null: what was open last, or a workbench as it stands): a page of its own
 * folder by its path within it, any other page by its whole path, a web page by its address, a conversation by its id.
 * The thing's own id is its overview. */
export function deskItem(goal: { id: string; folder: string }, page: string | null, deskId?: string): string {
  if (deskId) {
    const prefix = goal.id + "/d/" + deskId;
    if (!page || page === goal.folder) return prefix;
    return deskItem({ ...goal, id: prefix }, page);
  }
  if (!page || page === goal.folder) return `${goal.id}/d`;
  if (isWeb(page)) return `${goal.id}/w/${page}`;
  if (isTalk(page)) return `${goal.id}/t/${talkOf(page)}`;
  return page.startsWith(`${goal.folder}/`) ? `${goal.id}/p/${page.slice(goal.folder.length + 1)}` : `${goal.id}/n/${page}`;
}

/** The page of the notes an address says is in use, by its id and without the to-do it may point at; null when it names
 * none. */
export function deskPage(goal: { folder: string }, where: ThingPlace): string | null {
  const named = where.page ? `${goal.folder}/${where.page}` : where.note;
  if (!named) return null;
  const hash = named.indexOf("#");
  return hash === -1 ? named : named.slice(0, hash);
}

/** What a question at an address of the goals page is asked about (docs/design/desk.md §17.3): the goal, and a page of
 * the notes. That is the page in use, one of its folder's or one from outside it. On the overview and in the main thread
 * it is the cover (null while the folder has none), which makes the question the main thread's. With a web page or any
 * other conversation in use it is the goal's own file, so that what is asked there does not become the main thread; Zirma
 * learns about a web page from the Mac app's pane, not from here. A page made a moment ago, which no list has yet, is
 * named by its path. Null for the folders themselves and for a thing that is not there. */
export function thingAt(state: AppState, item: string | null): { goal: GoalSummary; page: { id: string; title: string } | null } | null {
  const where = thingPlace(item);
  const goal = where.goal ? (snapshotOf(state, "goal")?.goals ?? []).find((one) => one.id === where.goal) : undefined;
  if (!goal) return null;
  const pages = snapshotOf(state, "note")?.pages ?? [];
  const id = deskPage(goal, where);
  if (id) return { goal, page: { id, title: pages.find((one) => one.id === id)?.title ?? id.slice(id.lastIndexOf("/") + 1) } };
  if (where.web || (where.talk && where.talk !== MAIN_TALK)) return { goal, page: { id: goal.page, title: goal.name } };
  const cover = pages.find((one) => one.file && one.parent === goal.folder && isBenchName(one.title));
  return { goal, page: cover ? { id: cover.id, title: cover.title } : null };
}
