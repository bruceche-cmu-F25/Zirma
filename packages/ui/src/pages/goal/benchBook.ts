/** A goal's desks as this device lists them (docs/design/desk.md §17.7, §17.8). Each is a workbench: a page of the
 * goal's folder, so the list is the home node's (`GoalSummary.benches`), the same on every device. What this device
 * keeps for itself is which are open as tabs, which was last in use, and what was done to the list here that the
 * home node has not written yet (`owed`): it shows at once, and is sent in the order it was done (useBenches.ts).
 * So a desk made with no connection, or a window closed before the answer, loses nothing and makes nothing twice: a
 * desk is made by the id it was given here.
 *
 * The desks this device kept by itself before (v0.9) come in the same way, the first time a goal's list is asked for:
 * each is given a new id (the old ones, `first` above all, were the same on every device), its layout is copied under
 * that id, and only then is it written down here as owed. Nothing kept before is changed or removed. */
import type { BenchItem, GoalSummary } from "@zirma/module-goals/types";
import { copyLayout, deskScope, emptyDesks, newId, oldDesks, parseDesks, type Desks, type SavedDesk } from "./desks.ts";
import { isWritten, readValue, writeValue } from "./deskStore.ts";
import { EMPTY, hasDesk, itemsOf, keepDesk, readDesk, thingsOn } from "./onDesk.ts";

export type GoalBenches = Pick<GoalSummary, "id" | "benches">;

/** One thing done to a goal's list of desks, as the operation that does it there (modules/goals benches.ts). */
export type Done =
  | { op: "goal.bench_make"; bench: string; name: string; next?: string; archived?: boolean; items?: BenchItem[]; from?: string }
  | { op: "goal.bench_change"; bench: string; name?: string; next?: string; archived?: boolean }
  | { op: "goal.bench_order"; benches: string[] }
  | { op: "goal.bench_add"; bench: string; items: BenchItem[] };

interface Kept extends Pick<Desks, "tabs" | "last" | "folded"> {
  owed: Done[];
  /** The new id of each desk that came from before, by its old one: an old address still leads there. */
  was: Record<string, string>;
}

const key = (goal: string) => `zirma.benches.v1.${goal}`;
const NOTHING: Kept = { tabs: [], last: null, folded: [], owed: [], was: {} };

const isDone = (value: unknown): value is Done => {
  const one = value as Partial<Record<string, unknown>> | null;
  if (!one || typeof one !== "object") return false;
  if (one.op === "goal.bench_order") return Array.isArray(one.benches);
  return typeof one.bench === "string" && (one.op === "goal.bench_change" || (one.op === "goal.bench_make" && typeof one.name === "string") || (one.op === "goal.bench_add" && Array.isArray(one.items)));
};
const strings = (value: unknown) => (Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : []);

function keptOf(goal: string): Kept {
  const raw = readValue(key(goal)) as Partial<Record<keyof Kept, unknown>> | null;
  if (!raw || typeof raw !== "object") return takenOver(goal);
  return {
    tabs: strings(raw.tabs), last: typeof raw.last === "string" ? raw.last : null, folded: strings(raw.folded),
    owed: Array.isArray(raw.owed) ? raw.owed.filter(isDone) : [],
    was: raw.was && typeof raw.was === "object" ? Object.fromEntries(Object.entries(raw.was).filter((one): one is [string, string] => typeof one[1] === "string")) : {},
  };
}
function keep(goal: string, kept: Kept): void {
  // After the layouts it speaks of: a list that names a desk whose layout is not written yet would lose it.
  writeValue(key(goal), kept, [`zirma.desk.${goal}/`, `zirma.desk-split.${goal}/`]);
}

/** What was kept here before the desks were pages, as this file keeps it now. Done in one go, the list last. */
function takenOver(goal: string): Kept {
  const old = oldDesks(goal);
  if (!old) return NOTHING;
  const was = Object.fromEntries(old.book.rows.map((row) => [row.id, newId()]));
  const owed = old.book.rows.map((row): Done => {
    copyLayout(old.scope(row.id), deskScope(goal, was[row.id]));
    return { op: "goal.bench_make", bench: was[row.id], name: row.name, next: row.next, archived: row.archived, items: itemsOf(thingsOn(readDesk(old.scope(row.id)))) };
  });
  const kept: Kept = { tabs: old.book.tabs.map((id) => was[id]), last: old.book.last && was[old.book.last], folded: old.book.folded, owed, was };
  keep(goal, kept);
  return kept;
}

/** A list of desks after one thing was done to it. */
export function after(rows: readonly SavedDesk[], done: Done): readonly SavedDesk[] {
  switch (done.op) {
    case "goal.bench_make":
      return rows.some((row) => row.id === done.bench) ? rows : [...rows, { id: done.bench, name: done.name, next: done.next ?? "", archived: !!done.archived }];
    case "goal.bench_change": {
      const { op: _op, bench, ...change } = done;
      return rows.map((row) => (row.id === bench ? { ...row, ...change } : row));
    }
    case "goal.bench_order": {
      const turn = (id: string) => { const at = done.benches.indexOf(id); return at === -1 ? done.benches.length : at; };
      return [...rows].sort((a, b) => turn(a.id) - turn(b.id));
    }
    case "goal.bench_add":
      return rows;
  }
}

/** What the home node has done and its list may not say yet: the answer comes before the list does. */
const answered = new Map<string, { done: Done; at: number }[]>();
/** How long an answer is taken for true while the list says otherwise. */
const ANSWERED_MS = 20_000;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A goal's desks: the home node's, with what was done here since, and which of them this device has open. */
export function deskBook(goal: GoalBenches): Desks {
  const kept = keptOf(goal.id);
  const listed = goal.benches.map(({ id, name, next, archived }): SavedDesk => ({ id, name, next, archived }));
  const since = (answered.get(goal.id) ?? []).filter((one) => Date.now() - one.at < ANSWERED_MS).map((one) => one.done);
  const rows = [...since, ...kept.owed].reduce(after, listed);
  return parseDesks({ rows, tabs: kept.tabs, last: kept.last, folded: kept.folded }) ?? emptyDesks();
}

/** What was done between two lists, as the home node is told it. */
export function doneBetween(goal: string, was: readonly SavedDesk[], now: readonly SavedDesk[]): Done[] {
  const before = new Map(was.map((row) => [row.id, row]));
  const made = now.filter((row) => !before.has(row.id)).map((row): Done => ({
    op: "goal.bench_make", bench: row.id, name: row.name, ...(row.next ? { next: row.next } : {}), ...(row.archived ? { archived: true } : {}),
    items: itemsOf(thingsOn(readDesk(deskScope(goal, row.id)))), ...(row.from === undefined ? {} : { from: row.from }),
  }));
  const changed = now.flatMap((row): Done[] => {
    const old = before.get(row.id);
    if (!old) return [];
    const change = { ...(row.name === old.name ? {} : { name: row.name }), ...(row.next === old.next ? {} : { next: row.next }), ...(row.archived === old.archived ? {} : { archived: row.archived }) };
    return Object.keys(change).length ? [{ op: "goal.bench_change", bench: row.id, ...change }] : [];
  });
  const ids = now.map((row) => row.id), kept = [...was.filter((row) => ids.includes(row.id)).map((row) => row.id), ...ids.filter((id) => !before.has(id))];
  return [...made, ...changed, ...(same(ids, kept) ? [] : [{ op: "goal.bench_order" as const, benches: ids }])];
}

/** The user's change to the list they were shown (`was`): it shows at once, and is owed to the home node. */
export function saveBook(goal: string, was: Desks, next: Desks): void {
  // One made here is laid out here from the start, with nothing on it when nothing was put there.
  for (const { id } of next.rows) if (!was.rows.some((row) => row.id === id) && !hasDesk(deskScope(goal, id))) keepDesk(deskScope(goal, id), EMPTY);
  const kept = keptOf(goal);
  keep(goal, { ...kept, tabs: next.tabs, last: next.last, folded: next.folded, owed: [...kept.owed, ...doneBetween(goal, was.rows, next.rows)] });
  tellAll();
}

/** Things just put on a desk are the workbench's from now on. One not in the list yet takes what its layout has as it
 * is made (`doneBetween`). */
export function putOnBench(goal: GoalBenches, bench: string, things: readonly string[]): void {
  const items = itemsOf(things);
  if (!items.length || !deskBook(goal).rows.some((row) => row.id === bench)) return;
  const kept = keptOf(goal.id);
  keep(goal.id, { ...kept, owed: [...kept.owed, { op: "goal.bench_add", bench, items }] });
  tellAll();
}

/** A desk's id now, for an address or a visit kept from before. */
export const idNow = (goal: string, id: string): string => keptOf(goal).was[id] ?? id;
/** Where the layout of a goal's desk is kept: the one named, else the one last in use. */
export const savedScope = (goal: GoalBenches, id?: string): string => deskScope(goal.id, id === undefined ? deskBook(goal).last ?? "" : idNow(goal.id, id));

/* ── What is owed ── */

/** The next thing to tell the home node; null when there is none. A desk from before is not made while the id it was
 * given is only in this window: closed now, the next one would give it another, and there would be two. */
export function nextOwed(goal: string): Done | null {
  const kept = keptOf(goal);
  return Object.keys(kept.was).length && !isWritten(key(goal)) ? null : kept.owed[0] ?? null;
}
/** It is done there (`done`), or never will be: no longer owed. */
export function settle(goal: string, one: Done, done: boolean): void {
  const kept = keptOf(goal), at = kept.owed.findIndex((owed) => same(owed, one));
  if (at !== -1) keep(goal, { ...kept, owed: kept.owed.filter((_, index) => index !== at) });
  if (done) answered.set(goal, [...(answered.get(goal) ?? []).filter((old) => Date.now() - old.at < ANSWERED_MS), { done: one, at: Date.now() }]);
  tellAll();
}
/** The home node's list came: the answers it says are let go, so what another device does next is not covered. */
export function listed(goal: GoalBenches): void {
  const waiting = answered.get(goal.id);
  if (!waiting) return;
  const rows = goal.benches.map(({ id, name, next, archived }): SavedDesk => ({ id, name, next, archived }));
  const left = waiting.filter(({ done }) => !same(after(rows, done), rows));
  if (left.length) answered.set(goal.id, left); else answered.delete(goal.id);
}

let version = 0;
const listeners = new Set<() => void>();
function tellAll(): void { version += 1; for (const listener of listeners) listener(); }
export const booksVersion = (): number => version;
export function onBooks(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
