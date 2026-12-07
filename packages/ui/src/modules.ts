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

/** The pages of the notes that are a long-term thing's workbench: the cover of a goal's folder (docs/design/
 * workbench.md §3, §4.1). It is used on the goal's own page, so lists of the notes' pages (the tree, Recent, what is
 * found by name, what a link offers) leave it out; the file stays in the folder. A page of that name anywhere else is
 * a page like any other. */
export function coverPages(state: { modules: Record<string, unknown> } | null | undefined): ReadonlySet<string> {
  const folders = new Set((snapshotOf(state, "goal")?.goals ?? []).map((goal) => goal.folder));
  if (!folders.size) return NO_PAGES;
  return new Set((snapshotOf(state, "note")?.pages ?? []).filter((page) => page.parent !== null && folders.has(page.parent) && isBenchName(page.title)).map((page) => page.id));
}
const NO_PAGES: ReadonlySet<string> = new Set();
