/** What names a page in the other pages, and how it follows when that page is renamed or moved (docs/design/notes.md
 * 4.4 #5): the `[[links]]` in their words, and the rows of their links components (`Notes on sorting.md | pin`,
 * docs/design/workbench.md §16.4), which are no words of the page and in no index of links. Every way a page is moved
 * in Zirma goes through here: a rename, a move, and either of them taken back or done again (history.ts). */
import type { World } from "@zirma/module-kit";
import { recordStep } from "./history.ts";
import { keptRow, noteKept } from "./layer-store.ts";
import { inZirma, type Library, parentOf } from "./library.ts";
import { linkPage, linkSays, parsePage, type SourceBlock, withRowPages } from "./markdown/index.ts";
import { movedPath } from "./follow.ts";
import { indexOne, pageResolver, pathResolver, type PageResolver } from "./page-index.ts";
import { pageWrites } from "./writes.ts";

/** What names the page before it moves, read then: after the move the names no longer find it. */
export interface Names {
  /** The pages with a link to it in their words. */
  links: readonly string[];
  /** The pages with a component, and which page a row of theirs led to. */
  parts: readonly string[];
  find: PageResolver;
}

/** The pages whose words may hold a component: told by the setting every component begins with. */
function pagesWithParts(world: World): string[] {
  return world.db.prepare("SELECT id FROM note_text WHERE body LIKE '%widget%'").all().map((row) => row.id as string);
}

/** Which page a component's row leads to, from the page it is on: one beside that page or under its folder by its path
 * there, else the page a link of that name finds. A name no link can say (`C# 入门`) is looked up as it is. */
function rowResolver(world: World): PageResolver {
  const link = pageResolver(world), path = pathResolver(world);
  return (target, from) => {
    const resolve = linkSays(target) ? link : path;
    const folder = from ? parentOf(from) : null;
    const near = folder ? `${folder}/${target}` : null;
    const found = near ? resolve(near, from) : null;
    return near && found?.toLowerCase() === near.toLowerCase() ? found : resolve(target, from);
  };
}

/** What names this page, and the pages under it, now. */
export function namesOf(world: World, page: string): Names {
  return {
    links: world.db.prepare("SELECT DISTINCT page FROM note_links WHERE resolved = ?").all(page).map((row) => row.page as string),
    parts: pagesWithParts(world),
    find: rowResolver(world),
  };
}

interface Edit { start: number; end: number; text: string }

/** The links in a block's words that named `from`, naming `to`. `shortName`: its name alone says which page it is. */
function linkEdits(source: SourceBlock, body: string, from: string, to: string, shortName: boolean): Edit[] {
  const { block } = source;
  if (!("content" in block)) return [];
  const edits: Edit[] = [];
  const slice = body.slice(source.start, source.end);
  const title = (id: string) => id.split("/").pop()!;
  let at = 0;
  for (const run of block.content) {
    if (run.t !== "wiki") continue;
    const found = slice.indexOf(run.raw, at);
    if (found === -1) continue;
    at = found + run.raw.length;
    const name = linkPage(run.target);
    const pointsHere = name.toLowerCase() === from.toLowerCase() || name.toLowerCase() === title(from).toLowerCase() || from.toLowerCase().endsWith(`/${name.toLowerCase()}`);
    if (!pointsHere) continue;
    const short = !name.includes("/") && shortName;
    const target = (short ? title(to) : to) + run.target.slice(linkPage(run.target).length === run.target.length ? run.target.length : run.target.search(/[#^]/));
    const raw = `${run.embed ? "!" : ""}[[${target}${run.alias !== undefined ? `|${run.alias}` : ""}]]`;
    if (raw !== run.raw) edits.push({ start: source.start + found, end: source.start + found + run.raw.length, text: raw });
  }
  return edits;
}

/** Pages whose links or rows name the page that went from `from` to `to`, or a page under it, change them to where it
 * is now: only those that would no longer find it. Each page is one save with its own fingerprint; a page that is
 * being changed elsewhere is skipped and reported, never written over. After the move, with the index read again. */
export function relink(world: World, library: Library, names: Names, from: string, to: string): { changed: string[]; skipped: string[] } {
  const move = { from, to, under: true };
  const now = (page: string) => movedPath(page, move) ?? page;
  const links = new Set(names.links.map(now));
  const parts = new Map(names.parts.map((page) => [now(page), page]));
  const titleTo = to.split("/").pop()!;
  const shortName = !world.db.prepare("SELECT count(*) AS n FROM note_pages WHERE lower(title) = lower(?) AND id != ? AND id != ?").get(titleTo, from, to)!.n;
  const find = parts.size ? rowResolver(world) : null;
  /** What a row on `page` says now to lead where it led, or null when it still does (or led nowhere). */
  const rowPage = (page: string, was: string) => (target: string): string | null => {
    const led = names.find(target, was);
    if (!led || !find) return null;
    const there = now(led);
    if (find(target, page) === there) return null;
    const folder = parentOf(page);
    const near = folder && there.startsWith(`${folder}/`) ? there.slice(folder.length + 1) : null;
    return [near, there].find((said) => said && find(said, page) === there) ?? null;
  };
  const changed: string[] = [], skipped: string[] = [];
  for (const page of new Set([...links, ...parts.keys()])) {
    const read = library.read(page);
    if (!read) continue;
    const parsed = parsePage(read.text);
    const was = parts.get(page);
    const edits = parsed.blocks.flatMap((source): Edit[] => {
      if (links.has(page) && "content" in source.block) return linkEdits(source, parsed.body, from, to, shortName);
      const rows = was === undefined ? null : withRowPages(source.block, parsed.body.slice(source.start, source.end), rowPage(page, was));
      return rows === null ? [] : [{ start: source.start, end: source.end, text: rows }];
    });
    if (!edits.length) continue;
    let body = parsed.body;
    for (const edit of edits.sort((a, b) => b.start - a.start)) body = body.slice(0, edit.start) + edit.text + body.slice(edit.end);
    const text = (parsed.bom ? "\uFEFF" : "") + body;
    const saved = pageWrites(world, library).save(page, read.fp, text);
    if ("left" in saved) { skipped.push(page); continue; }
    // A page of Zirma's that followed a rename is still as Zirma left it.
    if (inZirma(page) && keptRow(world, page)?.fp === read.fp) noteKept(world, page, text, saved.written);
    indexOne(world, library, page);
    recordStep(world, page, "links", { from, to }, { before: read.text, after: text });
    changed.push(page);
  }
  return { changed, skipped };
}
