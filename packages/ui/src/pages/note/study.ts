/** Lines that came from a file (docs/design/notes-study.md 3.2): a line of the page that ends in a link to a page of
 * a file, `[[第20讲 课件.pdf#page=12|p.12]]`, came from it; every other line is the user's. The file keeps them as
 * written; here they are drawn a shade lighter with a bar on the left (amber for one that says the file disagrees),
 * and the link is a small `p.12` that opens that page's words. Plain rules first, read by a test without an editor. */
import type { Node as PmNode } from "prosemirror-model";
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { schema } from "./schema.ts";

const FILE_TARGET = /\.(pdf|txt)$/i;

/** A link's target as a file and a page of it: `Attachments/x.pdf#page=12` → { name, page: 12 }. Null for a link to
 * a page of the notes, or to a file that is not a PDF or text file. */
export function fileTarget(target: string): { name: string; page: number | null } | null {
  const [name, rest = ""] = target.split("#");
  if (!FILE_TARGET.test(name.trim())) return null;
  const page = /(?:^|&)page=(\d+)/.exec(rest)?.[1];
  return { name: name.trim(), page: page ? Number(page) : null };
}

/** The words a line from a file starts with when it says the file disagrees with the user's line above it: the
 * product's own words, the ones the merge is told to use (modules/notes merge.ts), in each language. */
const DISAGREES = /^\s*(对不上[：:]|Disagrees:)/;

/** Whether a block came from a file: its last link (with nothing but spaces after it) is to a file, not embedded. */
export function fromFile(block: PmNode): boolean {
  if (!block.isTextblock) return false;
  for (let index = block.childCount - 1; index >= 0; index--) {
    const child = block.child(index);
    if (child.isText && !child.text?.trim()) continue;
    return child.type === schema.nodes.wiki && !child.attrs.embed && !!fileTarget(child.attrs.target as string);
  }
  return false;
}

export const disagrees = (block: PmNode): boolean => DISAGREES.test(block.textContent);

/** How many of the page's lines are the user's, and how many came from files. Headings are the page's structure and
 * are counted as neither (a merge adds some); blank lines and lines that only embed a file neither. */
export function countLines(doc: PmNode): { mine: number; from: number } {
  let mine = 0, from = 0;
  doc.forEach((block) => {
    if (!block.isTextblock || block.type === schema.nodes.heading || !block.textContent.trim()) return;
    if (fromFile(block)) from++;
    else if (!(block.childCount === 1 && block.firstChild?.type === schema.nodes.wiki && block.firstChild.attrs.embed)) mine++;
  });
  return { mine, from };
}

/** A line that came from a file, as the page's Markdown has it (the same rule as the module's merge.ts). */
const FROM_FILE_LINE = /(?<!!)\[\[[^\]\n]*\.(?:pdf|txt)(?:#[^\]\n]*)?(?:\|[^\]\n]*)?\]\]\s*$/i;

/** How many lines of a page's Markdown came from files, and how many are the user's (as `countLines`: headings,
 * blank lines, properties and lines that only embed a file left out). */
export function countText(text: string): { mine: number; from: number } {
  let mine = 0, from = 0;
  for (const line of text.replace(/^\uFEFF?---\n[\s\S]*?\n---\n?/, "").split(/\r?\n/)) {
    const said = line.trim();
    if (!said.replace(/!\[\[[^\]\n]+\]\]/g, "").trim() || /^(`{3,}|~{3,}|#{1,6}\s)/.test(said)) continue;
    if (FROM_FILE_LINE.test(said)) from++; else mine++;
  }
  return { mine, from };
}

export const studyKey = new PluginKey("note-study");

/** Marks each line from a file, so it can be drawn apart (and folded away by "only mine"). */
export function studyPlugin(): Plugin {
  const mark = (doc: PmNode) => {
    const marks: Decoration[] = [];
    doc.forEach((block, offset) => {
      if (!fromFile(block)) return;
      marks.push(Decoration.node(offset, offset + block.nodeSize, { class: disagrees(block) ? "nt-from nt-from-warn" : "nt-from" }));
    });
    return DecorationSet.create(doc, marks);
  };
  return new Plugin({
    key: studyKey,
    state: { init: (_config, state) => mark(state.doc), apply: (tr, set) => (tr.docChanged ? mark(tr.doc) : set) },
    props: { decorations: (state) => studyKey.getState(state) as DecorationSet },
  });
}

/* ── A batch of files put on a page (notes-study.md 4): what each file is likely to be ── */

/** The lecture number a file or page name carries: `第3讲`, `第 03 课`, `L03`, `lecture04_x`, `week 5`, `06 决策树`.
 * Null when it carries none. */
export function lectureNumber(name: string): number | null {
  const base = name.replace(/\.[A-Za-z0-9]{1,8}$/, "");
  const said = /第\s*0*(\d{1,3})\s*[讲課课章节周回]/.exec(base)
    ?? /(?:^|[^A-Za-z])(?:lecture|lect|lec|week|wk|chapter|ch|session|class|unit|l|w)[\s._-]*0*(\d{1,3})(?![0-9])/i.exec(base)
    ?? /^0*(\d{1,3})(?=[\s._-]|$)/.exec(base);
  return said ? Number(said[1]) : null;
}

/** The name a page for a file starts with: the lecture's number said the way the app speaks, then the rest of the
 * file's name in words. The user can change it in the list. */
export function guessTitle(file: string, locale: "zh" | "en"): string {
  const base = file.replace(/\.[A-Za-z0-9]{1,8}$/, "");
  const n = lectureNumber(file);
  const rest = base
    .replace(/第\s*0*\d{1,3}\s*[讲課课章节周回]/, " ")
    .replace(/(?:^|(?<=[^A-Za-z]))(?:lecture|lect|lec|week|wk|chapter|ch|session|class|unit|l|w)[\s._-]*0*\d{1,3}(?![0-9])/i, " ")
    .replace(/^0*\d{1,3}(?=[\s._-]|$)/, " ")
    .replace(/[_.-]+/g, " ").replace(/\s+/g, " ").trim();
  if (n === null) return rest || base;
  return `${locale === "zh" ? `第 ${n} 讲` : `Lecture ${n}`}${rest ? ` ${rest}` : ""}`;
}

/** The page among `pages` (names) that carries the same lecture number as the file; null for none, or for two. */
export function matchPage(file: string, pages: ReadonlyArray<{ id: string; title: string }>): string | null {
  const n = lectureNumber(file);
  if (n === null) return null;
  const same = pages.filter((page) => lectureNumber(page.title) === n);
  return same.length === 1 ? same[0].id : null;
}

/** Files in lecture order: by number, then those without one by name. */
export function byLecture<T extends { name: string }>(files: readonly T[]): T[] {
  return [...files].sort((a, b) => (lectureNumber(a.name) ?? 1e6) - (lectureNumber(b.name) ?? 1e6) || a.name.localeCompare(b.name));
}
