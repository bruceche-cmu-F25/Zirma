/** What a bench's to-dos read besides the goal's hands (docs/design/workbench.md §5.2): which goal a page's folder
 * is, and how far a due day is. Nothing here draws. */
import type { GoalSummary } from "@zirma/module-goals/types";

/** The goal whose folder a page is in, if it is in one: a page under a page of the folder is not on its bench. */
export function goalOfFolder(goals: readonly GoalSummary[], folder: string | null): GoalSummary | null {
  return folder === null ? null : goals.find((goal) => goal.folder === folder) ?? null;
}

/** Whole days from one local day (`YYYY-MM-DD`) to another. */
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** A due day by how far it is from today: `late` once it has passed. */
export function dueOf(due: string, today: string): { days: number; late: boolean } {
  const days = daysBetween(today, due);
  return { days, late: days < 0 };
}
