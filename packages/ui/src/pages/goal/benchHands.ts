/** What a bench's to-dos and a thing's overview read besides the goal's hands (docs/design/workbench.md §5.2,
 * §16.17): which goal a page's folder is, how far a due day is, and what there is to say of how far along a thing is.
 * Nothing here draws. */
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

/** What a thing's progress card says (docs/design/workbench.md §16.17), or null when there is nothing true to say:
 * `week` of its to-dos finished this week (null: not read yet), and `route`, the steps of its route done of all of
 * them (null: its route has no steps). With no steps and nothing finished this week there is no card. */
export function progressOf(week: number | null, stages: ReadonlyArray<{ steps: ReadonlyArray<{ done: boolean }> }>): { week: number; route: { done: number; all: number } | null } | null {
  const all = stages.reduce((n, stage) => n + stage.steps.length, 0);
  const route = all ? { done: stages.reduce((n, stage) => n + stage.steps.filter((step) => step.done).length, 0), all } : null;
  if (week === null || (!week && !route)) return null;
  return { week, route };
}

/** How far a thing's deadline is from today, in whole days (negative: it has passed); null with no deadline. */
export const daysLeft = (deadline: string | null, today: string): number | null => (deadline ? dueOf(deadline, today).days : null);
