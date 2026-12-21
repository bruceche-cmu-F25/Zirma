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

/** Marks whose delimiters Markdown reads by the characters on either side (`**`, `*`, `~~`): next to punctuation on
 * the inside, they open or close only with white space or punctuation on the outside. `==` is read more loosely
 * (highlight.ts), so it is not among them. */
const FLANKED: readonly Mark[] = ["strong", "em", "strike"];

/** What a character counts as beside a delimiter, as Markdown classifies it (white space, punctuation or symbol,
 * anything else). The start and end of a line are white space. */
type Side = "space" | "punct" | "word";
const sideOf = (ch: string | undefined): Side => (ch === undefined || /\s/u.test(ch) ? "space" : /[\p{P}\p{S}]/u.test(ch) ? "punct" : "word");

/** A piece of a stretch while marks are fitted: one character of words, or a run written whole (code, a link to a
 * page, something kept as written). */
type Piece = Inline & { whole?: boolean };

/** Runs in the form Markdown can write and read back (docs/design/notes-seams.md §3.3): their one written form
 * (`normalizeInline`), and then a mark that would open or close between a word and punctuation (`这是**“重点”**吗`,
 * read back as two asterisks and words) is taken off that punctuation, so it is written inside it (`这是“**重点**”吗`):
 * quotes and brackets lose the mark, the words keep it. Punctuation that is all a mark covers loses the mark, and so
 * does white space where a delimiter would stand. Only punctuation, code and white space ever lose one; words never
 * do. What the read-back check compares a written block with (compose.ts). */
export function writableInline(content: readonly Inline[]): Inline[] {
  const runs = normalizeInline(content);
  if (!runs.some((run) => run.t === "text" && run.marks?.some((mark) => mark !== "code"))) return runs;
  const pieces: Piece[] = runs.flatMap((run): Piece[] => (run.t !== "text" || run.marks?.includes("code") ? [{ ...run, whole: true }] : [...run.text].map((text) => ({ ...run, text }))));
  // How the written text goes on beside piece `at`, on its `side` (-1 before, 1 after): the next character of words,
  // or the punctuation of what stands between (a colour's tags, a link's brackets, a code span's backticks).
  const beside = (at: number, side: -1 | 1): Side => {
    const piece = pieces[at], other = pieces[at + side];
    if (!other) return "space";
    if (other.t === "atom") return sideOf(side < 0 ? other.raw.at(-1) : other.raw[0]);
    if (other.t !== "text" || piece.t !== "text" || other.whole || other.color !== piece.color || other.href !== piece.href) return "punct";
    return sideOf(other.text);
  };
  const inner = (piece: Piece): Side => (piece.whole ? "punct" : sideOf((piece as { text: string }).text));
  const holds = (piece: Piece | undefined, mark: Mark, like: Piece): piece is Piece & { t: "text" } =>
    piece?.t === "text" && !!piece.marks?.includes(mark) && piece.color === (like as { color?: string }).color && piece.href === (like as { href?: string }).href;
  const spanStart = (at: number, mark: Mark) => {
    let k = at;
    while (holds(pieces[k - 1], mark, pieces[at])) k--;
    return k;
  };
  const others = (piece: Piece & { t: "text" }) => (piece.marks ?? []).filter((one) => one !== "strike").join();
  for (let changed = true; changed;) {
    changed = false;
    for (const mark of ["highlight", ...FLANKED] as const) {
      for (let start = 0; start < pieces.length; start++) {
        const first = pieces[start];
        if (!holds(first, mark, first) || holds(pieces[start - 1], mark, first)) continue;
        let end = start;
        while (holds(pieces[end + 1], mark, first)) end++;
        // Where the writer opens and closes this mark (`marked`): at both ends, and where it closes the mark and opens
        // it again inside the stretch: `~~` wherever another mark starts or ends, as it stays innermost (beside the
        // other mark's delimiters, which are punctuation); `*` or `**` where the other of the two, opened before it,
        // ends, the asterisks closing both and opening this one again in one row between the words on either side.
        const opening: Array<[at: number, outside: Side]> = [[start, beside(start, -1)]];
        const closing: Array<[at: number, outside: Side]> = [[end, beside(end, 1)]];
        for (let k = start; k < end; k++) {
          const here = pieces[k] as Piece & { t: "text" }, next = pieces[k + 1] as Piece & { t: "text" };
          if (mark === "strike" && others(here) !== others(next)) { closing.push([k, "punct"]); opening.push([k + 1, "punct"]); }
          const other = mark === "strong" ? "em" : mark === "em" ? "strong" : undefined;
          if (other && holds(here, other, here) && !holds(next, other, here) && spanStart(k, other) < start) {
            closing.push([k, inner(next)]);
            opening.push([k + 1, inner(here)]);
          }
        }
        const off = new Set<number>();
        // White space where a delimiter goes is not marked: it is written outside the delimiters, which then stand
        // next to words or punctuation (one of white space alone would close around nothing, or after a space).
        for (const [at] of [...opening, ...closing]) if (inner(pieces[at]) === "space") off.add(at);
        if (!off.size && mark !== "highlight") {
          for (const [at, outside] of [...opening, ...closing]) if (inner(pieces[at]) === "punct" && outside === "word") off.add(at);
        }
        for (const at of off) {
          const { marks: old, ...piece } = pieces[at] as Piece & { t: "text" };
          const marks = old!.filter((one) => one !== mark);
          pieces[at] = marks.length ? { ...piece, marks } : piece;
          changed = true;
        }
      }
    }
  }
  return normalizeInline(pieces.map(({ whole: _whole, ...piece }) => piece as Inline));
}

/** One stretch of runs with no link change inside: marks and colours opened and closed around the words, white space
 * kept outside the delimiters so they still open and close. A colour is opened before the marks of the same words and
 * closed after them, so a delimiter never stands right outside `</span>`, where `**` before a word could not close.
 * `bracketAfter`: a link's `[` comes right after the stretch. */
function marked(runs: readonly Inline[], bracketAfter = false): string {
  let out = "";
  const open: Wrap[] = [];
  const close = (keep: readonly Wrap[]) => {
    // Closing one closes everything opened after it; those that should stay open are opened again.
    const at = open.findIndex((wrap) => !keep.includes(wrap));
    if (at === -1) return;
    for (const wrap of open.splice(at).reverse()) out += closer(wrap);
  };
  const isColour = (wrap: Wrap) => wrap.startsWith("color:");
  // Of the wraps open now, those that stay open for words with `wraps`. A colour these words take while marks are
  // open closes everything, so the colour opens first. A mark these words take while `~~` is open closes the `~~`,
  // which opens again inside it: `~~` reads only beside words, white space or other punctuation, never beside the
  // `*` of a mark inside it (`~~a *b*~~c`), while `*` and `==` may stand next to `~~`.
  const staying = (now: readonly Wrap[], wraps: readonly Wrap[]): readonly Wrap[] => {
    const arriving = wraps.filter((wrap) => !now.includes(wrap));
    if (arriving.some(isColour) && now.length) return [];
    if (arriving.some((wrap) => wrap !== "strike") && now.includes("strike")) return wraps.filter((wrap) => wrap !== "strike");
    return wraps;
  };
  runs.forEach((run, i) => {
    if (run.t !== "text") {
      close([]);
      out += run.raw;
      return;
    }
    const marks = run.marks ?? [];
    const wraps = wrapsOf(run);
    close(staying(open, wraps));
    // Marks opened together: the one that goes on longest outside, so the first to end closes alone (`***a**b*`, not
    // `***a****b*`, which reads back as other marks). A colour is outside them all and `~~` inside.
    const lasts = (wrap: Wrap) => {
      let k = i;
      while (k + 1 < runs.length && wrapsOf(runs[k + 1]).includes(wrap) && (runs[k + 1] as { color?: string }).color === run.color) k++;
      return k;
    };
    const rank = (wrap: Wrap) => (isColour(wrap) ? -Infinity : wrap === "strike" ? Infinity : -lasts(wrap));
    const opening = wraps.filter((wrap) => !open.includes(wrap)).sort((a, b) => rank(a) - rank(b));
    const after = [...open, ...opening];
    const keep = staying(after, wrapsOf(runs[i + 1]));
    const closing = after.length > 0 && after.some((wrap) => !keep.includes(wrap));
    let words = run.text;
    let lead = "", tail = "";
    // A code span keeps its white space: the delimiters stand beside its backticks.
    const code = marks.includes("code");
    if (opening.length && !code) { lead = /^\s*/.exec(words)![0]; words = words.slice(lead.length); }
    if (closing && !code) { tail = /\s*$/.exec(words)![0]; words = words.slice(0, words.length - tail.length); }
    out += lead;
    for (const wrap of opening) { out += opener(wrap); open.push(wrap); }
    let written = code ? codeSpan(words) : escapeWords(words);
    // `!` right before `[` would make the link that follows a picture.
    const next = runs[i + 1];
    if (!code && !closing && !tail && written.endsWith("!") && (next ? next.t !== "text" && next.raw.startsWith("[") : bracketAfter)) {
      written = `${written.slice(0, -1)}\\!`;
    }
    out += written;
    if (closing) close(keep);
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

/** Inline runs as Markdown, on one logical line (line breaks inside are kept as they are). The runs are put in the
 * form Markdown can write first (`writableInline`), so whoever made them, what is written reads back as them. */
export function inlineMarkdown(runs: readonly Inline[]): string {
  const content = writableInline(runs);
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
      out += marked(content.slice(i, j), j < content.length);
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

/** A to-do's box as written: the one way, for the editor's saves and a tick from the todo list alike. */
export const taskBox = (checked: boolean | undefined): string => (checked ? "[x]" : "[ ]");

/** The marker of a list item: the one it was written with, when there is one of the same kind. */
export function itemMarker(block: Extract<Block, { kind: "item" }>, written?: string): string {
  const found = written ? MARKER.exec(written) : null;
  const ordered = found ? /\d/.test(found[1]) : false;
  if (found && (block.list === "ordered") === ordered && (block.list === "task") === !!found[3]) {
    if (block.list === "task") return `${found[1]}${found[2]}${taskBox(block.checked)}${found[3]!.slice(3)}`;
    return found[0];
  }
  if (block.list === "ordered") return `${block.number ?? 1}. `;
  if (block.list === "task") return `- ${taskBox(block.checked)} `;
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
