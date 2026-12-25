/** How a thing's own lists are written (docs/design/desk.md §17.7), all as rows of `links` blocks.
 *
 * A workbench is a name for two things side by side: a page under the folder's cover, `工作台/<its name>.md`, with an id
 * that never changes and one block of exactly those two, the left one first. The main thread is `zirma://chat/main`, so
 * the row still leads there after the user started it anew.
 *
 * ---
 * zirma-bench: b3f2a9c81d04e
 * created: 2026-12-23
 * ---
 * ```zirma
 * widget: links
 * - 目标/学机器学习/反向传播.md
 * - https://course.example.edu/lecture-9
 * ```
 *
 * The cover itself lists what the thing has that is not a page of its folder (web pages, pages of the notes from
 * elsewhere, conversations), and what the user keeps at hand (`| pin`), each in its own order (`thingsOf`). The benches'
 * order is one line of it (`benches: b3f…, b81…`).
 *
 * What a device has open, how wide, and where it was read to is that device's own and never comes here. The pages are
 * the truth; `goal_goals.benches` is the index of the benches, read again with the folder (domain.ts `indexGoals`).
 * What the user does to them is benches.ts. */
import { existsSync, readdirSync } from "node:fs";
import { localDate, newId, Refused, type Migration, type World } from "@zirma/module-kit";
import { type Library, type NotesPages, safeName } from "@zirma/module-notes";
import { asLinks, benchText, kindNow, newWidget, parsePage, readLink, rowsOf, setProperty, WIDGET_LANG, widgetOf, withRows, writeLink, writeWidget, type DeskLink, type DoorTo } from "@zirma/module-notes/markdown";
import { canName, rowUrl, sameItem, type BenchItem, type GoalBench, type GoalThings } from "./types.ts";

export const BENCHES_MIGRATIONS: Migration[] = [{
  id: "goal:4",
  sql: "ALTER TABLE goal_goals ADD COLUMN benches TEXT NOT NULL DEFAULT '[]';",
}];

/** The property of a bench's page that makes it one: its id. A page there without it is a page like any other. */
const ID = "zirma-bench";
/** The property of the cover that says the benches' order. */
const ORDER = "benches";
/** What the page of a bench with no name, or with one no file can have, is called: a workbench, as the pages of the
 * interface call it. The cover has the same name, one level up: it is told by its place, and this one by its id. */
export const UNNAMED = { zh: "工作台", en: "Workbench" } as const;

/** An id for a page that has another's; a device makes its own the same way (desks.ts `newId`). */
const newBenchId = () => `b${newId().replace(/[^A-Za-z0-9]/g, "").slice(-16)}`;
/** A property as it was given to `setProperty`, which writes words with a quote or a backslash in them as JSON. */
function said(value: string | undefined): string {
  if (!value?.includes("\\")) return value ?? "";
  try { return JSON.parse(`"${value}"`) as string; } catch { return value; }
}
export const titleOf = (page: string) => page.slice(page.lastIndexOf("/") + 1);

/* ── The page ── */

/** The name the user gave a bench: the one kept in its page while the file is still called after it, else the file's
 * own (renamed in the Finder, or in another app). */
export function nameOf(title: string, kept: string): string {
  if (!kept) return title;
  const bases = safeName(kept) ? [safeName(kept)] : Object.values(UNNAMED);
  // Whatever its capitals: the file keeps those it was made with (a disk that does not tell them apart would say the
  // name is taken).
  const file = title.toLowerCase();
  return bases.map((base) => base.toLowerCase()).some((base) => file === base || (file.startsWith(`${base} `) && /^\d+$/.test(file.slice(base.length + 1)))) ? kept : title;
}
/** A bench's page with its name kept in it where the file's name does not say it. */
export const withName = (text: string, title: string, name: string) => setProperty(text, "name", title === name ? null : name);

const doorOf = (item: BenchItem): DoorTo => (item.kind === "page" ? { kind: "page", target: item.page } : item.kind === "web" ? { kind: "web", url: rowUrl(item.url) } : item);

/** A page a row names, by its path in the notes. Zirma writes the whole path; one written by hand may be the path in
 * the thing's folder, as on the cover. One that is nowhere is taken as it is written: it was deleted. */
function pageNamed(library: Library, folder: string, target: string): string {
  const there = (page: string) => { try { return existsSync(library.file(page)); } catch { return false; } };
  return !there(target) && there(`${folder}/${target}`) ? `${folder}/${target}` : target;
}

/** A row of a list as the thing it leads to, or null for one Zirma found that the user has not taken. */
function itemOf(library: Library, folder: string, { name, to, found }: DeskLink): BenchItem | null {
  if (found !== undefined) return null;
  return { ...(to.kind === "page" ? { kind: "page" as const, page: pageNamed(library, folder, to.target) } : to), ...(name ? { name } : {}) };
}

/** One row of a page's lists: its words, the thing it leads to (null: none of the user's), and whether it is marked as
 * kept at hand. */
interface Row { text: string; item: BenchItem | null; pin: boolean }
/** A page's lists, each its rows in order. A `doors` block of before is read as the links it is. */
function listsIn(library: Library, folder: string, text: string): Row[][] {
  return parsePage(text).blocks.flatMap(({ block }) => {
    const widget = widgetOf(block);
    if (!widget || kindNow(widget.kind) !== "links") return [];
    return [rowsOf(asLinks(widget)).map((row): Row => { const link = readLink(row); return { text: row, item: link && itemOf(library, folder, link), pin: !!link?.pin }; })];
  });
}
function rowFor(item: BenchItem, pin = false): Row {
  if (item.kind === "page" && !canName(item.page)) throw new Refused("invalid", `No row can lead to ${item.page}`);
  return { text: writeLink({ name: item.name ?? "", to: doorOf(item), pin }), item, pin };
}

/** The page with the rows of its lists as `change` leaves them; every other character stays as it was. A page with no
 * list gets one after everything, once there is a row for it. */
function changingLists(library: Library, folder: string, text: string, change: (lists: Row[][]) => Row[][]): string {
  const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
  const body = text.slice(bom.length), eol = body.includes("\r\n") ? "\r\n" : "\n";
  const fenced = (words: string) => `\`\`\`${WIDGET_LANG}${eol}${words.split("\n").join(eol)}${eol}\`\`\``;
  const was = listsIn(library, folder, body);
  const next = change(was.length ? was : [[]]);
  if (!was.length) {
    const end = body.replace(/\s+$/, "");
    return next[0]?.length ? `${bom}${end}${end ? `${eol}${eol}` : ""}${fenced(newWidget("links", { rows: next[0].map((row) => row.text) }))}${eol}` : text;
  }
  const blocks = parsePage(body).blocks.flatMap((source) => { const widget = widgetOf(source.block); return widget && kindNow(widget.kind) === "links" ? [{ source, widget }] : []; });
  return bom + blocks.reduceRight((out, { source, widget }, nth) => {
    const rows = next[nth].map((row) => row.text);
    if (rows.join("\n") === was[nth].map((row) => row.text).join("\n")) return out;
    return out.slice(0, source.start) + fenced(writeWidget(withRows(asLinks(widget), rows))) + out.slice(source.end);
  }, body);
}

/* ── A workbench's two ── */

/** What a page lists, in its order; a row that leads nowhere is left out and stays in the file. */
export function itemsOf(library: Library, folder: string, text: string): BenchItem[] {
  return listsIn(library, folder, text).flat().flatMap((row) => (row.item ? [row.item] : []))
    .filter((item, at, all) => all.findIndex((one) => sameItem(one, item)) === at);
}

/** The page with exactly these on it, in this order, in its first list. One it holds already keeps its row as it was
 * written; a row that is none of the user's things stays, after them. */
export function holding(library: Library, folder: string, text: string, items: readonly BenchItem[]): string {
  return changingLists(library, folder, text, (lists) => {
    const rows = lists.flat();
    const mine = items.filter((item, at) => items.findIndex((one) => sameItem(one, item)) === at)
      .map((item) => rows.find((row) => row.item && sameItem(row.item, item)) ?? rowFor(item));
    return lists.map((list, nth) => [...(nth ? [] : mine), ...list.filter((row) => !row.item)]);
  });
}

/* ── What the cover lists: what the thing has from outside its folder, and what is at hand (§17.7) ── */

/** Which of the cover's two orders: everything the thing has that is not a page of its folder, or what the user keeps
 * at hand. A web page at hand has a row for each, so putting the one in order leaves the other as it is. */
export type ThingList = "kept" | "hand";

const inFolder = (folder: string, item: BenchItem) => item.kind === "page" && item.page.startsWith(`${folder}/`);
/** Whether a row says its thing is at hand: it is marked so, or it is a page of the folder, which needs no row to be
 * the thing's (§17.8: what the overview listed before is at hand now). */
const atHand = (folder: string, row: Row) => !!row.item && (row.pin || inFolder(folder, row.item));

/** The rows of one of the two lists, by where they stand: one for each thing. For what the thing has, that is its own
 * row, or while it has none the one that says it is at hand (a cover written before the two were apart). */
function rowsIn(folder: string, rows: readonly Row[], list: ThingList): number[] {
  const found: number[] = [];
  rows.forEach((row, at) => {
    if (!row.item || (list === "hand" ? !atHand(folder, row) : inFolder(folder, row.item))) return;
    const before = found.findIndex((one) => sameItem(rows[one].item!, row.item!));
    if (before === -1) found.push(at);
    else if (list === "kept" && rows[found[before]].pin && !row.pin) found[before] = at;
  });
  return found.sort((a, b) => a - b);
}

/** What the cover lists, both ways. */
export function thingsOf(library: Library, folder: string, cover: string): GoalThings {
  const rows = listsIn(library, folder, cover).flat();
  const read = (list: ThingList) => rowsIn(folder, rows, list).map((at) => rows[at].item!);
  return { kept: read("kept"), hand: read("hand") };
}

/** The lists' rows as one, changed by `change`, and back in their blocks: a row stays in the block it was in, and a new
 * one is in the block of the row it was put before, else in the first. */
function changingRows(library: Library, folder: string, cover: string, change: (rows: Row[]) => Row[]): string {
  return changingLists(library, folder, cover, (lists) => {
    const home = new Map(lists.flatMap((list, nth) => list.map((row) => [row, nth] as const)));
    const next = change(lists.flat());
    const out: Row[][] = lists.map(() => []);
    next.forEach((row, at) => out[home.get(row) ?? home.get(next.slice(at).find((one) => home.has(one))!) ?? 0].push(row));
    return out;
  });
}

/** The cover with these in one of its lists, before the thing `before` there, else after all of them; the ones there
 * already are passed over. What is put at hand is the thing's too, by a row of its own: each list has its own order. */
export function withThings(library: Library, folder: string, cover: string, list: ThingList, items: readonly BenchItem[], before?: BenchItem): string {
  const put = (rows: Row[], into: ThingList, item: BenchItem, before?: BenchItem): Row[] => {
    if (into === "kept" && inFolder(folder, item)) return rows;
    const mine = rowsIn(folder, rows, into);
    if (mine.some((at) => sameItem(rows[at].item!, item))) return rows;
    // Said by the name it goes by already, when it has a row in the other list.
    const name = item.name ?? rows.find((row) => row.item && sameItem(row.item, item))?.item?.name;
    const at = (before && mine.find((one) => sameItem(rows[one].item!, before))) ?? rows.length;
    return rows.toSpliced(at, 0, rowFor({ ...item, ...(name ? { name } : {}) }, into === "hand"));
  };
  return changingRows(library, folder, cover, (was) => {
    const theirs = list === "hand" ? items.reduce((rows, item) => put(rows, "kept", item), was) : was;
    return items.reduce((rows, item) => put(rows, list, item, before), theirs);
  });
}

/** The cover without these in one of its lists. Taken off the thing, they are not at hand either; no longer at hand, a
 * web page or a page from elsewhere is still the thing's. */
export function withoutThings(library: Library, folder: string, cover: string, list: ThingList, items: readonly BenchItem[]): string {
  return changingRows(library, folder, cover, (rows) => {
    const gone = (row: Row) => !!row.item && items.some((one) => sameItem(one, row.item!));
    if (list === "kept") return rows.filter((row) => !gone(row) || inFolder(folder, row.item!));
    const own = (item: BenchItem) => rows.some((row) => row.item && !row.pin && sameItem(row.item, item));
    return rows.flatMap((row) => {
      if (!gone(row) || !atHand(folder, row)) return [row];
      return inFolder(folder, row.item!) || own(row.item!) ? [] : [rowFor(row.item!)];
    });
  });
}

/** A cover's lists with a row of its own for everything the thing has: what a cover from before the two orders only marks
 * as at hand gets one, right before that. */
function apart(folder: string, lists: Row[][]): Row[][] {
  const rows = lists.flat(), shared = new Set(rowsIn(folder, rows, "kept").map((at) => rows[at]).filter((row) => row.pin));
  return lists.map((list) => list.flatMap((row) => (shared.has(row) ? [rowFor(row.item!), row] : [row])));
}
/** The cover with these of one of its lists in this order, in the places they have there now; every other row stays
 * where it is. */
export function withThingsInOrder(library: Library, folder: string, cover: string, list: ThingList, items: readonly BenchItem[]): string {
  return changingLists(library, folder, cover, (was) => {
    const lists = apart(folder, was), rows = lists.flat(), mine = rowsIn(folder, rows, list);
    const wanted = items.flatMap((item) => mine.find((at) => sameItem(rows[at].item!, item)) ?? []).filter((at, nth, all) => all.indexOf(at) === nth);
    const places = [...wanted].sort((a, b) => a - b);
    // In that order already: nothing is written.
    if (places.every((place, nth) => place === wanted[nth])) return was;
    const next = rows.slice();
    places.forEach((place, nth) => { next[place] = rows[wanted[nth]]; });
    let from = 0;
    return lists.map((one) => next.slice(from, (from += one.length)));
  });
}

/* ── A bench's page ── */

/** A new bench's page. */
export function benchPageText(input: { id: string; name: string; items: readonly BenchItem[] }, title: string): string {
  const rows = input.items.filter((item, at) => input.items.findIndex((one) => sameItem(one, item)) === at).map((item) => rowFor(item).text);
  const text = `---\n${ID}: ${input.id}\ncreated: ${localDate()}\n---\n${benchText([newWidget("links", { rows })])}`;
  return withName(text, title, input.name);
}

/** The page put away, or taken out again. */
export const withArchived = (text: string, archived: boolean): string => setProperty(text, "archived", archived ? "yes" : null);

/* ── The folder ── */

interface BenchFile { bench: GoalBench; created: string; fp: string; text: string }

/** The pages right under a page, by their names, as the folder has them now. */
export function pagesIn(library: Library, under: string): string[] {
  let entries: Array<{ name: string; dir: boolean }>;
  try {
    entries = readdirSync(library.folder(under), { withFileTypes: true }).filter((entry) => !entry.name.startsWith(".")).map((entry) => ({ name: entry.name, dir: entry.isDirectory() }));
  } catch { return []; }
  return [...new Set(entries.flatMap(({ name, dir }) => (dir ? [name] : /\.md$/i.test(name) ? [name.slice(0, -3)] : [])))].sort((a, b) => a.localeCompare(b)).map((title) => `${under}/${title}`);
}

/** Every bench's page under this one (the cover, in either language), at any depth: one made under another, before the
 * benches were one level, is listed like the rest (§17.8). */
function benchFiles(library: Library, folder: string, under: string): BenchFile[] {
  return pagesIn(library, under).flatMap((page) => {
    const title = titleOf(page);
    const read = library.read(page);
    const props = read ? parsePage(read.text).front?.props : undefined;
    const id = props?.[ID];
    if (!read || !id || !/^[\w-]{1,64}$/.test(id)) return benchFiles(library, folder, page);
    const bench: GoalBench = { id, name: nameOf(title, said(props.name)), archived: /^(yes|true)$/i.test(props.archived ?? ""), items: itemsOf(library, folder, read.text).slice(0, 2), page };
    return [{ bench, created: props.created ?? "", fp: read.fp, text: read.text }, ...benchFiles(library, folder, page)];
  });
}

/** The order a cover says, as ids. */
const orderIn = (cover: string): string[] => (parsePage(cover).front?.props[ORDER] ?? "").split(",").map((id) => id.trim()).filter(Boolean);
export const withOrder = (cover: string, ids: readonly string[]): string => setProperty(cover, ORDER, ids.length ? ids.join(", ") : null);

/** A folder's benches as its pages say them, in the cover's order; the ones it does not name after those, the oldest
 * first. `id`: the folder; `covers`: the pages the cover may be; `cover`: its words. A page copied in the Finder carries the id of the
 * one it was copied from: the page the index has by that id (`known`) keeps it, and the other gets one of its own. */
export function readBenches(world: World, notes: NotesPages, folder: { id: string; covers: readonly string[]; cover: string | null; known: ReadonlyMap<string, string> }): GoalBench[] {
  const { library } = notes.library(world);
  const read = () => folder.covers.flatMap((cover) => benchFiles(library, folder.id, cover));
  let files = read();
  const keeper = new Map<string, string>();
  for (const { bench } of files) if (!keeper.has(bench.id) || folder.known.get(bench.id) === bench.page) keeper.set(bench.id, bench.page);
  const copies = files.filter(({ bench }) => keeper.get(bench.id) !== bench.page);
  if (copies.length) {
    for (const { bench, fp, text } of copies) notes.save(world, { id: bench.page, base: fp, text: setProperty(text, ID, newBenchId()) });
    // One that could not be written has its turn next time.
    files = read().filter(({ bench }, at, all) => keeper.get(bench.id) === bench.page || all.findIndex((one) => one.bench.id === bench.id) === at);
  }
  const order = new Map(orderIn(folder.cover ?? "").map((id, at) => [id, at]));
  const rank = (id: string) => order.get(id) ?? order.size;
  return files.sort((a, b) => rank(a.bench.id) - rank(b.bench.id) || a.created.localeCompare(b.created) || a.bench.name.localeCompare(b.bench.name)).map(({ bench }) => bench);
}
