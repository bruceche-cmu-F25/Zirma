/** A goal's workbenches and its two lists as this device shows them (docs/design/desk.md §17.7). Both are the home
 * node's: the workbenches with the goal (`GoalSummary.benches`), the lists read when it is open (`goal.items`). What was
 * done to them here that the home node has not written yet is stored on this device (`owed`): it shows at once, and is sent
 * in the order it was done (useBenches.ts). So what is done with no connection, or in a window closed before the answer,
 * is not lost and is not done twice: a workbench is made by the id it was given here. */
import { isOwn, MAIN_THREAD, sameItem, type BenchItem, type GoalBench, type GoalSummary, type GoalItems } from "@zirma/module-goals/types";
import { readValue, writeValue } from "./deviceStore.ts";
import { THREAD_ITEM, chatItem, itemFrom } from "./middle.ts";

export type GoalBenches = Pick<GoalSummary, "id" | "folder" | "benches">;
/** A workbench as this device lists it. */
export type Bench = Pick<GoalBench, "id" | "name" | "archived" | "items">;
/** Which of a goal's lists: what it has from outside its folder, or what is at hand. */
export type ListOf = keyof GoalItems;

/** One thing done to a goal's workbenches or lists, as the operation that does it there (modules/goals benches.ts). */
export type Done =
  | { op: "goal.bench_make"; bench: string; name: string; items: BenchItem[] }
  | { op: "goal.bench_change"; bench: string; name?: string; archived?: boolean }
  | { op: "goal.bench_order"; benches: string[] }
  | { op: "goal.bench_hold"; bench: string; items: BenchItem[] }
  | ListDone;
type ListDone = { op: "goal.list_add"; list: ListOf; items: BenchItem[]; before?: BenchItem } | { op: "goal.list_take" | "goal.list_sort"; list: ListOf; items: BenchItem[] };
const ofList = (done: Done): done is ListDone => done.op === "goal.list_add" || done.op === "goal.list_take" || done.op === "goal.list_sort";

const key = (goal: string) => `zirma.benches.v1.${goal}`;

/** Whether something stored as owed is a thing that can be done. */
function isDone(value: unknown): value is Done {
  const one = value as Partial<Record<string, unknown>> | null;
  if (!one || typeof one !== "object") return false;
  const named = typeof one.bench === "string", items = Array.isArray(one.items);
  switch (one.op) {
    case "goal.bench_order": return Array.isArray(one.benches);
    case "goal.bench_make": return named && typeof one.name === "string" && items;
    case "goal.bench_change": return named;
    case "goal.bench_hold": return named && items;
    case "goal.list_add": case "goal.list_take": case "goal.list_sort": return items && (one.list === "kept" || one.list === "hand");
    default: return false;
  }
}
/** What was done here and is not sent yet, in the order it was done. */
function owedOf(goal: string): Done[] {
  const stored = readValue(key(goal)) as { owed?: unknown } | null;
  return Array.isArray(stored?.owed) ? stored.owed.filter(isDone) : [];
}
const storeOwed = (goal: string, owed: Done[]): void => writeValue(key(goal), { owed });

/* ── What was done, over what the home node says ── */

const has = (list: readonly BenchItem[], entry: BenchItem) => list.some((one) => sameItem(one, entry));
const withMore = (list: readonly BenchItem[], items: readonly BenchItem[], before?: BenchItem): BenchItem[] => {
  const fresh = items.filter((entry) => !has(list, entry)), at = before ? list.findIndex((one) => sameItem(one, before)) : -1;
  return list.toSpliced(at === -1 ? list.length : at, 0, ...fresh);
};
const without = (list: readonly BenchItem[], items: readonly BenchItem[]): BenchItem[] => list.filter((one) => !has(items, one));
/** The ones named in the order they are named, in the places they have there now; the rest stays where it is, as the home
 * node does it (modules/goals bench-page.ts `withItemsInOrder`). */
function inOrder(list: readonly BenchItem[], named: readonly BenchItem[]): BenchItem[] {
  const wanted = named.flatMap((entry) => list.find((one) => sameItem(one, entry)) ?? []);
  let next = 0;
  return list.map((one) => (has(wanted, one) ? wanted[next++]! : one));
}

/** The workbenches after one thing was done. */
export function after(rows: readonly Bench[], done: Done): readonly Bench[] {
  switch (done.op) {
    case "goal.bench_make":
      return rows.some((row) => row.id === done.bench) ? rows : [...rows, { id: done.bench, name: done.name, archived: false, items: done.items }];
    case "goal.bench_change": {
      const { op: _op, bench, ...change } = done;
      return rows.map((row) => (row.id === bench ? { ...row, ...change } : row));
    }
    case "goal.bench_hold":
      return rows.map((row) => (row.id === done.bench ? { ...row, items: done.items } : row));
    case "goal.bench_order": {
      const turn = (id: string) => { const at = done.benches.indexOf(id); return at === -1 ? done.benches.length : at; };
      return [...rows].sort((a, b) => turn(a.id) - turn(b.id));
    }
    default:
      return rows;
  }
}
/** The goal's lists after one thing was done. What is put on a workbench or at hand is the goal's too; taken off the goal,
 * it is not at hand either. */
export function listsAfter({ kept, hand }: GoalItems, done: Done, folder: string): GoalItems {
  const outside = (items: readonly BenchItem[] = []) => items.filter((entry) => !isOwn(entry, folder));
  switch (done.op) {
    case "goal.bench_make": case "goal.bench_hold":
      return { kept: withMore(kept, outside(done.items)), hand };
    case "goal.list_add":
      return done.list === "kept" ? { kept: withMore(kept, outside(done.items), done.before), hand } : { kept: withMore(kept, outside(done.items)), hand: withMore(hand, done.items, done.before) };
    case "goal.list_take":
      return done.list === "kept" ? { kept: without(kept, done.items), hand: without(hand, outside(done.items)) } : { kept, hand: without(hand, done.items) };
    case "goal.list_sort":
      return done.list === "kept" ? { kept: inOrder(kept, done.items), hand } : { kept, hand: inOrder(hand, done.items) };
    default:
      return { kept, hand };
  }
}

/** What the home node has done and its answers may not say yet: that it did comes before the list does. */
const answered = new Map<string, { done: Done; at: number }[]>();
/** How long an answer is taken for true while the list says otherwise. */
const ANSWERED_MS = 20_000;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const rowsOf = (goal: GoalBenches): Bench[] => goal.benches.map(({ id, name, archived, items }) => ({ id, name, archived, items }));
/** What was done here that the home node's answers may not have yet, in the order it was done. */
const sinceIn = (goal: string): Done[] =>
  [...(answered.get(goal) ?? []).filter((one) => Date.now() - one.at < ANSWERED_MS).map((one) => one.done), ...owedOf(goal)];

/** A goal's workbenches, archived ones too, in the user's order. */
export const benchesNow = (goal: GoalBenches): readonly Bench[] => sinceIn(goal.id).reduce(after, rowsOf(goal));
/** Its two lists, by what the home node said last; undefined while they are not read. */
export const listsNow = (goal: GoalBenches, read: GoalItems | undefined): GoalItems | undefined =>
  read && sinceIn(goal.id).reduce((lists, done) => listsAfter(lists, done, goal.folder), read);
/** What this device can say of a goal's lists while they cannot be read. */
export const NO_LISTS: GoalItems = { kept: [], hand: [] };

/** Done here: it shows at once, and is owed to the home node. */
export function doHere(goal: string, ...done: Done[]): void {
  const more = done.filter((one) => !("items" in one) || one.op === "goal.bench_make" || one.items?.length);
  if (!more.length) return;
  storeOwed(goal, [...owedOf(goal), ...more]);
  tellAll();
}
/** A list with one of its items put before or after another. */
export function movedBeside(list: readonly string[], item: string, beside: string, edge: "before" | "after"): string[] {
  if (item === beside) return [...list];
  const rest = list.filter((one) => one !== item), at = rest.indexOf(beside);
  return at === -1 ? [...list] : rest.toSpliced(at + (edge === "after" ? 1 : 0), 0, item);
}
/* ── The main thread, by its name here ── */

/** An item as the goal names it: the conversation its main thread is by now (`thread`) is `talk:main`. */
export const asMain = (thread: string | null) => (item: string): string => (thread !== null && item === chatItem(thread) ? THREAD_ITEM : item);

/** The workbenches as the middle names their items: a chat item that is the main thread by now is the main thread's. */
export const withMain = (rows: readonly Bench[], thread: string | null): readonly Bench[] => {
  if (thread === null) return rows;
  const main = asMain(thread), named = (entry: BenchItem): BenchItem => (main(itemFrom(entry)) === itemFrom(entry) ? entry : { kind: "chat", id: MAIN_THREAD });
  return rows.map((row) => (row.items.some((entry) => named(entry) !== entry) ? { ...row, items: row.items.map(named) } : row));
};

/* ── What is owed ── */

const LISTS = "lists", ORDER = "order";
/** What a thing owed is about: a workbench, by its id, the goal's two lists, or the order of its workbenches. */
export const aboutOf = (done: Done): string => ("bench" in done ? done.bench : ofList(done) ? LISTS : ORDER);
/** The next thing to tell the home node; null when there is none. What was done to one of `stuck` waits, and the order of
 * the workbenches for all of them: one not made yet has no place in it. */
export function nextOwed(goal: string, stuck: ReadonlySet<string> = new Set()): Done | null {
  const waits = (about: string) => stuck.has(about) || (about === ORDER && [...stuck].some((one) => one !== LISTS));
  return owedOf(goal).find((one) => !waits(aboutOf(one))) ?? null;
}
/** A workbench taken away at the home node: what this device was told of it a moment ago does not show it again. */
export function letBenchGo(goal: string, bench: string): void {
  const waiting = answered.get(goal);
  if (waiting) answered.set(goal, waiting.filter((one) => !("bench" in one.done) || one.done.bench !== bench));
  tellAll();
}
/** Settles once the home node has done all that was done here, or after a while in any case. */
export function whenSent(goal: string, wait = 5000): Promise<void> {
  return new Promise((resolve) => {
    if (!nextOwed(goal)) { resolve(); return; }
    const end = () => { off(); clearTimeout(timer); resolve(); };
    const off = onBooks(() => { if (!nextOwed(goal)) end(); });
    const timer = setTimeout(end, wait);
  });
}
/** It is done there (`done`), or never will be: no longer owed. */
export function settle(goal: string, one: Done, done: boolean): void {
  const owed = owedOf(goal), at = owed.findIndex((was) => same(was, one));
  if (at !== -1) storeOwed(goal, owed.toSpliced(at, 1));
  if (done) answered.set(goal, [...(answered.get(goal) ?? []).filter((old) => Date.now() - old.at < ANSWERED_MS), { done: one, at: Date.now() }]);
  tellAll();
}
/** The answers about one kind of thing are let go once what the home node says has them all (`said`): what another device
 * does next is then not covered. All or none: one undone by the next would show again by itself. */
function letGo(goal: string, about: (done: Done) => boolean, said: (done: Done[]) => boolean): void {
  const waiting = answered.get(goal), done = waiting?.filter((one) => about(one.done)).map((one) => one.done);
  if (!waiting || !done?.length || !said(done)) return;
  const left = waiting.filter((one) => !about(one.done));
  if (left.length) answered.set(goal, left); else answered.delete(goal);
}
const plain = (rows: readonly Bench[]) => rows.map((row) => ({ ...row, items: row.items.map(itemFrom) }));
/** The home node's list of a goal's workbenches came. */
export function listed(goal: GoalBenches): void {
  const rows = rowsOf(goal);
  letGo(goal.id, (done) => !ofList(done), (done) => same(plain(done.reduce(after, rows)), plain(rows)));
}
/** Its two lists came. */
export function listsRead(goal: GoalBenches, lists: GoalItems): void {
  const names = (one: GoalItems) => [one.kept.map(itemFrom), one.hand.map(itemFrom)];
  letGo(goal.id, ofList, (done) => same(names(done.reduce((was, one) => listsAfter(was, one, goal.folder), lists)), names(lists)));
}

let version = 0;
const listeners = new Set<() => void>();
function tellAll(): void { version += 1; for (const listener of listeners) listener(); }
export const booksVersion = (): number => version;
export function onBooks(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
