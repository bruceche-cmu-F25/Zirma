/** A folder owns its desks. A tab is just an open reference to one of them (desk.md §14). What a desk is kept as in the
 * folder, and how this device comes by the list of them, is benchBook.ts. */
import { inUse, keepDesk, movedTo, placesMoved, readDesk } from "./onDesk.ts";
import { keepShare, readShare } from "./split.ts";
import { readValue, writeValue } from "./deskStore.ts";

/** `from`: one just made as a copy of that desk. */
export interface SavedDesk { id: string; name: string; next: string; archived: boolean; from?: string }
export interface Desks {
  rows: SavedDesk[];
  tabs: string[];
  last: string | null;
  folded: string[];
}
export const emptyDesks = (): Desks => ({ rows: [], tabs: [], last: null, folded: [] });
export const deskScope = (goal: string, id: string) => goal + "/" + id;
/** Where the directory of a goal's desks was before they were pages of its folder (v0.9). Read once, never written. */
const directory = (goal: string) => "zirma.desks.v1." + goal;
export const activeRow = (book: Desks, id: string | null) => book.rows.find(row => row.id === id && !row.archived);
/** A desk's id, for good: it is in the desk's page and in its address, so it is short. */
export const newId = () => "b" + crypto.randomUUID().replaceAll("-", "").slice(-16);

export function parseDesks(value: unknown): Desks | null {
  const raw = value as Partial<Desks> | null;
  if (!raw || !Array.isArray(raw.rows)) return null;
  const seen = new Set<string>(), rows: SavedDesk[] = [];
  for (const row of raw.rows) {
    if (!row || typeof row.id !== "string" || !/^[a-zA-Z0-9_-]+$/.test(row.id) || seen.has(row.id)) continue;
    seen.add(row.id);
    rows.push({ id: row.id, name: typeof row.name === "string" ? row.name : "", next: typeof row.next === "string" ? row.next : "", archived: row.archived === true, ...(typeof row.from === "string" ? { from: row.from } : {}) });
  }
  const live = new Set(rows.filter(row => !row.archived).map(row => row.id));
  const tabs = Array.isArray(raw.tabs) ? [...new Set(raw.tabs.filter(id => live.has(id)))] : [];
  const last = raw.last && live.has(raw.last) ? raw.last : tabs.at(-1) ?? [...live][0] ?? null;
  const folded = Array.isArray(raw.folded) ? raw.folded.filter(k => typeof k === "string") : [];
  return { rows, tabs, last, folded };
}

export function activate(book: Desks, id: string): Desks {
  if (!activeRow(book, id)) return book;
  const tabs = book.tabs.includes(id) ? book.tabs : [...book.tabs, id];
  return tabs === book.tabs && book.last === id ? book : { ...book, last: id, tabs };
}
export function addDesk(book: Desks, id: string, name: string, from?: string): Desks {
  if (book.rows.some(row => row.id === id)) return book;
  return activate({ ...book, rows: [...book.rows, { id, name, next: "", archived: false, ...(from === undefined ? {} : { from }) }], folded: book.folded.filter(k => k !== "desks") }, id);
}
export function closeTab(book: Desks, id: string): Desks {
  const index = book.tabs.indexOf(id);
  if (index < 0) return book;
  const tabs = book.tabs.filter(key => key !== id);
  const last = book.last === id ? tabs[index] ?? tabs[index - 1] ?? id : book.last;
  return { ...book, tabs, last };
}
export function editDesk(book: Desks, id: string, change: Partial<Omit<SavedDesk, "id">>): Desks {
  const rows = book.rows.map(row => row.id === id ? { ...row, ...change } : row);
  if (change.archived === false) return activate({ ...book, rows, folded: book.folded.filter(k => k !== "desks") }, id);
  if (!change.archived) return { ...book, rows };
  const next = closeTab({ ...book, rows }, id);
  return next.last === id ? { ...next, last: next.tabs.at(-1) ?? rows.find(r => !r.archived)?.id ?? null } : next;
}
export function reorder(book: Desks, list: "tabs" | "rows", id: string, to: string): Desks {
  const ids = list === "tabs" ? book.tabs : book.rows.map(row => row.id);
  const a = ids.indexOf(id), b = ids.indexOf(to);
  if (a < 0 || b < 0 || a === b) return book;
  const move = <T,>(items: T[]) => {
    const copy = items.slice();
    copy.splice(b, 0, ...copy.splice(a, 1));
    return copy;
  };
  return list === "tabs" ? { ...book, tabs: move(book.tabs) } : { ...book, rows: move(book.rows) };
}

export function copyLayout(from: string, to: string, desk = readDesk(from)): void {
  keepDesk(to, desk);
  keepShare(to, readShare(from));
  const places = readValue("zirma.desk." + from + ".places");
  if (Array.isArray(places)) writeValue("zirma.desk." + to + ".places", places);
}
/** The desks this device kept by itself before they were pages of the folder: its directory, or the one desk a goal had
 * before v0.9, which has no name. Null when there were none. `scope` is where a desk's layout is kept. */
export function oldDesks(goal: string): { book: Desks; scope(id: string): string } | null {
  const book = parseDesks(readValue(directory(goal)));
  if (book) return book.rows.length ? { book, scope: id => deskScope(goal, id) } : null;
  const old = readDesk(goal);
  if (!inUse(old) && !old.talks.length && !old.links.length && !Object.keys(old.near).length) return null;
  return { book: addDesk(emptyDesks(), "first", ""), scope: () => goal };
}
export function moveAcrossDesks(goal: string, book: Desks, current: string, from: string, to: string) {
  for (const row of book.rows) {
    const scope = deskScope(goal, row.id);
    placesMoved(scope, from, to);
    if (scope === current) continue;
    const old = readDesk(scope), next = movedTo(old, from, to);
    if (next !== old) keepDesk(scope, next);
  }
}
/** Reading a desk counts as a visit, regardless of file modification times. */
const visits = "zirma.desks.recent";
export function recentDesks(): { goal: string; id: string | null }[] {
  const value = readValue(visits);
  return Array.isArray(value) ? value.filter(one => one && typeof one.goal === "string" && (one.id === null || typeof one.id === "string")) : [];
}
export function visited(goal: string, id: string | null) {
  writeValue(visits, [{ goal, id }, ...recentDesks().filter(one => one.goal !== goal || one.id !== id)].slice(0, 24));
}
