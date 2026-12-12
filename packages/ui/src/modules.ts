/** The modules this UI knows how to draw, and what each hands devices: its snapshot (StateResponse.modules[id]) and
 * the operations a device may ask of it. The wire carries snapshots as `unknown`; this is the one place that says
 * which type each one is, so pages read them through `snapshotOf` instead of casting.
 *
 * Each module's own `types` entry defines both. The home node's tests check the operation lists against the modules
 * themselves (packages/server/test/module-types.test.ts); each module's `snapshot()` is declared with its type.
 */
import type { CalendarOp, CalendarSnapshot } from "@zirma/module-calendar/types";
import type { GoalOp, GoalsSnapshot } from "@zirma/module-goals/types";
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
  /** The covers among them: each folder's workbench (§4.1), which no list of pages shows, a search included. A
   * page of that name anywhere else is a page like any other. */
  covers: ReadonlySet<string>;
}

type AppState = { modules: Record<string, unknown> } | null | undefined;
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
 * item: the thing alone for its folder or its cover, `<thing>/p/<the page within the folder>` otherwise). Told by the
 * folder alone, so a page made a moment ago, which no list has yet, is placed too. Null for a page of the notes' own.
 * `page` may end in `#<a to-do on the page>`, which the address keeps. */
export function thingOf(state: AppState, page: string): { id: string; name: string; item: string } | null {
  const hash = page.indexOf("#"), id = hash === -1 ? page : page.slice(0, hash);
  const goal = (snapshotOf(state, "goal")?.goals ?? []).find((one) => id === one.folder || id.startsWith(`${one.folder}/`));
  if (!goal) return null;
  const within = id.slice(goal.folder.length + 1);
  return { id: goal.id, name: goal.name, item: !within || isBenchName(within) ? goal.id : `${goal.id}/p/${within}${hash === -1 ? "" : page.slice(hash)}` };
}
