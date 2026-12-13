/** Whose hands each piece of a goal's work is in (docs/design/one-place.md §2, §6). Nothing is kept here: a piece is
 * one of the things the user already has (a todo, an automation), put on the goal in the core's parts, and the hands
 * are read from what those things say now.
 *
 * The goals module does not import the modules those things belong to. The code that puts the home node together
 * hands it the little it needs of the todo list (`GoalTodos`, which the todo list's own listing fits). */
import { automationName, listAutomations, localDate, partsOf, setWhole, userLocale, wholeOf, type World } from "@zirma/module-kit";
import { GoalError, listGoals } from "./domain.ts";
import type { GoalHands, GoalSummary } from "./types.ts";

/** A todo as the todo list shows it: only what the goals read of it. */
export interface TodoLike {
  id: string;
  title: string;
  done: boolean;
  status?: string;
  /** When it was finished (an instant), for a finished one. */
  completedAt?: string;
  due?: string;
  at?: string;
  archivedAt?: string;
  suggested?: boolean;
  waitingOn?: string;
  waitingSince?: string;
}
/** The todo list as the goals read it, finished todos included. */
export type GoalTodos = (world: World) => readonly TodoLike[];

const goalRef = (id: string) => `goal:${id}`;
const DAY_MS = 86_400_000;
/** Whole days from one local day to another. */
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/** The goal a reference names: its id, or a distinctive part of its name. */
export function findGoal(world: World, ref: string): GoalSummary {
  const goals = listGoals(world), needle = ref.trim().toLowerCase();
  const byId = goals.find((goal) => goal.id === ref.trim());
  if (byId) return byId;
  const matches = needle ? goals.filter((goal) => goal.name.toLowerCase().includes(needle)) : [];
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) throw new GoalError("bad_input", `"${ref}" matches ${matches.length} goals: ${matches.map((goal) => `${goal.id} (${goal.name})`).join("; ")}`);
  throw new GoalError("not_found", "No such goal");
}

/** Puts one of the user's things on a goal: a todo or an automation, named as a ref (`todo:<id>`). A thing is on one
 * goal at a time, so putting it on another moves it. */
export function attachPart(world: World, todos: GoalTodos | undefined, goalId: string, part: string): { goal: string; part: string } {
  const goal = findGoal(world, goalId);
  const [module, id] = [part.slice(0, part.indexOf(":")), part.slice(part.indexOf(":") + 1)];
  const known = module === "todo" ? todos?.(world).some((todo) => todo.id === id)
    : module === "automation" ? listAutomations(world).some((automation) => automation.id === id) : undefined;
  if (known === undefined) throw new GoalError("bad_input", "Only a todo or an automation can be put on a goal");
  if (!known) throw new GoalError("not_found", `No such ${module}`);
  setWhole(world, part, goalRef(goal.id));
  return { goal: goal.id, part };
}

/** Takes a thing off the goal it is on. Answers whether it was on one. */
export function detachPart(world: World, part: string): boolean {
  return wholeOf(world, part)?.startsWith("goal:") ? setWhole(world, part, null) : false;
}

/** The Monday of the week a local day (`YYYY-MM-DD`) is in. */
export function weekStart(day: string): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() - ((at.getUTCDay() + 6) % 7));
  return at.toISOString().slice(0, 10);
}

/** A goal's work, by whose hands it is in now. `today` is the user's local day. */
export function handsOf(world: World, todos: GoalTodos | undefined, goalId: string, today: string = localDate()): GoalHands {
  const goal = findGoal(world, goalId);
  const parts = partsOf(world, goalRef(goal.id)).map((one) => one.part);
  const on = (module: string) => new Set(parts.filter((part) => part.startsWith(`${module}:`)).map((part) => part.slice(module.length + 1)));

  const todoIds = on("todo");
  // In the order they were put on the goal, among the open ones the user has kept.
  const open = todoIds.size && todos ? todos(world).filter((todo) => todoIds.has(todo.id) && !todo.done && !todo.archivedAt && !todo.suggested) : [];
  const order = new Map(parts.map((part, index) => [part, index]));
  const placed = (todo: TodoLike) => order.get(`todo:${todo.id}`) ?? 0;
  const mine = open.filter((todo) => !todo.waitingOn)
    .sort((a, b) => Number(b.status === "doing") - Number(a.status === "doing") || (a.due ?? "9999").localeCompare(b.due ?? "9999") || placed(a) - placed(b))
    .map((todo) => ({ ref: `todo:${todo.id}`, id: todo.id, title: todo.title, doing: todo.status === "doing", due: todo.due ?? null, at: todo.at ?? null }));
  const others = open.filter((todo) => todo.waitingOn)
    .map((todo) => ({
      ref: `todo:${todo.id}`, id: todo.id, title: todo.title, waitingOn: todo.waitingOn!, since: todo.waitingSince ?? null,
      days: todo.waitingSince ? Math.max(0, daysBetween(todo.waitingSince, today)) : null,
    }))
    .sort((a, b) => (b.days ?? -1) - (a.days ?? -1));

  const automationIds = on("automation"), locale = userLocale(world);
  const zirma = automationIds.size ? listAutomations(world).filter((automation) => automationIds.has(automation.id) && automation.enabled).map((automation) => ({
    ref: `automation:${automation.id}`, id: automation.id, title: automationName(automation, locale),
    nextAt: automation.nextAt, lastAt: automation.lastRun?.at ?? null, lastState: automation.lastRun?.state ?? null,
  })) : [];
  // Finished this week, whether or not it has been put away since: a suggestion the user never took is not theirs.
  const from = weekStart(today);
  const doneThisWeek = todoIds.size && todos
    ? todos(world).filter((todo) => todoIds.has(todo.id) && todo.done && !todo.suggested && !!todo.completedAt && localDate(new Date(todo.completedAt)) >= from).length : 0;
  return { goal: goal.id, mine, others, zirma, doneThisWeek };
}

/** The hands as a model reads them. */
export function formatHands(goal: GoalSummary, hands: GoalHands): string {
  const lines = [`${goal.name} (${goal.id}): ${goal.sentence}`];
  lines.push(`In the user's hands (${hands.mine.length}):`, ...hands.mine.map((one) => `- ${one.ref}  ${one.title}${one.doing ? " (in progress)" : ""}${one.due ? ` (due ${one.due}${one.at ? ` by ${one.at}` : ""})` : ""}`));
  lines.push(`In someone else's hands (${hands.others.length}):`, ...hands.others.map((one) => `- ${one.ref}  ${one.title} (waiting on ${one.waitingOn}${one.days === null ? "" : `, ${one.days} day(s)`})`));
  lines.push(`In your hands, as automations (${hands.zirma.length}):`, ...hands.zirma.map((one) => `- ${one.ref}  ${one.title}${one.nextAt ? ` (next ${one.nextAt})` : ""}`));
  return lines.join("\n");
}
