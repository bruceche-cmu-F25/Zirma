/** What came of talking a goal over that is to be done (docs/design/desk.md §17.3): a short list Zirma proposes in the
 * main thread, under the turn that wrote it. Nothing is on the user's list until they say yes, and they leave out what
 * they do not want first; those kept go on the todo list and on the goal, and can be taken back together. */
import { eventsAbout, newId, proposeChange, recordDomainEvent, Refused, withdrawProposals, type World } from "@zirma/module-kit";
import { NEXT_OP, type Lang } from "./domain.ts";
import { attachPart, handsOf, type GoalTodos } from "./hands.ts";
import type { GoalSummary } from "./types.ts";

/** The most a list has: it is what comes next, not a plan. */
export const NEXT_MAX = 12;
const KEY = "goal-next:";
const TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface NextTodo { title: string; due?: string; at?: string }
/** The todo list, as far as the goals write to it: the home node hands it in, as it hands in what they read. */
export interface GoalTodoList {
  add(world: World, todo: NextTodo): { id: string };
  /** Takes off one that was put on a moment ago. */
  remove(world: World, id: string): void;
}

const TITLE: Record<Lang, (n: number) => string> = { zh: (n) => `放进接下来的 ${n} 件`, en: (n) => (n === 1 ? "One for next up" : `${n} for next up`) };
const plain = (title: string) => title.toLowerCase().replace(/[\s\p{P}]+/gu, "");

/** Proposes a list, in the place of one still waiting. Answers what the model reads back. */
export function proposeNext(world: World, todos: GoalTodos | undefined, lang: Lang, goal: GoalSummary, said: readonly NextTodo[]): string {
  const hands = handsOf(world, todos, goal.id), there = new Set([...hands.mine, ...hands.others].map((one) => plain(one.title)));
  const steps = new Map<string, NextTodo>();
  for (const { title, due, at } of said) {
    const name = title.replace(/\s+/g, " ").trim();
    if (name && !there.has(plain(name)) && !steps.has(plain(name))) steps.set(plain(name), { title: name, ...(due ? { due, ...(at ? { at } : {}) } : {}) });
  }
  const list = [...steps.values()].slice(0, NEXT_MAX);
  if (!list.length) return "Not proposed: the goal has all of these already.";
  withdrawProposals(world, `${KEY}${goal.id}:`, [NEXT_OP]);
  const mark = newId();
  const made = proposeChange(world, {
    title: TITLE[lang](list.length), summary: "",
    steps: list.map((todo) => ({ op: NEXT_OP, input: { id: goal.id, mark, ...todo }, preview: todo.title })),
    // Each list is its own: the user may say no to one and be shown the same thing again when they ask.
    key: `${KEY}${goal.id}:${mark}`, ttlMs: TTL_MS, quiet: true,
  });
  if (!made.ok) return "Not proposed.";
  return `Shown under your reply, ${list.length}, for the user to put on their list or not. Nothing is on it yet. Do not list them again: say in a few words what they are.`;
}

const listRef = (mark: string) => `goal-next:${mark}`;

/** One of an agreed list (a step of its proposal, once the user said yes). */
export function addNext(world: World, todos: GoalTodos | undefined, list: GoalTodoList | undefined, input: { id: string; mark: string } & NextTodo): { todo: string } {
  if (!list) throw new Refused("state", "There is no todo list here");
  return world.tx(() => {
    const { id: todo } = list.add(world, { title: input.title, ...(input.due ? { due: input.due, ...(input.at ? { at: input.at } : {}) } : {}) });
    attachPart(world, todos, input.id, `todo:${todo}`);
    recordDomainEvent(world, { kind: "goal.next_added", subject: listRef(input.mark), payload: { goal: input.id, todo } });
    return { todo };
  });
}

/** An agreed list taken back: what is still open of it leaves the todo list. Answers how many did. */
export function takeNext(world: World, todos: GoalTodos | undefined, list: GoalTodoList | undefined, mark: string): { taken: number } {
  if (!list) throw new Refused("state", "There is no todo list here");
  const open = new Set((todos?.(world) ?? []).filter((todo) => !todo.done).map((todo) => todo.id));
  return world.tx(() => {
    const ids = eventsAbout(world, { after: 0, subjects: [listRef(mark)] }).flatMap((event) => (event.kind === "goal.next_added" && open.has(String(event.payload.todo)) ? [String(event.payload.todo)] : []));
    for (const id of ids) list.remove(world, id);
    return { taken: ids.length };
  });
}
