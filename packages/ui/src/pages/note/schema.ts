/** The editor's document (docs/research/notes-editor.md 3.2): one node per top-level block of the page, the same
 * blocks the home node reads (@zirma/module-notes/markdown). A list item is a block with its kind and depth, not a
 * nested list, so each item is written back on its own. What the editor cannot draw is a `raw` block, edited as its
 * source; links to pages and pieces kept as written are single inline nodes. Nothing here knows about saving. */
import { Fragment, Schema, Slice, type Mark as PmMark, type Node as PmNode } from "prosemirror-model";
import { isTextColor, MARKS, normalizeInline, opensSafely, readBlocks, type Block, type EditBlock, type Inline, type TextColor } from "@zirma/module-notes/markdown";
import { ownPicture } from "./ownPicture.ts";

/** Each colour drawn as one of the app's own hues (tokens.css `data-k`, its `--k-text`), so dark mode follows. */
export const COLOR_HUE: Record<TextColor, string> = { gray: "gray", red: "now", orange: "orange", green: "green", blue: "blue", purple: "violet" };

export const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*", parseDOM: [{ tag: "p" }], toDOM: () => ["p", 0] },
    heading: {
      group: "block", content: "inline*", attrs: { level: { default: 1 } }, defining: true,
      parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({ tag: `h${level}`, attrs: { level } })),
      toDOM: (node) => [`h${Math.min(3, node.attrs.level as number) + 1}`, { "data-level": node.attrs.level }, 0],
    },
    item: {
      group: "block", content: "inline*", defining: true,
      attrs: { list: { default: "bullet" }, depth: { default: 0 }, checked: { default: false }, number: { default: 1 } },
      // What it writes is what parseDOM reads back, so an item copied from one page to another keeps its kind, depth
      // and tick (the page itself draws items with ItemView).
      toDOM: (node) => ["div", {
        class: `nt-item nt-${node.attrs.list}`, "data-nt-item": node.attrs.list, "data-depth": node.attrs.depth,
        "data-number": node.attrs.number, "data-checked": node.attrs.list === "task" ? String(node.attrs.checked) : undefined,
      }, ["div", { class: "nt-item-text" }, 0]],
      // A pasted list arrives flattened (flattenLists): one element per item, with its kind and depth.
      parseDOM: [{
        tag: "div[data-nt-item]",
        getAttrs: (dom) => ({
          list: (dom as HTMLElement).dataset.ntItem, depth: Number((dom as HTMLElement).dataset.depth ?? 0),
          checked: (dom as HTMLElement).dataset.checked === "true", number: Number((dom as HTMLElement).dataset.number ?? 1),
        }),
      }, { tag: "li" }],
    },
    quote: { group: "block", content: "inline*", defining: true, parseDOM: [{ tag: "blockquote" }], toDOM: () => ["blockquote", 0] },
    code_block: {
      group: "block", content: "text*", marks: "", code: true, defining: true, attrs: { lang: { default: "" } },
      parseDOM: [{ tag: "pre", preserveWhitespace: "full" }], toDOM: (node) => ["pre", { "data-lang": node.attrs.lang || undefined }, ["code", 0]],
    },
    rule: { group: "block", parseDOM: [{ tag: "hr" }], toDOM: () => ["div", { class: "nt-rule" }, ["hr"]] },
    // A GFM table: rows of cells of words; the first row is the header. `align` per column.
    table: {
      group: "block", content: "table_row+", isolating: true, attrs: { align: { default: [] } },
      parseDOM: [{ tag: "table" }],
      toDOM: () => ["div", { class: "nt-table" }, ["table", ["tbody", 0]]],
    },
    table_row: { content: "table_cell+", parseDOM: [{ tag: "tr" }], toDOM: () => ["tr", 0] },
    table_cell: { content: "inline*", isolating: true, parseDOM: [{ tag: "td" }, { tag: "th" }], toDOM: () => ["td", 0] },
    // An Obsidian callout of one paragraph: its type and title are attributes, its words the content.
    callout: {
      group: "block", content: "inline*", defining: true, attrs: { type: { default: "note" }, fold: { default: "" }, title: { default: "" } },
      toDOM: (node) => ["div", { class: "nt-callout", "data-type": node.attrs.type }, ["div", { class: "nt-callout-body" }, 0]],
    },
    raw: {
      group: "block", content: "text*", marks: "", code: true, defining: true,
      toDOM: () => ["pre", { class: "nt-raw" }, ["code", 0]],
    },
    text: { group: "inline" },
    wiki: {
      group: "inline", inline: true, atom: true, selectable: true,
      attrs: { target: {}, alias: { default: null }, embed: { default: false }, raw: { default: "" } },
      // A picture copied out of a page (copyPicture.ts) is that picture again; before the atom's rule for any picture.
      parseDOM: [{ tag: "img[src]", priority: 60, getAttrs: (dom) => {
        const own = ownPicture((dom as HTMLElement).getAttribute("src") ?? "");
        const width = Number((dom as HTMLElement).getAttribute("width")) || null;
        return own ? { target: own.target, alias: width ? String(width) : null, embed: true, raw: "" } : false;
      } }],
      toDOM: (node) => ["a", { class: `nt-wiki${node.attrs.embed ? " nt-embed" : ""}`, "data-target": node.attrs.target }, (node.attrs.alias as string | null) ?? (node.attrs.target as string)],
    },
    atom: {
      group: "inline", inline: true, atom: true, selectable: true, attrs: { raw: {} },
      // A picture pasted from a page on the web: kept as `![alt](address)`.
      parseDOM: [{ tag: "img[src]", getAttrs: (dom) => { const src = (dom as HTMLElement).getAttribute("src") ?? ""; return /^https?:/i.test(src) ? { raw: `![${((dom as HTMLElement).getAttribute("alt") ?? "").replace(/[[\]]/g, "")}](${src.replace(/[()\s]/g, encodeURIComponent)})` } : false; } }],
      toDOM: (node) => ["span", { class: "nt-atom", title: node.attrs.raw }, (node.attrs.raw as string).replace(/\r?\n/g, " ")],
    },
  },
  marks: {
    // Our own colours and highlight only (notes-links-chats.md §3): copied within Zirma they stay; words pasted from
    // elsewhere come without theirs, which are of every kind.
    color: {
      attrs: { color: {} },
      parseDOM: [{ tag: "span.nt-c[data-color]", getAttrs: (dom) => { const color = (dom as HTMLElement).dataset.color ?? ""; return isTextColor(color) ? { color } : false; } }],
      toDOM: (mark) => ["span", { class: "nt-c", "data-color": mark.attrs.color, "data-k": COLOR_HUE[mark.attrs.color as TextColor] }, 0],
    },
    highlight: { parseDOM: [{ tag: "mark.nt-hl" }], toDOM: () => ["mark", { class: "nt-hl" }, 0] },
    strong: { parseDOM: [{ tag: "strong" }, { tag: "b" }], toDOM: () => ["strong", 0] },
    em: { parseDOM: [{ tag: "em" }, { tag: "i" }], toDOM: () => ["em", 0] },
    strike: { parseDOM: [{ tag: "s" }, { tag: "del" }], toDOM: () => ["s", 0] },
    code: { parseDOM: [{ tag: "code" }], toDOM: () => ["code", 0], excludes: "_" },
    link: {
      attrs: { href: {} }, inclusive: false,
      // Only addresses that open a page or a mail: a pasted `javascript:` link is kept as its words.
      parseDOM: [{ tag: "a[href]", getAttrs: (dom) => { const href = (dom as HTMLElement).getAttribute("href") ?? ""; return /^(https?:|mailto:)/i.test(href) ? { href } : false; } }],
      // Only an address a page may open is drawn as a link (opensSafely, the rule reading a page uses); any other
      // is plain words, however the mark came to be.
      toDOM: (mark) => opensSafely(mark.attrs.href as string) ? ["a", { href: mark.attrs.href, class: "nt-link", rel: "noopener noreferrer", target: "_blank" }, 0] : ["span", 0],
    },
  },
});

function inlineToPm(content: readonly Inline[]): PmNode[] {
  return content.flatMap((run): PmNode[] => {
    if (run.t === "wiki") return [schema.nodes.wiki.create({ target: run.target, alias: run.alias ?? null, embed: !!run.embed, raw: run.raw })];
    if (run.t === "atom") return [schema.nodes.atom.create({ raw: run.raw })];
    if (!run.text) return [];
    const marks: PmMark[] = (run.marks ?? []).map((name) => schema.marks[name].create());
    if (run.color) marks.push(schema.marks.color.create({ color: run.color }));
    if (run.href !== undefined) marks.push(schema.marks.link.create({ href: run.href }));
    return [schema.text(run.text, marks)];
  });
}

/** The page's blocks as the editor's document; `blanks[i]` empty lines are shown above block i (the file's extra blank
 * lines, as in Obsidian's source view). */
export function blocksToDoc(blocks: readonly Block[], blanks: readonly number[] = []): PmNode {
  const nodes = blocks.flatMap((block, i): PmNode[] => [...Array.from({ length: blanks[i] ?? 0 }, () => schema.nodes.paragraph.create()), toNode(block)]);
  return schema.nodes.doc.create(null, nodes.length ? nodes : [schema.nodes.paragraph.create()]);
}

function toNode(block: Block): PmNode {
  switch (block.kind) {
    case "paragraph": return schema.nodes.paragraph.create(null, inlineToPm(block.content));
    case "heading": return schema.nodes.heading.create({ level: block.level }, inlineToPm(block.content));
    case "item": return schema.nodes.item.create({ list: block.list, depth: block.depth, checked: !!block.checked, number: block.number ?? 1 }, inlineToPm(block.content));
    case "quote": return schema.nodes.quote.create(null, inlineToPm(block.content));
    case "code": return schema.nodes.code_block.create({ lang: block.lang }, block.text ? schema.text(block.text) : null);
    case "rule": return schema.nodes.rule.create();
    case "table": return schema.nodes.table.create({ align: block.align }, block.rows.map((row) => schema.nodes.table_row.create(null, row.map((cell) => schema.nodes.table_cell.create(null, inlineToPm(cell))))));
    case "callout": return schema.nodes.callout.create({ type: block.type, fold: block.fold, title: block.title }, inlineToPm(block.content));
    case "raw": return schema.nodes.raw.create(null, block.text ? schema.text(block.text) : null);
  }
}

function pmToInline(node: PmNode): Inline[] {
  const out: Inline[] = [];
  node.forEach((child) => {
    if (child.type === schema.nodes.wiki) {
      const { target, alias, embed, raw } = child.attrs as { target: string; alias: string | null; embed: boolean; raw: string };
      // A link made in the editor has no source text yet; it is written as `[[target|alias]]`.
      out.push({ t: "wiki", target, ...(alias !== null ? { alias } : {}), ...(embed ? { embed: true } : {}), raw: raw || `${embed ? "!" : ""}[[${target}${alias !== null ? `|${alias}` : ""}]]` });
    } else if (child.type === schema.nodes.atom) out.push({ t: "atom", raw: child.attrs.raw as string });
    else if (child.isText) {
      const marks = MARKS.filter((name) => child.marks.some((mark) => mark.type.name === name));
      const link = child.marks.find((mark) => mark.type === schema.marks.link);
      const color = child.marks.find((mark) => mark.type === schema.marks.color)?.attrs.color as TextColor | undefined;
      out.push({ t: "text", text: child.text!, ...(marks.length ? { marks } : {}), ...(color ? { color } : {}), ...(link ? { href: link.attrs.href as string } : {}) });
    }
  });
  return normalizeInline(out);
}

/** One of the editor's blocks as a page block. */
export function nodeToBlock(node: PmNode): Block | null {
  switch (node.type.name) {
    case "paragraph": return { kind: "paragraph", content: pmToInline(node) };
    case "heading": return { kind: "heading", level: node.attrs.level as number, content: pmToInline(node) };
    case "item": {
      const { list, depth, checked, number } = node.attrs as { list: "bullet" | "ordered" | "task"; depth: number; checked: boolean; number: number };
      return { kind: "item", list, depth, ...(list === "task" ? { checked } : {}), ...(list === "ordered" ? { number } : {}), content: pmToInline(node) };
    }
    case "quote": return { kind: "quote", content: pmToInline(node) };
    case "code_block": return { kind: "code", lang: node.attrs.lang as string, text: node.textContent };
    case "rule": return { kind: "rule" };
    case "table": {
      const rows: Inline[][][] = [];
      node.forEach((row) => { const cells: Inline[][] = []; row.forEach((cell) => cells.push(pmToInline(cell))); rows.push(cells); });
      const width = Math.max(0, ...rows.map((row) => row.length));
      const align = (node.attrs.align as Array<"left" | "right" | "center" | null>) ?? [];
      return { kind: "table", align: Array.from({ length: width }, (_, i) => align[i] ?? null), rows };
    }
    case "callout": return { kind: "callout", type: node.attrs.type as string, fold: node.attrs.fold as "" | "+" | "-", title: node.attrs.title as string, content: pmToInline(node) };
    case "raw": return { kind: "raw", text: node.textContent };
    default: return null;
  }
}

const isEmptyLine = (block: Block) => (block.kind === "paragraph" || block.kind === "quote") && !block.content.some((run) => run.t !== "text" || run.text.trim());

/** The editor's document as the page's blocks. An empty line is not a block (Markdown has no empty paragraph): the
 * empty lines above a block are counted on it (`blankBefore`) and written as blank lines; those at the end go. */
export function docToBlocks(doc: PmNode): EditBlock[] {
  const blocks: EditBlock[] = [];
  let empty = 0;
  doc.forEach((node) => {
    const block = nodeToBlock(node);
    if (!block) return;
    if (isEmptyLine(block)) { empty++; return; }
    blocks.push(blocks.length ? { ...block, blankBefore: empty } : block);
    empty = 0;
  });
  return blocks;
}

/** Pasted HTML made into what the editor holds: table cells hold words only, and lists are flattened. */
export function pastedHTML(html: string): string {
  return markedLines(flattenLists(flattenCells(html)));
}

const CELL_BLOCKS = "p, div, h1, h2, h3, h4, h5, h6, ul, ol, li, blockquote, pre, section, article, header, footer";

/** A cell of a GFM table holds one line of words. A web page's cell often wraps its words in paragraphs (or lists, or
 * headings); left as they are, each would break the table apart, one small table per cell. Their words stay, side
 * by side. */
export function flattenCells(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const cell of doc.body.querySelectorAll("td, th")) {
    for (let block = cell.querySelector(CELL_BLOCKS); block; block = cell.querySelector(CELL_BLOCKS)) {
      const parts: Node[] = [...block.childNodes];
      if (block.previousSibling) parts.unshift(doc.createTextNode(" "));
      block.replaceWith(...parts);
    }
    for (const br of cell.querySelectorAll("br")) br.replaceWith(" ");
  }
  return doc.body.innerHTML;
}

/** Marks other apps put before a list item in plain text: a bullet (Apple Notes, Word, a PDF, a chat app), a box to
 * tick, or a box ticked. Only at the start of a line, before its words. */
const BULLET = "•◦▪▫‣⁃●○■∙";
const BOX = "☐□❑◻";
const TICKED = "☑☒✓✔✅";
const GLYPH_ITEM = new RegExp(`^(\\s*)(?:([${BULLET}])|([${BOX}])|([${TICKED}]))\\s*(?=\\S)`, "u");
/** A box written without a list mark: `[ ] buy milk`, `[x] done`. */
const BARE_BOX = /^(\s*)\[([ xX])\]\s+(?=\S)/;
const LIST_LINE = /^\s*(?:[-*+]|\d+[.)])\s+\S/;
const FENCE = /^\s*(?:```|~~~)/;

/** A line's other-app list mark said in Markdown (`• a` → `- a`, `☐ a` → `- [ ] a`, `☑ a` → `- [x] a`), or the
 * line as it is. Bullets nested by a tab or spaces keep their indent, which Markdown reads as depth. */
function markdownMark(line: string): string {
  const glyph = GLYPH_ITEM.exec(line);
  if (glyph) return `${glyph[1]}${glyph[2] ? "- " : glyph[3] ? "- [ ] " : "- [x] "}${line.slice(glyph[0].length)}`;
  const box = BARE_BOX.exec(line);
  if (box) return `${box[1]}- [${box[2] === " " ? " " : "x"}] ${line.slice(box[0].length)}`;
  return line;
}

/** Pasted plain text, ready to read as Markdown. Lists marked the way other apps mark them become Markdown's lists.
 * A line right after a list item, not indented under it, is a line of its own: a pasted text is read a line at a
 * time, as the editor writes it, so Markdown's "lazy" line is not folded into the item above. Code is left alone. */
export function pastedMarkdown(text: string): string {
  const out: string[] = [];
  let code = false;
  let listAbove = false;
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (FENCE.test(raw)) { code = !code; out.push(raw); listAbove = false; continue; }
    if (code) { out.push(raw); continue; }
    const line = markdownMark(raw);
    const item = LIST_LINE.test(line);
    if (listAbove && !item && line.trim() && !/^\s/.test(line)) out.push("");
    out.push(line);
    if (item) listAbove = true;
    else if (!line.trim() || !/^\s/.test(line)) listAbove = false;
  }
  return out.join("\n");
}

const MARKDOWN = [
  new RegExp(`^\\s*(?:[${BULLET}${BOX}${TICKED}]\\s*\\S|\\[[ xX]\\]\\s+\\S)`, "mu"), // another app's list item
  /^#{1,6}\s+\S/m, // a heading
  /^\s*(?:[-*+]|\d+[.)])\s+\S/m, // a list item
  /^\s*>\s?\S/m, // a quote
  /^\s*(?:```|~~~)/m, // a code fence
  /^\s*\|.*\|\s*$/m, // a table row
  /\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~/, // bold or struck words
  /`[^`\n]+`/, // code in a line
  /\[[^\]\n]+\]\([^)\s]+\)/, // a link
  /!?\[\[[^\]\n]+\]\]/, // a link to a page
  /==[^\s=](?:[^=\n]*[^\s=])?==/, // highlighted words (not `a == b`)
  /<span style="color:[a-z]+">/, // coloured words, as the editor writes them
];

/** Plain text that was written as Markdown (copied from a chat, a README, an editor): pasted, it is read as Markdown,
 * so `**words**` come in bold instead of as stars. */
export const looksLikeMarkdown = (text: string) => MARKDOWN.some((pattern) => pattern.test(text));

/** Markdown read into the editor's blocks, ready to paste. A first or last block of words joins the line it lands on. */
export function markdownSlice(text: string): Slice {
  const doc = blocksToDoc(readBlocks(pastedMarkdown(text)));
  const open = (node: PmNode | null) => (node?.isTextblock ? 1 : 0);
  return new Slice(doc.content, open(doc.firstChild), open(doc.lastChild));
}

/** Plain text as words only: one block per line, nothing in it read as Markdown, and the formatting at the cursor not
 * put on it. */
export function wordsSlice(text: string): Slice {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").filter((line) => line.trim());
  const blocks = lines.map((line) => schema.nodes.paragraph.create(null, schema.text(line)));
  return new Slice(Fragment.from(blocks.length ? blocks : [schema.nodes.paragraph.create()]), 1, 1);
}

/** Pasted plain text: read as Markdown if it was written as Markdown, else its words. */
export const textSlice = (text: string): Slice => looksLikeMarkdown(text) ? markdownSlice(text) : wordsSlice(text);

/** Pasted HTML with its lists flattened into what the editor holds: one block per item, with its kind (bullet,
 * numbered, to-do), its depth, and, for a to-do, whether it is done. Nested lists inside an item come after it. */
export function flattenLists(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const flatten = (list: Element, depth: number): Element[] => {
    const ordered = list.tagName === "OL";
    let number = Number(list.getAttribute("start") ?? 1) || 1;
    const out: Element[] = [];
    for (const li of [...list.children].filter((child) => child.tagName === "LI")) {
      const tick = tickOf(li, list);
      const item = doc.createElement("div");
      item.dataset.ntItem = tick ? "task" : ordered ? "ordered" : "bullet";
      item.dataset.depth = String(depth);
      item.dataset.number = String(number++);
      if (tick) { item.dataset.checked = String(tick.checked); tick.box?.remove(); }
      const nested: Element[] = [];
      for (const child of [...li.childNodes]) {
        const tag = child.nodeType === 1 ? (child as Element).tagName : "";
        if (tag === "UL" || tag === "OL") nested.push(...flatten(child as Element, depth + 1));
        else if (tag === "P" || tag === "DIV") item.append(...child.childNodes, " ");
        else item.append(child);
      }
      // An item whose words begin with a box (`☐ `, `[x] `) is a to-do; a bullet written into the words goes.
      const said = tick ? null : stripMark(item);
      if (said === "open" || said === "ticked") { item.dataset.ntItem = "task"; item.dataset.checked = String(said === "ticked"); }
      out.push(item, ...nested);
    }
    return out;
  };
  for (const list of [...doc.body.querySelectorAll("ul, ol")].filter((list) => !list.parentElement?.closest("ul, ol"))) list.replaceWith(...flatten(list, 0));
  return doc.body.innerHTML;
}

/** Whether a pasted list item is a to-do, and whether it is done. Apps say so in their own ways: a checkbox input (a
 * web page, GitHub), `role="checkbox"` with `aria-checked` (Google Docs), or a class naming a checkbox or a checklist
 * (Notion, Apple Notes), "checked" or "on" for done. The element drawing the box, if any, goes. */
function tickOf(li: Element, list: Element): { checked: boolean; box: Element | null } | null {
  const input = li.querySelector(":scope > input[type=checkbox], :scope > p > input[type=checkbox], :scope > div > input[type=checkbox], :scope > label > input[type=checkbox]") as HTMLInputElement | null;
  if (input) return { checked: input.checked || input.hasAttribute("checked"), box: input };
  const aria = li.getAttribute("aria-checked");
  if (aria !== null) return { checked: aria === "true", box: null };
  const box = li.querySelector(":scope > [class*=checkbox], :scope > * > [class*=checkbox], :scope > [role=checkbox]");
  if (box) {
    const said = `${box.getAttribute("class") ?? ""} ${box.getAttribute("aria-checked") ?? ""}`;
    return { checked: /checkbox-on|\bchecked\b|\btrue\b/.test(said) && !/unchecked|checkbox-off/.test(said), box };
  }
  const named = `${li.getAttribute("class") ?? ""} ${list.getAttribute("class") ?? ""}`;
  if (/check|to-?do|task/i.test(named)) return { checked: /(?:^|\s)(?:checked|done|completed)(?:\s|$)/i.test(li.getAttribute("class") ?? ""), box: null };
  return null;
}

/** Takes the list mark another app wrote as the first words of a block (`• `, `☐ `, `☑ `, `[ ] `) off them, and says
 * which it was; null when the words begin with none. */
function stripMark(block: Element): "ticked" | "open" | "bullet" | null {
  const walker = block.ownerDocument.createTreeWalker(block, 4 /* NodeFilter.SHOW_TEXT */);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const words = node.nodeValue ?? "";
    if (!words.trim()) continue;
    const glyph = GLYPH_ITEM.exec(words) ?? BARE_BOX.exec(words);
    if (!glyph) return null;
    node.nodeValue = words.slice(glyph[0].length);
    return glyph.length > 3 ? (glyph[2] ? "bullet" : glyph[3] ? "open" : "ticked") : glyph[2] === " " ? "open" : "ticked";
  }
  return null;
}

/** Paragraphs another app wrote as list items. Word marks each with `mso-list` (its level, and the mark in a span
 * that only Word shows); other apps start the words with a bullet or a box. Each becomes one item. */
export function markedLines(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const block of [...doc.body.querySelectorAll("p, div")]) {
    if (block.closest("[data-nt-item], td, th") || block.querySelector("p, div, ul, ol, table, h1, h2, h3, h4, h5, h6, blockquote, pre")) continue;
    const word = /mso-list:\s*\S+\s+level(\d+)/i.exec(block.getAttribute("style") ?? "");
    let kind: string | null = null;
    let checked = false;
    if (word) {
      const mark = block.querySelector("[style*='mso-list:Ignore' i], [style*='mso-list: Ignore' i]");
      const said = (mark?.textContent ?? "").trim();
      mark?.remove();
      kind = /^\d+[.)]$/.test(said) ? "ordered" : "bullet";
    } else {
      const said = stripMark(block);
      if (!said) continue;
      kind = said === "bullet" ? "bullet" : "task";
      checked = said === "ticked";
    }
    const item = doc.createElement("div");
    item.dataset.ntItem = kind;
    item.dataset.depth = String(word ? Math.max(0, Number(word[1]) - 1) : 0);
    if (kind === "task") item.dataset.checked = String(checked);
    item.append(...block.childNodes);
    block.replaceWith(item);
  }
  return doc.body.innerHTML;
}
