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

/** Where the pages of goals are (docs/design/desk.md §17.1). Each goal keeps one folder of the
 * notes; its pages are reached from that goal's own place, so the Notes page leaves them out of its lists (the
 * tree, 「最近」, the pages under a page). The files stay where they are, ⌘K still finds them and links still lead to
 * them. This is the one place that says which pages those are. */
export interface PagesOfGoals {
  /** What the Notes page does not list: each goal's folder and every page in it, and the category above them
   * (目标 / Goals) while nothing else is in it: a page the user keeps there themselves stays listed, under it. */
  hidden: ReadonlySet<string>;
  /** The covers among them: each folder's overview, and its workbenches' pages under it (docs/design/desk.md §17.7),
   * which no list of pages shows, a search included. A page of that name anywhere else, and a page the user keeps
   * under one, is a page like any other. (`covers` is the notes editor's name for them.) */
  covers: ReadonlySet<string>;
}

export type AppState = { modules: Record<string, unknown> } | null | undefined;
const NO_PAGES: ReadonlySet<string> = new Set();
const NO_GOAL_PAGES: PagesOfGoals = { hidden: NO_PAGES, covers: NO_PAGES };
/** Read once for each pair of snapshots the home node sends: a page draws many times between two of them. */
const readFor = new WeakMap<object, { goals: object; pages: PagesOfGoals }>();

export function pagesOfGoals(state: AppState): PagesOfGoals {
  const goals = snapshotOf(state, "goal"), notes = snapshotOf(state, "note");
  if (!goals?.goals.length || !notes) return NO_GOAL_PAGES;
  const known = readFor.get(notes);
  if (known?.goals === goals) return known.pages;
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
  // something that is not a goal's.
  for (const root of new Set(folders.flatMap((folder) => (folder.includes("/") ? [folder.slice(0, folder.lastIndexOf("/"))] : [])))) {
    const own = notes.pages.find((page) => page.id === root);
    if (own && !own.file && !notes.pages.some((page) => page.id.startsWith(`${root}/`) && !hidden.has(page.id))) hidden.add(root);
  }
  const pages = { hidden, covers };
  readFor.set(notes, { goals, pages });
  return pages;
}

/** The covers alone, for what offers pages by name (the ask bar, ⌘K). */
export const coverPages = (state: AppState): ReadonlySet<string> => pagesOfGoals(state).covers;

/** The goal a page of the notes is in, and the page's address in that goal's place (the goals page's item: the goal
 * alone for its folder or its overview, the workbench for a workbench's own page, `<goal>/p/<the page within the folder>`
 * otherwise). Told by the folder alone, so a page made a moment ago, which no list has yet, is placed too. Null for a
 * page of the notes' own. `page` may end in `#<a to-do on the page>`, which the address keeps. */
export function goalOf(state: AppState, page: string): { id: string; name: string; address: string } | null {
  const hash = page.indexOf("#"), id = hash === -1 ? page : page.slice(0, hash);
  const goal = (snapshotOf(state, "goal")?.goals ?? []).find((one) => id === one.folder || id.startsWith(`${one.folder}/`));
  if (!goal) return null;
  const bench = goal.benches.find((one) => one.page === id);
  if (bench) return { id: goal.id, name: goal.name, address: itemAddress(goal, null, bench.id) };
  const within = id.slice(goal.folder.length + 1);
  return { id: goal.id, name: goal.name, address: !within || isBenchName(within) ? goal.id : `${goal.id}/p/${within}${hash === -1 ? "" : page.slice(hash)}` };
}

/** The address of the folders put away (docs/design/desk.md §17.1). No goal's id is it. */
export const ARCHIVED = "archived";

/** Where an address of the goals page points: the folders (nothing named; `new`: with the card for a new folder
 * open; `archived`: those put away), or a goal: its overview (its id alone; docs/design/desk.md §17.2), or what is open in it: one of its pages
 * (`<id>/p/<the page within its folder>`, which may end in `#<a to-do on it>`), a page of the notes from outside its
 * folder (`<id>/n/<the page>`), a web page (`<id>/w/<its address>`), a conversation with Zirma (`<id>/t/<its id>`; its
 * main thread is `<id>/t/main`), one of its workbenches (`<id>/d/<its id>`, then which of its two is in use, written the
 * same way), or what was open last (`<id>/d`). An address from before the folders (`<id>/desk`, `/picture`, `/route`)
 * still names the goal: its overview, or the page of that kind once the folder is read. What `goalOf` and `itemAddress`
 * write, read back. */
export interface GoalPlace {
  /** One of its workbenches (desk.md §17.4). */
  benchId?: string;
  /** The folders put away. */
  archived?: true;
  goal: string | null; fresh: boolean; page: string | null; note: string | null; old: "picture" | "route" | null;
  /** A web page in use, by the address it was opened at. */
  web?: string;
  /** A conversation with Zirma in use, as an item (`chatItem`). */
  chat?: string;
  /** Something is open in it, or its workbench named: not its overview, which the goal's own id alone is. */
  open: boolean;
}
export function goalPlace(address: string | null): GoalPlace {
  if (address === ARCHIVED) return { goal: null, fresh: false, archived: true, page: null, note: null, old: null, open: false };
  if (!address || address === "new") return { goal: null, fresh: address === "new", page: null, note: null, old: null, open: false };
  const cut = address.indexOf("/");
  const goal = cut === -1 ? address : address.slice(0, cut), rest = cut === -1 ? "" : address.slice(cut + 1);
  const bench = /^d\/([a-zA-Z0-9_-]+)(?:\/([pnwt]\/.+))?$/.exec(rest);
  if (bench) {
    const at = goalPlace(goal + "/" + (bench[2] ?? "d"));
    if (at.open) return { ...at, benchId: bench[1] };
  }
  if (rest.startsWith("p/")) return { goal, fresh: false, page: rest.slice(2) || null, note: null, old: null, open: true };
  if (rest.startsWith("n/")) return { goal, fresh: false, page: null, note: rest.slice(2) || null, old: null, open: true };
  if (rest.startsWith("w/") && isWeb(rest.slice(2))) return { goal, fresh: false, page: null, note: null, old: null, web: rest.slice(2), open: true };
  if (rest.startsWith("t/") && rest.length > 2) return { goal, fresh: false, page: null, note: null, old: null, chat: chatItem(rest.slice(2)), open: true };
  if (rest === "d") return { goal, fresh: false, page: null, note: null, old: null, open: true };
  return { goal, fresh: false, page: null, note: null, old: rest === "picture" || rest === "route" ? rest : null, open: false };
}

/** An item of a goal (what can be out in its middle, or on one of its lists) that is a web page: its address, http or
 * https. A conversation with Zirma is `talk:` and its id (`chatItem`). Any other item is a page of the notes, by its id,
 * which never starts so. */
export const isWeb = (item: string): boolean => /^https?:\/\//i.test(item);
/** A conversation as an item (docs/design/desk.md §17.4). */
export const chatItem = (conversationId: string): string => `talk:${conversationId}`;
export const isChat = (item: string): boolean => item.startsWith("talk:") && item.length > 5;
/** A goal's main thread as an item, whichever conversation that is by then (desk.md §17.3): a row of its own in the
 * goal's side. `MAIN_THREAD` is its id; this is what the middle and the lists hold. */
export const THREAD_ITEM = chatItem(MAIN_THREAD);
/** The conversation an item is, if it is one. */
export const chatOf = (item: string): string | null => (isChat(item) ? item.slice(5) : null);

/** The address of what is open in a goal (null: what was open last, or a workbench as it stands): a page of its own
 * folder by its path within it, any other page by its whole path, a web page by its address, a conversation by its id.
 * The goal's own id is its overview. */
export function itemAddress(goal: { id: string; folder: string }, item: string | null, benchId?: string): string {
  if (benchId) {
    const prefix = goal.id + "/d/" + benchId;
    if (!item || item === goal.folder) return prefix;
    return itemAddress({ ...goal, id: prefix }, item);
  }
  if (!item || item === goal.folder) return `${goal.id}/d`;
  if (isWeb(item)) return `${goal.id}/w/${item}`;
  if (isChat(item)) return `${goal.id}/t/${chatOf(item)}`;
  return item.startsWith(`${goal.folder}/`) ? `${goal.id}/p/${item.slice(goal.folder.length + 1)}` : `${goal.id}/n/${item}`;
}

/** The page of the notes an address says is in use, by its id and without the to-do it may point at; null when it names
 * none. */
export function pageAt(goal: { folder: string }, where: GoalPlace): string | null {
  const named = where.page ? `${goal.folder}/${where.page}` : where.note;
  if (!named) return null;
  const hash = named.indexOf("#");
  return hash === -1 ? named : named.slice(0, hash);
}

/** What a question at an address of the goals page is asked about (docs/design/desk.md §17.3): the goal, and a page of
 * the notes. That is the page in use, one of its folder's or one from outside it. On the overview and in the main thread
 * it is the overview (null while the folder has none), which makes the question the main thread's. With a web page or any
 * other conversation in use it is the goal's own file, so that what is asked there does not become the main thread; Zirma
 * learns about a web page from the Mac app's pane, not from here. A page made a moment ago, which no list has yet, is
 * named by its path. Null for the folders themselves and for a goal that is not there. */
export function goalAt(state: AppState, address: string | null): { goal: GoalSummary; page: { id: string; title: string } | null } | null {
  const where = goalPlace(address);
  const goal = where.goal ? (snapshotOf(state, "goal")?.goals ?? []).find((one) => one.id === where.goal) : undefined;
  if (!goal) return null;
  const pages = snapshotOf(state, "note")?.pages ?? [];
  const id = pageAt(goal, where);
  if (id) return { goal, page: { id, title: pages.find((one) => one.id === id)?.title ?? id.slice(id.lastIndexOf("/") + 1) } };
  if (where.web || (where.chat && where.chat !== THREAD_ITEM)) return { goal, page: { id: goal.page, title: goal.name } };
  const overview = pages.find((one) => one.file && one.parent === goal.folder && isBenchName(one.title));
  return { goal, page: overview ? { id: overview.id, title: overview.title } : null };
}
