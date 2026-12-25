/** The shelf as rows of folders (docs/design/desk.md §17.1): the ones in no group first, with no heading, then a row for
 * each group in the user's order, those with nothing in them too. The folders put away are in none. Nothing here touches
 * the page: a drag (shelfDrag.ts) and the folder's own menu both say where a folder goes by these. */
import type { GoalSummary } from "@zirma/module-goals/types";

export interface Row { group: string | null; ids: readonly string[] }

/** The row of the ones in no group is there while it has some, or while there is no other. */
const drawn = (rows: Row[]): Row[] => rows.filter((row) => row.group !== null || row.ids.length || rows.length === 1);

export function rowsOf(goals: readonly Pick<GoalSummary, "id" | "state" | "group">[], groups: readonly string[]): Row[] {
  const on = goals.filter((goal) => goal.state === "active");
  return drawn([null, ...groups].map((group) => ({ group, ids: on.filter((goal) => goal.group === group).map((goal) => goal.id) })));
}
/** The rows with one folder put in a group (or in none) before the `at`-th of the others there; past the last, at the end. */
export function withMoved(rows: readonly Row[], id: string, group: string | null, at = Number.POSITIVE_INFINITY): Row[] {
  const rest = rows.map((row) => ({ ...row, ids: row.ids.filter((one) => one !== id) }));
  if (group === null && rest[0]?.group !== null) rest.unshift({ group: null, ids: [] });
  return drawn(rest.map((row) => (row.group === group ? { ...row, ids: row.ids.toSpliced(at, 0, id) } : row)));
}
/** The folders one after another, as the home node keeps their order. */
export const orderOf = (rows: readonly Row[]): string[] => rows.flatMap((row) => row.ids);
export const groupOf = (rows: readonly Row[], id: string): string | null => rows.find((row) => row.ids.includes(id))?.group ?? null;
export const sameRows = (a: readonly Row[], b: readonly Row[]): boolean => JSON.stringify(a) === JSON.stringify(b);
