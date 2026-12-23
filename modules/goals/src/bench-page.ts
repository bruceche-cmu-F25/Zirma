/** How a thing's workbenches are written (docs/design/desk.md §17.7): each is a page under the folder's cover, `工作台/<its name>.md`, with
 * an id that never changes and one `links` block of what is on it: pages of the notes, web pages and conversations.
 *
 * ---
 * zirma-bench: b3f2a9c81d04e
 * created: 2026-12-23
 * next: 从第三行接着推
 * ---
 * ```zirma
 * widget: links
 * - 目标/学机器学习/反向传播.md
 * - https://course.example.edu/lecture-9
 * - zirma://chat/8f2c
 * ```
 *
 * Which bench is under which is which folder its page is in, as with any page of the notes; the order is one line of
 * the cover (`benches: b3f…, b81…`), by which each level is sorted. What a device has open, how wide, and where it was
 * read to is that device's own and never comes here. The pages are the truth; `goal_goals.benches` is the index of
 * them, read again with the folder (domain.ts `indexGoals`). What the user does to them is benches.ts. */
import { existsSync, readdirSync } from "node:fs";
import { localDate, newId, type Migration, type World } from "@zirma/module-kit";
import { type Library, type NotesPages, safeName } from "@zirma/module-notes";
import { benchText, kindNow, linksOf, newWidget, parsePage, setProperty, widgetOf, withLink, writeLink, type DoorTo } from "@zirma/module-notes/markdown";
import type { BenchItem, GoalBench } from "./types.ts";

export const BENCHES_MIGRATIONS: Migration[] = [{
  id: "goal:4",
  sql: "ALTER TABLE goal_goals ADD COLUMN benches TEXT NOT NULL DEFAULT '[]';",
}];

/** The property of a bench's page that makes it one: its id. A page there without it is a page like any other. */
const ID = "zirma-bench";
/** The property of the cover that says the benches' order. */
const ORDER = "benches";
/** What the page of a bench with no name, or with one no file can have, is called. */
export const UNNAMED = { zh: "桌面", en: "Desk" } as const;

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

const doorOf = (item: BenchItem): DoorTo => (item.kind === "page" ? { kind: "page", target: item.page } : item);
/** Two addresses that open the same page, written two ways. */
const sameUrl = (a: string, b: string) => { try { return new URL(a).href === new URL(b).href; } catch { return a === b; } };
export const sameItem = (a: BenchItem, b: BenchItem): boolean =>
  a.kind === "page" ? b.kind === "page" && a.page === b.page : a.kind === "web" ? b.kind === "web" && sameUrl(a.url, b.url) : b.kind === "chat" && a.id === b.id;

/** A page a row names, by its path in the notes. Zirma writes the whole path; one written by hand may be the path in
 * the thing's folder, as on the cover. */
function pageNamed(library: Library, folder: string, target: string): string {
  const there = (page: string) => { try { return existsSync(library.file(page)); } catch { return false; } };
  return !there(target) && (there(`${folder}/${target}`) || !target.includes("/")) ? `${folder}/${target}` : target;
}

/** What a bench's page says is on it, in its order; a row that leads nowhere is left out and stays in the file. */
export function itemsOf(library: Library, folder: string, text: string): BenchItem[] {
  return parsePage(text).blocks.flatMap(({ block }) => {
    const widget = widgetOf(block);
    if (!widget || kindNow(widget.kind) !== "links") return [];
    return linksOf(widget).map(({ link: { to } }): BenchItem => (to.kind === "page" ? { kind: "page", page: pageNamed(library, folder, to.target) } : to));
  });
}

/** A new bench's page. */
export function benchPageText(input: { id: string; name: string; next: string; archived: boolean; items: readonly BenchItem[] }, title: string): string {
  const rows = input.items.filter((item, at) => input.items.findIndex((one) => sameItem(one, item)) === at)
    .map((item) => writeLink({ name: "", to: doorOf(item), pin: false }));
  const text = `---\n${ID}: ${input.id}\ncreated: ${localDate()}\n---\n${benchText([newWidget("links", { rows })])}`;
  return withName(withSaid(text, input), title, input.name);
}

/** The page with its 「下次」 and whether it is archived as the user has them now; what is not named stays. */
export function withSaid(text: string, change: { next?: string; archived?: boolean }): string {
  let out = text;
  if (change.next !== undefined) out = setProperty(out, "next", change.next.trim() || null);
  if (change.archived !== undefined) out = setProperty(out, "archived", change.archived ? "yes" : null);
  return out;
}

/** The page with these after what is on it; the ones there already are passed over. */
export function withItems(library: Library, folder: string, text: string, items: readonly BenchItem[]): string {
  let out = text;
  for (const item of items) {
    if (itemsOf(library, folder, out).some((one) => sameItem(one, item))) continue;
    out = withLink(out, { name: "", to: doorOf(item), pin: false }, sameUrl) ?? out;
  }
  return out;
}

/* ── The folder ── */

interface BenchFile { bench: GoalBench; created: string; fp: string; text: string }

/** Every bench's page under these pages (the cover, in either language), each after the one whose folder it is in. */
function benchFiles(library: Library, under: string, parent: string | null): BenchFile[] {
  let entries: Array<{ name: string; dir: boolean }>;
  try {
    entries = readdirSync(library.folder(under), { withFileTypes: true }).filter((entry) => !entry.name.startsWith(".")).map((entry) => ({ name: entry.name, dir: entry.isDirectory() }));
  } catch { return []; }
  const pages = new Set(entries.flatMap(({ name, dir }) => (dir ? [name] : /\.md$/i.test(name) ? [name.slice(0, -3)] : [])));
  return [...pages].sort((a, b) => a.localeCompare(b)).flatMap((title) => {
    const page = `${under}/${title}`;
    const read = library.read(page);
    const props = read ? parsePage(read.text).front?.props : undefined;
    const id = props?.[ID];
    if (!read || !id || !/^[\w-]{1,64}$/.test(id)) return benchFiles(library, page, parent);
    const bench: GoalBench = { id, name: nameOf(title, said(props.name)), next: said(props.next), archived: /^(yes|true)$/i.test(props.archived ?? ""), parent, page };
    return [{ bench, created: props.created ?? "", fp: read.fp, text: read.text }, ...benchFiles(library, page, id)];
  });
}

/** The order a cover says, as ids. */
const orderIn = (cover: string): string[] => (parsePage(cover).front?.props[ORDER] ?? "").split(",").map((id) => id.trim()).filter(Boolean);
export const withOrder = (cover: string, ids: readonly string[]): string => setProperty(cover, ORDER, ids.length ? ids.join(", ") : null);

/** A folder's benches as its pages say them, in the cover's order; the ones it does not name after those, the oldest
 * first. `covers`: the pages the cover may be; `cover`: its words. A page copied in the Finder carries the id of the
 * one it was copied from: the page the index has by that id (`known`) keeps it, and the other gets one of its own. */
export function readBenches(world: World, notes: NotesPages, folder: { covers: readonly string[]; cover: string | null; known: ReadonlyMap<string, string> }): GoalBench[] {
  const { library } = notes.library(world);
  const read = () => folder.covers.flatMap((cover) => benchFiles(library, cover, null));
  let files = read();
  const keeper = new Map<string, string>();
  for (const { bench } of files) if (!keeper.has(bench.id) || folder.known.get(bench.id) === bench.page) keeper.set(bench.id, bench.page);
  const copies = files.filter(({ bench }) => keeper.get(bench.id) !== bench.page);
  if (copies.length) {
    for (const { bench, fp, text } of copies) notes.save(world, { id: bench.page, base: fp, text: setProperty(text, ID, newBenchId()) });
    // Read again: what was under a copy is under its new id. One that could not be written has its turn next time.
    files = read().filter(({ bench }, at, all) => keeper.get(bench.id) === bench.page || all.findIndex((one) => one.bench.id === bench.id) === at);
  }
  const order = new Map(orderIn(folder.cover ?? "").map((id, at) => [id, at]));
  const rank = (id: string) => order.get(id) ?? order.size;
  return files.sort((a, b) => rank(a.bench.id) - rank(b.bench.id) || a.created.localeCompare(b.created) || a.bench.name.localeCompare(b.bench.name)).map(({ bench }) => bench);
}
