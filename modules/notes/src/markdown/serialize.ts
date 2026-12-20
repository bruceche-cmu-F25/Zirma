/** Writing one block that changed (docs/research/notes-editor.md 3.1). Only changed blocks come here: a block the
 * user did not touch is copied from the file. The forms are fixed (`**`, `*`, `~~`, `==`, `` ` ``,
 * `<span style="color:red">`, `- `), and words are escaped so they read back as the same words, not as markup. */
import { normalizeInline, type Block, type Inline, type Mark, type TextColor } from "./model.ts";

/** What opens and closes around words: a mark's delimiter, or a colour. A colour is outermost, then the marks. */
type Wrap = Exclude<Mark, "code"> | `color:${TextColor}`;

const DELIMITER: Record<Exclude<Mark, "code">, string> = { highlight: "==", strong: "**", em: "*", strike: "~~" };
const STACKED: readonly Exclude<Mark, "code">[] = ["highlight", "strong", "em", "strike"];

/** Stands for a highlight's `==` while a stretch is written, so an `=` of the words beside it can be escaped. */
const EQ = "\u0000==\u0000";

const opener = (wrap: Wrap) => (wrap.startsWith("color:") ? `<span style="color:${wrap.slice(6)}">` : wrap === "highlight" ? EQ : DELIMITER[wrap as Exclude<Mark, "code">]);
const closer = (wrap: Wrap) => (wrap.startsWith("color:") ? "</span>" : wrap === "highlight" ? EQ : DELIMITER[wrap as Exclude<Mark, "code">]);

function wrapsOf(run: Inline | undefined): Wrap[] {
  if (run?.t !== "text") return [];
  const marks = run.marks ?? [];
  return [...(run.color && !marks.includes("code") ? [`color:${run.color}` as const] : []), ...STACKED.filter((mark) => marks.includes(mark))];
}

/** Words as Markdown that reads back as these words. */
export function escapeWords(text: string): string {
  let out = text
    .replace(/[\\`*~$[\]]/g, "\\$&")
    .replace(/<(?=[A-Za-z/!?])/g, "\\<")
    .replace(/&(?=#?\w+;)/g, "\\&")
    .replace(/%%/g, "%\\%")
    // Two equals signs together open or close a highlight, unless white space is on both sides of them (`a == b`).
    .replace(/(?<!=)==(?!=)/g, (pair, at: number, all: string) => (/\s/.test(all[at - 1] ?? "") && /\s/.test(all[at + 2] ?? "") ? pair : "\\=\\="));
  // `_` only where it could open or close emphasis: inside a word it is a plain character.
  out = out.replace(/_/g, (match, at: number, all: string) => (/[\p{L}\p{N}]/u.test(all[at - 1] ?? "") && /[\p{L}\p{N}]/u.test(all[at + 1] ?? "") ? "_" : "\\_"));
  return out;
}

/** What would start a block if it began a line: a heading, a quote, a list item, a setext underline. */
function escapeLineStart(line: string): string {
  return line
    .replace(/^([ \t]*)([#>+-])(?=[ \t]|$|[#=-])/, "$1\\$2")
    // A line of only `=` under words makes them a heading; `==words==` at a line's start is a highlight.
    .replace(/^([ \t]*)(=+[ \t]*)$/, "$1\\$2")
    .replace(/^([ \t]*\d{1,9})([.)])(?=[ \t]|$)/, "$1\\$2");
}

function codeSpan(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((ticks) => ticks.length));
  const fence = "`".repeat(longest + 1);
  const pad = text.startsWith("`") || text.endsWith("`") || (text.startsWith(" ") && text.endsWith(" ") && text.trim()) ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}

function linkTarget(url: string): string {
  return /[\s()<>]/.test(url) ? `<${url.replace(/[<>]/g, (c) => encodeURIComponent(c))}>` : url;
}

/** One stretch of runs with no link change inside: marks and colours opened and closed around the words, white space
 * kept outside the delimiters so they still open and close. */
function marked(runs: readonly Inline[]): string {
  let out = "";
  const open: Wrap[] = [];
  const close = (keep: readonly Wrap[]) => {
    // Closing one closes everything opened after it; those that should stay open are opened again.
    const at = open.findIndex((wrap) => !keep.includes(wrap));
    if (at === -1) return;
    for (const wrap of open.splice(at).reverse()) out += closer(wrap);
  };
  runs.forEach((run, i) => {
    if (run.t !== "text") {
      close([]);
      out += run.raw;
      return;
    }
    const marks = run.marks ?? [];
    const wraps = wrapsOf(run);
    close(wraps);
    const opening = wraps.filter((wrap) => !open.includes(wrap));
    const nextWraps = wrapsOf(runs[i + 1]);
    const closing = open.length + opening.length > 0 && [...open, ...opening].some((wrap) => !nextWraps.includes(wrap));
    let words = run.text;
    let lead = "", tail = "";
    if (opening.length) { lead = /^\s*/.exec(words)![0]; words = words.slice(lead.length); }
    if (closing) { tail = /\s*$/.exec(words)![0]; words = words.slice(0, words.length - tail.length); }
    out += lead;
    for (const wrap of opening) { out += opener(wrap); open.push(wrap); }
    out += marks.includes("code") ? codeSpan(words) : escapeWords(words);
    if (closing) close(nextWraps);
    out += tail;
  });
  close([]);
  // An `=` of the words right beside a highlight's `==` would make it three. One already escaped has an odd number
  // of backslashes before it; after an even number (`\\=`), the backslashes are an escaped backslash and the `=` is not.
  return out
    .replace(/(\\*)=(?=\u0000==\u0000)/g, (all, slashes: string) => (slashes.length % 2 ? all : `${slashes}\\=`))
    .replace(/(\u0000==\u0000)=/g, "$1\\=")
    .replaceAll(EQ, "==");
}

/** Inline runs as Markdown, on one logical line (line breaks inside are kept as they are). The runs are put in their
 * one written form first (`normalizeInline`), so whoever made them, what is written reads back as them. */
export function inlineMarkdown(runs: readonly Inline[]): string {
  const content = normalizeInline(runs);
  let out = "";
  let i = 0;
  while (i < content.length) {
    const run = content[i];
    const href = run.t === "text" ? run.href : undefined;
    let j = i + 1;
    while (j < content.length && content[j].t === "text" && (content[j] as { href?: string }).href === href && href !== undefined) j++;
    if (href === undefined) {
      // Up to the next linked run.
      j = i + 1;
      while (j < content.length && !(content[j].t === "text" && (content[j] as { href?: string }).href !== undefined)) j++;
      out += marked(content.slice(i, j));
    } else {
      out += `[${marked(content.slice(i, j).map((r) => ({ ...r, href: undefined }) as Inline))}](${linkTarget(href)})`;
    }
    i = j;
  }
  // Each line starts as words, not as a block's marker; spaces at a line's start are dropped when it is read (four
  // of them would make it code), and at its end would make a hard break. Lines end in "\n" here; the page's own line
  // ending is put back when the block goes into the file.
  return out.replace(/\r\n?/g, "\n").split("\n").map((line) => line.replace(/^[ \t]+/, "").replace(/[ \t]+$/, "")).map(escapeLineStart).join("\n");
}

const MARKER = /^([-+*]|\d{1,9}[.)])([ \t]+)(\[[ xX]\][ \t]+)?/;

/** The marker of a list item: the one it was written with, when there is one of the same kind. */
export function itemMarker(block: Extract<Block, { kind: "item" }>, written?: string): string {
  const found = written ? MARKER.exec(written) : null;
  const ordered = found ? /\d/.test(found[1]) : false;
  if (found && (block.list === "ordered") === ordered && (block.list === "task") === !!found[3]) {
    if (block.list === "task") return `${found[1]}${found[2]}[${block.checked ? "x" : " "}]${found[3]!.slice(3)}`;
    return found[0];
  }
  if (block.list === "ordered") return `${block.number ?? 1}. `;
  if (block.list === "task") return `- [${block.checked ? "x" : " "}] `;
  return "- ";
}

/** How far a nested list under this item is indented, past the item's own indent. */
export function contentWidth(marker: string): number {
  const found = MARKER.exec(marker);
  return found ? found[1].length + Math.min(found[2].length, 4) : 2;
}

/** One block as Markdown. `written` is the list item's marker in the file, kept when the item stays that kind. */
export function blockMarkdown(block: Block, written?: string): string {
  switch (block.kind) {
    case "paragraph": return inlineMarkdown(block.content);
    case "heading": {
      const words = inlineMarkdown(block.content).replace(/\n+/g, " ").replace(/#+$/, (hashes) => hashes.replace(/#/g, "\\#"));
      return `${"#".repeat(Math.min(6, Math.max(1, block.level)))} ${words}`;
    }
    case "item": {
      const marker = itemMarker(block, written);
      const continued = " ".repeat(contentWidth(marker));
      return marker + inlineMarkdown(block.content).split("\n").join(`\n${continued}`);
    }
    case "quote": return inlineMarkdown(block.content).split("\n").map((line) => `> ${line}`.trimEnd()).join("\n");
    case "code": {
      const longest = Math.max(2, ...(block.text.match(/`{3,}/g) ?? []).map((ticks) => ticks.length));
      const fence = "`".repeat(longest + 1);
      return `${fence}${block.lang}\n${block.text}${block.text.endsWith("\n") || !block.text ? "" : "\n"}${fence}`;
    }
    case "rule": return "---";
    case "table": {
      // A pipe inside a cell is escaped, also in code: GFM reads it as a column break otherwise.
      const cell = (content: readonly Inline[]) => inlineMarkdown(content).replace(/\n+/g, " ").replace(/(?<!\\)\|/g, "\\|").trim() || " ";
      const width = Math.max(1, block.align.length, ...block.rows.map((row) => row.length));
      const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
      const rows = (block.rows.length ? block.rows : [[]]).map((row) => line(Array.from({ length: width }, (_, i) => cell(row[i] ?? []))));
      const rule = line(Array.from({ length: width }, (_, i) => ({ left: ":--", right: "--:", center: ":-:" } as Record<string, string>)[block.align[i] ?? ""] ?? "---"));
      return [rows[0], rule, ...rows.slice(1)].join("\n");
    }
    case "callout": {
      const words = inlineMarkdown(block.content);
      const head = `> [!${block.type}]${block.fold}${block.title ? ` ${block.title.replace(/\n+/g, " ")}` : ""}`;
      return words ? `${head}\n${words.split("\n").map((line) => `> ${line}`.trimEnd()).join("\n")}` : head;
    }
    case "raw": return block.text;
  }
}
