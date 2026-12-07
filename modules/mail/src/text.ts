/** A message's body as the text Zirma keeps: what a person would read in the mail, nothing a mail program hides.
 * HTML is parsed (linkedom), not cut apart with patterns, so every character reference is decoded and tables, lists
 * and hidden parts are known for what they are. A link keeps its address as `[words](address)`: the model can follow
 * it, and the Mail page draws the words as the link (`wordedLinkParts` in @zirma/words/links). */
import { parseHTML } from "linkedom";

/** Characters that take no room: mail programs pad a preview line with them, and they stop words from matching. */
// biome-ignore lint/suspicious/noMisleadingCharacterClass: a list of single invisible characters, combining ones among them on purpose
const INVISIBLE = /[­͏؜ᅟᅠ឴឵᠎​-‏‪-‮⁠-⁤⁪-⁯ㅤ﻿ﾠ]/g;
const WIDE_SPACE = /[   ]/g;
/** Styles that keep an element off the screen: the preview line written for the inbox list, or a phone-only copy. */
const HIDDEN_STYLE = /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|mso-hide\s*:\s*all|max-height\s*:\s*0(?:px)?\s*(?:!important\s*)?(?:;|$))/i;
const SKIPPED = new Set(["head", "style", "script", "title", "meta", "link", "template", "noscript", "img", "svg", "picture", "video", "audio", "map", "object", "iframe"]);
/** Elements that stand on lines of their own. */
const LINE = new Set(["div", "tr", "li", "dt", "dd", "section", "article", "header", "footer", "main", "nav", "aside", "address", "center", "figure", "figcaption", "form", "fieldset", "caption", "tbody", "thead", "tfoot"]);
/** Elements set apart by an empty line. */
const PARAGRAPH = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "ul", "ol", "dl", "table", "pre", "hr"]);

interface Out { text: string }
/** The little of a parsed node the walk reads; modules are compiled without the DOM's types. */
interface MailNode {
  nodeType: number;
  nodeValue: string | null;
  textContent: string | null;
  childNodes: ArrayLike<MailNode>;
  tagName?: string;
  parentElement?: MailNode | null;
  children?: ArrayLike<MailNode>;
  hasAttribute?(name: string): boolean;
  getAttribute?(name: string): string | null;
}
const lastLine = (out: Out) => out.text.slice(out.text.lastIndexOf("\n") + 1);
/** Ends the line being written; `blank` leaves an empty line after it. Nothing is added at the very start. */
function endLine(out: Out, blank = false) {
  out.text = out.text.replace(/[ \t]+$/, "");
  if (!out.text) return;
  const want = blank ? "\n\n" : "\n";
  if (!out.text.endsWith(want)) out.text = out.text.replace(/\n*$/, want);
}

const bare = (address: string) => address.replace(/^https?:\/\//i, "").replace(/\/$/, "").toLowerCase();

function walk(node: MailNode, out: Out, pre: boolean) {
  if (node.nodeType === 3) {
    const value = (node.nodeValue ?? "").replace(INVISIBLE, "");
    if (pre) { out.text += value; return; }
    const words = value.replace(/[ \t\r\n\f]+/g, " ");
    out.text += !out.text || /[ \n]$/.test(out.text) ? words.replace(/^ /, "") : words;
    return;
  }
  if (node.nodeType !== 1 && node.nodeType !== 11 && node.nodeType !== 9) return;
  const tag = node.tagName?.toLowerCase() ?? "";
  if (SKIPPED.has(tag) || node.hasAttribute?.("hidden") || HIDDEN_STYLE.test(node.getAttribute?.("style") ?? "")) return;
  if (tag === "br") { out.text = out.text.replace(/[ \t]+$/, "") + "\n"; return; }
  const children = () => { for (const child of Array.from(node.childNodes)) walk(child, out, pre || tag === "pre"); };
  if (tag === "td" || tag === "th") {
    // A row's cells read across, kept apart; an empty cell (a spacer) adds nothing.
    if (!(node.textContent ?? "").replace(INVISIBLE, "").trim()) return;
    if (lastLine(out).trim()) out.text = out.text.replace(/[ \t]+$/, "") + " · ";
    children();
    return;
  }
  if (tag === "li") {
    endLine(out);
    const list = node.parentElement;
    const number = list?.tagName?.toLowerCase() === "ol" ? Array.from(list.children ?? []).filter((item) => item.tagName?.toLowerCase() === "li").indexOf(node) + 1 : 0;
    out.text += number ? `${number}. ` : "• ";
    children();
    endLine(out);
    return;
  }
  if (tag === "a") {
    const href = (node.getAttribute?.("href") ?? "").trim();
    const start = out.text.length;
    children();
    const words = out.text.slice(start).trim();
    if (!words || !/^https?:\/\//i.test(href) || /\s/.test(href) || words.includes("\n")) return;
    // A link that shows its own address is left as the address.
    if (bare(words) === bare(href)) return;
    const linked = `[${words.replace(/\[/g, "(").replace(/\]/g, ")")}](${href})`;
    out.text = out.text.slice(0, start) + out.text.slice(start).replace(words, () => linked);
    return;
  }
  if (tag === "blockquote") {
    // Quoted mail keeps its `>` marks, as in a plain mail, so its words are not taken for the sender's own.
    endLine(out, true);
    const inner: Out = { text: "" };
    for (const child of Array.from(node.childNodes)) walk(child, inner, pre);
    const quoted = tidyText(inner.text);
    if (quoted) out.text += quoted.split("\n").map((each) => (each ? (each.startsWith(">") ? `>${each}` : `> ${each}`) : ">")).join("\n");
    endLine(out, true);
    return;
  }
  const paragraph = PARAGRAPH.has(tag), line = LINE.has(tag);
  if (paragraph || line) endLine(out, paragraph);
  children();
  if (paragraph || line) endLine(out, paragraph);
}

/** Text the way it reads: no characters that take no room, no spaces at a line's ends, at most one empty line. */
export function tidyText(text: string): string {
  return text.replace(INVISIBLE, "").replace(WIDE_SPACE, " ").replace(/\r\n?/g, "\n")
    .split("\n").map((line) => line.replace(/[ \t]+$/, "")).join("\n")
    .replace(/\n{3,}/g, "\n\n").trim();
}

/** A `format=flowed` plain body (RFC 3676) with its lines joined back into paragraphs: a line ending in a space goes
 * on in the next one at the same quote depth; `delsp` drops that space. Quoted lines keep their `>`; the `-- ` over
 * a signature never flows. Mail programs that wrap at 72 characters say so, and a phone would otherwise show the
 * text broken twice. */
export function flowedText(text: string, delsp = false): string {
  const out: string[] = [];
  let open = false, depth = -1;
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const quote = /^>+/.exec(raw)?.[0].length ?? 0;
    let line = raw.slice(quote);
    if (line.startsWith(" ")) line = line.slice(1); // space-stuffing
    const flows = line !== "-- " && line.endsWith(" ");
    if (open && quote === depth && out.length) out[out.length - 1] += line;
    else out.push((quote ? `${">".repeat(quote)} ` : "") + line);
    if (flows && delsp) out[out.length - 1] = out[out.length - 1].slice(0, -1);
    open = flows;
    depth = quote;
  }
  return out.join("\n");
}

/** The readable text of an HTML body. */
export function htmlText(html: string): string {
  const { document } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
  const out: Out = { text: "" };
  walk(document.body as unknown as MailNode, out, false);
  // A line of only cell separators is what was left of a row of empty cells.
  return tidyText(out.text.split("\n").map((line) => line.replace(/^(?:\s*·\s*)+|(?:\s*·\s*)+$/g, "").replace(/^ +/, "")).join("\n"));
}
