/** A component on a page (docs/design/workbench.md §4.1, §5.3, §16.4): a fenced code block whose language is `zirma`.
 *
 * ```zirma
 * widget: links
 * - Problem bank | https://problems.example.com/all | pin
 * - https://course.example.edu/lecture-9
 * - Why the sort is stable | zirma://chat/8f2c
 * - zirma://page/C%23%20in%20a%20week
 * ```
 *
 * Its first line that says anything is `widget: <name>`; a line `key: value` is one of its settings; a line that
 * starts with `- ` is one of its rows (a link). Anything else is kept as written. The block is plain text in any
 * other reader of the file, and stays what the file says: a change made from the component rewrites only the lines
 * it changed.
 *
 * A page named 工作台 (Workbench) is a folder's cover (§4): its components are laid out in three places, one strip,
 * one main component, a column of small ones, by the order they have in the page (§4.2). Arranging the bench (§4.3)
 * is changing that page: `arrangeBench` says what the page's blocks become. A component taken off that holds rows of
 * its own (links) stays in the page with `hidden: yes`, so put back it has everything in it. Nothing here draws. */
import { chatAddress, chatOf } from "@zirma/protocol";
import type { Block } from "./model.ts";
import { linkSays, pageAddress, pageOfAddress, pageRef } from "./address.ts";
import { parsePage } from "./parse.ts";

export const WIDGET_LANG = "zirma";

export { BENCH_NAMES, isBenchName } from "../types.ts";

export type WidgetSize = "strip" | "main" | "small";

type Line = { t: "prop"; key: string; value: string } | { t: "row"; text: string } | { t: "other"; text: string };

/** A component as its block says it. `lines` are the block's lines in order, so it is written back as it was. */
export interface Widget {
  /** Its name: `todos`, `links`, `note`, … (one this version does not draw is still a widget). */
  kind: string;
  /** Where it asks to be: `size: main`, `size: strip`; small when it says neither. */
  size: WidgetSize;
  /** Taken off the bench and kept in the page (`hidden: yes`): not laid out, and offered to be put back. */
  hidden: boolean;
  lines: readonly Line[];
}

const PROP = /^([A-Za-z][\w-]*)\s*[:：]\s*(.*)$/;
const YES = /^(yes|true|on|1)$/i;
const ROW = /^[-*]\s+(.*)$/;

/** The component a `zirma` block's text is, or null when it does not say `widget: <name>` before anything else. */
export function readWidget(text: string): Widget | null {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map((raw): Line => {
    const line = raw.trim();
    const row = ROW.exec(line);
    if (row) return { t: "row", text: row[1].trim() };
    const prop = PROP.exec(line);
    return prop ? { t: "prop", key: prop[1].toLowerCase(), value: prop[2].trim() } : { t: "other", text: raw };
  });
  const first = lines.find((line) => line.t !== "other" || line.text.trim());
  if (first?.t !== "prop" || first.key !== "widget" || !/^[a-z][\w-]*$/i.test(first.value)) return null;
  const said = propOf({ lines }, "size")?.toLowerCase();
  return { kind: first.value.toLowerCase(), size: said === "main" || said === "strip" ? said : "small", hidden: YES.test(propOf({ lines }, "hidden") ?? ""), lines };
}

/** The component a page's block is, or null: only a code block whose language is `zirma` can be one. */
export function widgetOf(block: Block): Widget | null {
  return block.kind === "code" && block.lang.trim().toLowerCase() === WIDGET_LANG ? readWidget(block.text) : null;
}

/** One of a component's settings (`page`, `source`, …), as written; undefined when it has none by that name. */
export function propOf(widget: Pick<Widget, "lines">, key: string): string | undefined {
  const found = widget.lines.find((line) => line.t === "prop" && line.key === key);
  return found?.t === "prop" ? found.value : undefined;
}

/** A component's rows, in order. */
export function rowsOf(widget: Pick<Widget, "lines">): string[] {
  return widget.lines.flatMap((line) => (line.t === "row" ? [line.text] : []));
}

/** The block's text for a component. */
export function writeWidget(widget: Pick<Widget, "lines">): string {
  return widget.lines.map((line) => (line.t === "prop" ? `${line.key}: ${line.value}` : line.t === "row" ? `- ${line.text}` : line.text)).join("\n");
}

/** The component with other rows: they take the place of the rows it had (after its last setting when it had none);
 * every other line stays where it was. */
export function withRows(widget: Widget, rows: readonly string[]): Widget {
  const made = rows.map((text) => text.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean).map((text): Line => ({ t: "row", text }));
  const first = widget.lines.findIndex((line) => line.t === "row");
  const rest = widget.lines.filter((line) => line.t !== "row");
  // Where its first row was (no row stands before it); with none, after what it says: blank lines at the end stay
  // at the end.
  const blank = (line: Line) => line.t === "other" && !line.text.trim();
  let end = rest.length;
  while (end > 0 && blank(rest[end - 1])) end -= 1;
  const at = first === -1 ? end : first;
  return { ...widget, lines: [...rest.slice(0, at), ...made, ...rest.slice(at)] };
}

/** The component with one setting changed, or taken out (null). A new setting goes after the last one it has, before
 * its rows; every other line stays where it was. Its name (`widget`) is not a setting to change. */
export function withProp(widget: Widget, key: string, value: string | null): Widget {
  const name = key.toLowerCase();
  if (name === "widget") return widget;
  const at = widget.lines.findIndex((line) => line.t === "prop" && line.key === name);
  let lines: Line[];
  if (value === null) lines = widget.lines.filter((line) => !(line.t === "prop" && line.key === name));
  else if (at !== -1) lines = widget.lines.map((line, index) => (index === at ? { t: "prop", key: name, value } : line));
  else {
    const last = widget.lines.findLastIndex((line) => line.t === "prop");
    lines = [...widget.lines.slice(0, last + 1), { t: "prop", key: name, value }, ...widget.lines.slice(last + 1)];
  }
  return readWidget(writeWidget({ lines })) ?? widget;
}

/** The text of a new component's block. */
export function newWidget(kind: string, options: { size?: WidgetSize; props?: Readonly<Record<string, string>>; rows?: readonly string[] } = {}): string {
  const lines: Line[] = [{ t: "prop", key: "widget", value: kind }];
  if (options.size && options.size !== "small") lines.push({ t: "prop", key: "size", value: options.size });
  for (const [key, value] of Object.entries(options.props ?? {})) lines.push({ t: "prop", key, value });
  for (const text of options.rows ?? []) lines.push({ t: "row", text });
  return writeWidget({ lines });
}

/** A cover page's text: the components named, each in its block, in this order. */
export function benchText(blocks: readonly string[]): string {
  return blocks.map((text) => `\`\`\`${WIDGET_LANG}\n${text}\n\`\`\`\n`).join("\n");
}

/* ── The three places (§4.2) ── */

/** How many small components show before the rest fold into 「还有几个」. */
export const SMALL_SHOWN = 5;

export type Place =
  /** Not a component: words of the page, shown above the bench as its note. */
  | { at: "words" }
  | { at: "strip" } | { at: "main" }
  /** One of the small ones: `nth` from 0; `folded` past the first SMALL_SHOWN. */
  | { at: "small"; nth: number; folded: boolean }
  /** A component taken off the bench and kept in the page: not drawn. */
  | { at: "off" };

export interface BenchLayout {
  /** Where each of the page's blocks goes, in the page's order. */
  places: Place[];
  strip: number | null;
  main: number | null;
  /** The small ones, in the page's order. */
  small: number[];
}

/** Where each block of a cover page goes. The strip is the first component that asks for it; the main one is the
 * first that asks for it, else the first that is not the strip; every other component is small, in the page's order.
 * One taken off (`hidden`) has no place. `widgets[i]` is block i's component, null
 * for a block that is not one. */
export function layoutBench(widgets: ReadonlyArray<(Pick<Widget, "size"> & { hidden?: boolean }) | null>): BenchLayout {
  const on = (widget: (typeof widgets)[number]): widget is NonNullable<(typeof widgets)[number]> => widget !== null && !widget.hidden;
  const strip = widgets.findIndex((widget) => on(widget) && widget.size === "strip");
  const asked = widgets.findIndex((widget) => on(widget) && widget.size === "main");
  const main = asked !== -1 ? asked : widgets.findIndex((widget, index) => on(widget) && index !== strip);
  const small: number[] = [];
  const places = widgets.map((widget, index): Place => {
    if (!widget) return { at: "words" };
    if (widget.hidden) return { at: "off" };
    if (index === strip) return { at: "strip" };
    if (index === main) return { at: "main" };
    small.push(index);
    return { at: "small", nth: small.length - 1, folded: small.length > SMALL_SHOWN };
  });
  return { places, strip: strip === -1 ? null : strip, main: main === -1 ? null : main, small };
}

/* ── Arranging the bench (§4.3): what the page's blocks become ── */

/** One change made by hand to a bench. `at` is a block of the page, by its place in it. */
export type BenchAct =
  /** This component is the main one; the one that was is small. */
  | { do: "main"; at: number }
  /** Taken off. What it reads stays in the folder; its own rows and settings stay in the page, hidden. */
  | { do: "off"; at: number }
  /** A hidden one put back, as a small component. */
  | { do: "back"; at: number }
  /** A new component, after the others. */
  | { do: "add"; text: string }
  /** One place up or down among the small ones. */
  | { do: "step"; at: number; by: -1 | 1 }
  /** Put before another block (dragged there); `before` null: after the last. */
  | { do: "put"; at: number; before: number | null };

/** A block of the page after a change: one it had (`from`, with other words when `text` is given), or a new one. */
export type BenchBlock = { from: number; text?: string } | { from: null; text: string };

/** Whether a component says anything of its own: a row, or a setting besides where it is on the bench. */
const ownLines = (widget: Widget) => widget.lines.some((line) => line.t === "row" || (line.t === "prop" && !["widget", "size", "hidden"].includes(line.key)));

const laidOut = (widgets: ReadonlyArray<Widget | null>) => widgets.flatMap((widget, index) => (widget && !widget.hidden ? [index] : []));

/** The page's blocks after a change to its bench, in their new order; null when the change is none (a step past the
 * end, the main one made main) or would leave the bench with nothing on it. Blocks that are not components (the
 * page's own words) keep their places. `widgets[i]` is block i's component, null for a block that is not one. */
export function arrangeBench(widgets: ReadonlyArray<Widget | null>, act: BenchAct): BenchBlock[] | null {
  const same = widgets.map((_, from): BenchBlock => ({ from }));
  if (act.do === "add") return readWidget(act.text) ? [...same, { from: null, text: act.text }] : null;
  const widget = widgets[act.at];
  if (!widget) return null;
  const layout = layoutBench(widgets);
  const moved = (to: number | null): BenchBlock[] | null => {
    // Before itself, or before the block already after it: where it is.
    if (to === act.at || to === act.at + 1 || (to === null && act.at === widgets.length - 1)) return null;
    const rest = same.filter((block) => block.from !== act.at);
    const index = to === null ? rest.length : rest.findIndex((block) => block.from === to);
    return index === -1 ? null : [...rest.slice(0, index), { from: act.at }, ...rest.slice(index)];
  };
  switch (act.do) {
    case "main": {
      if (widget.hidden || layout.main === act.at) return null;
      return same.map((block): BenchBlock => {
        const one = widgets[block.from!];
        if (block.from === act.at) return { from: act.at, text: writeWidget(withProp(widget, "size", "main")) };
        // Another that asked to be the main one no longer does.
        return one && one.size === "main" ? { from: block.from!, text: writeWidget(withProp(one, "size", null)) } : block;
      });
    }
    case "off": {
      if (widget.hidden || laidOut(widgets).length <= 1) return null;
      // What it says of its own (a door's address, the page a note goes to) is nowhere else: the block stays, off the
      // bench, a small one when put back. One that says nothing but its name is gone from the page.
      if (ownLines(widget)) return same.map((block): BenchBlock => (block.from === act.at ? { from: act.at, text: writeWidget(withProp(withProp(widget, "size", null), "hidden", "yes")) } : block));
      return same.filter((block) => block.from !== act.at);
    }
    case "back":
      return widget.hidden ? same.map((block): BenchBlock => (block.from === act.at ? { from: act.at, text: writeWidget(withProp(widget, "hidden", null)) } : block)) : null;
    case "step": {
      const nth = layout.small.indexOf(act.at), other = layout.small[nth + act.by];
      if (nth === -1 || other === undefined) return null;
      // Up: before the one above. Down: after the one below, which is before whatever follows that.
      return moved(act.by === -1 ? other : other + 1 < widgets.length ? other + 1 : null);
    }
    case "put":
      return widget.hidden ? null : moved(act.before);
  }
}

/** The arrangement of a bench, without what is on it (§7 "存成模板"): each component laid out, by its name, its place
 * and its settings, in order; rows (a door's address) and the page's own words are left out. */
export function benchShape(widgets: ReadonlyArray<Widget | null>): string {
  const layout = layoutBench(widgets);
  return benchText(widgets.flatMap((widget, index) => {
    if (!widget || widget.hidden) return [];
    const props = Object.fromEntries(widget.lines.flatMap((line) => (line.t === "prop" && !["widget", "size", "hidden"].includes(line.key) ? [[line.key, line.value] as const] : [])));
    const place = layout.places[index].at;
    return [newWidget(widget.kind, { size: place === "main" || place === "strip" ? place : "small", props })];
  }));
}

/* ── Where a row leads (§5.3): `name | where`. Doors were rows of this kind; links are, with a mark or two after ── */

export type DoorTo =
  /** A web address. */
  | { kind: "web"; url: string }
  /** A page of the notes, by its name or path (`计划`, `计划.md`, `[[计划]]`), found from the bench's folder. `target` is
   * that name as the page has it, marks and all (`C# 入门`): it is looked up as it is, not taken apart again. */
  | { kind: "page"; target: string }
  /** A conversation, by its address (`zirma://chat/<id>`, protocol `chatAddress`). */
  | { kind: "chat"; id: string };

export interface Door {
  /** The name the user gave it; empty when they gave none (a site's own title is shown then). */
  name: string;
  to: DoorTo;
}

const WEB = /^https?:\/\/[^\s<>]+$/i;
/** `example.com/page`, written without its scheme. */
const BARE_HOST = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?$/i;

/** Where a door's words lead, or null when they are neither an address nor a page's name. `example.com/page` is taken
 * as https; a conversation's address is that conversation, and a page's that page; a name that ends in `.md` or is
 * written `[[so]]` is a page. */
export function doorTo(said: string): DoorTo | null {
  const where = said.trim().replace(/^<(.+)>$/, "$1");
  if (!where) return null;
  if (WEB.test(where)) return { kind: "web", url: where };
  const chat = chatOf(where);
  if (chat) return { kind: "chat", id: chat };
  const path = pageOfAddress(where);
  if (path) return { kind: "page", target: path };
  if (where.startsWith("[[") || /\.md$/i.test(where)) {
    const page = pageRef(where);
    return page ? { kind: "page", target: page.path } : null;
  }
  if (BARE_HOST.test(where) && !/\s/.test(where)) return { kind: "web", url: `https://${where}` };
  if (/^[a-z][a-z0-9+.-]*:/i.test(where)) return null;
  return { kind: "page", target: pageRef(where)?.path ?? where };
}

/** One row as a door: `name | where`, or `where` alone. Null for a row that leads nowhere. */
export function readDoor(row: string): Door | null {
  const bar = row.indexOf("|");
  // `[[page|alias]]` has a bar of its own: a row that is one link is all `where`.
  const whole = /^\[\[[^[\]]*\]\]$/.test(row.trim());
  const name = bar === -1 || whole ? "" : row.slice(0, bar).trim();
  const to = doorTo(bar === -1 || whole ? row : row.slice(bar + 1));
  return to ? { name, to } : null;
}

/** How a row says a page: its path with `.md`; its address when that would be read as another page, or as none. No row
 * meant anything by a page's address before, and a `%` in a `.md` name is still only a `%`, so the rows there were
 * lead where they led. */
const pageSaid = (path: string): string => (linkSays(path) ? `${path}.md` : pageAddress(path));

/** A door as its row. */
export function writeDoor(door: Door): string {
  const where = door.to.kind === "web" ? door.to.url : door.to.kind === "chat" ? chatAddress(door.to.id) : pageSaid(door.to.target);
  const name = door.name.replace(/[|\n]/g, " ").replace(/\s+/g, " ").trim();
  return name ? `${name} | ${where}` : where;
}

/* ── Links (§16.4): one row each, `name | where`, then `| pin` or `| found | why` ── */

/** A component's name as this version calls it. A thing's links were called `doors` before (§16.4 「传送门拿掉」),
 * and a doors block is read as links without its file being changed: `doors` is `links`. What is kept about a
 * component (the frame it is drawn in, whether it is folded) is kept under this, so it stays when a doors block is
 * written as a links block. */
export const kindNow = (kind: string): string => (kind === "doors" ? "links" : kind);

/** One of a thing's links, as its row says it. */
export interface DeskLink {
  /** The name the user gave it; empty when they gave none (the link's own title is shown then). */
  name: string;
  /** A web address, a page of the notes, or a conversation. */
  to: DoorTo;
  /** Kept at the top (`| pin`): one the user keeps going to. */
  pin: boolean;
  /** Found by Zirma and not kept by the user yet (`| found | why`): why it was found (may be empty). Undefined for
   * a link of the user's own. */
  found?: string;
}

const PIN = /\s*\|\s*pin\s*$/i;
const FOUND = /\s*\|\s*found\s*(?:\|\s*(.*))?$/i;

/** One row as a link, or null for a row that leads nowhere. `old`: the row is a door's (a `doors` block), where a
 * site is one the user keeps going to: it reads as pinned. */
export function readLink(row: string, old = false): DeskLink | null {
  let rest = row.trim(), pin = false, found: string | undefined;
  const sought = old ? null : FOUND.exec(rest);
  if (sought) { found = (sought[1] ?? "").trim(); rest = rest.slice(0, sought.index); }
  else if (!old && PIN.test(rest)) { pin = true; rest = rest.replace(PIN, ""); }
  // An address is all `where`, whatever is in it (a bar, too).
  const door = WEB.test(rest.trim()) ? { name: "", to: { kind: "web" as const, url: rest.trim() } } : readDoor(rest);
  if (!door) return null;
  return { ...door, pin: old ? door.to.kind === "web" : pin, ...(found === undefined ? {} : { found }) };
}

/** A link as its row. A bar in an address is written as `%7C`, so the marks after it are told apart. */
export function writeLink(link: DeskLink): string {
  const row = writeDoor({ name: link.name, to: link.to.kind === "web" ? { kind: "web", url: link.to.url.replace(/\|/g, "%7C") } : link.to });
  const why = (link.found ?? "").replace(/[|\n]/g, " ").replace(/\s+/g, " ").trim();
  return link.found !== undefined ? `${row} | found${why ? ` | ${why}` : ""}` : link.pin ? `${row} | pin` : row;
}

/** A component's links in order, each with which of its rows it is; a row that leads nowhere is left out (it stays
 * in the file). */
export function linksOf(widget: Pick<Widget, "kind" | "lines">): Array<{ at: number; link: DeskLink }> {
  const old = widget.kind === "doors";
  return rowsOf(widget).flatMap((row, at) => { const link = readLink(row, old); return link ? [{ at, link }] : []; });
}

/** The component as a `links` block: one that is (or is not one of the two) comes back as it is; a `doors` block is
 * written as what it reads as, its sites marked as kept at the top. Done when the user first changes such a block
 * from the desk, so that a link added to it is not taken for one of those. Every other line stays where it was. */
export function asLinks(widget: Widget): Widget {
  if (widget.kind !== "doors") return widget;
  const lines = widget.lines.map((line): Line => {
    if (line.t === "prop" && line.key === "widget") return { ...line, value: "links" };
    if (line.t !== "row") return line;
    const link = readLink(line.text, true);
    return link ? { t: "row", text: writeLink(link) } : line;
  });
  return readWidget(writeWidget({ lines })) ?? widget;
}

/** A cover page's text with one more link at the end of its links (its first `links` block, a `doors` block written as
 * links first: `asLinks`), or a new `links` block after everything when it has none. Every other character of the page
 * stays as it was. Null when a link to the same place is there already: `same` says whether two addresses are one. */
export function withLink(text: string, link: DeskLink, same: (a: string, b: string) => boolean = (a, b) => a === b): string | null {
  const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
  const body = text.slice(bom.length);
  const eol = body.includes("\r\n") ? "\r\n" : "\n";
  const row = writeLink(link);
  for (const source of parsePage(body).blocks) {
    const widget = widgetOf(source.block);
    if (!widget || kindNow(widget.kind) !== "links") continue;
    if (linksOf(widget).some((one) => sameTo(one.link.to, link.to, same))) return null;
    const next = asLinks(widget);
    const block = `\`\`\`${WIDGET_LANG}${eol}${writeWidget(withRows(next, [...rowsOf(next), row])).split("\n").join(eol)}${eol}\`\`\``;
    return bom + body.slice(0, source.start) + block + body.slice(source.end);
  }
  const end = body.replace(/\s+$/, "");
  return `${bom}${end}${end ? `${eol}${eol}` : ""}\`\`\`${WIDGET_LANG}${eol}${newWidget("links", { rows: [row] })}${eol}\`\`\`${eol}`;
}

/** A cover page's text with the link to this address taken off its links (the first such row), every other character
 * as it was; null when no row of its links leads there. What takes back `withLink`. */
export function withoutLink(text: string, url: string, same: (a: string, b: string) => boolean = (a, b) => a === b): string | null {
  const bom = text.startsWith("﻿") ? "﻿" : "";
  const body = text.slice(bom.length);
  const eol = body.includes("\r\n") ? "\r\n" : "\n";
  for (const source of parsePage(body).blocks) {
    const widget = widgetOf(source.block);
    if (!widget || kindNow(widget.kind) !== "links") continue;
    const hit = linksOf(widget).find((one) => one.link.to.kind === "web" && same(one.link.to.url, url));
    if (!hit) continue;
    const next = withRows(widget, rowsOf(widget).filter((_, at) => at !== hit.at));
    const block = `\`\`\`${WIDGET_LANG}${eol}${writeWidget(next).split("\n").join(eol)}${eol}\`\`\``;
    return bom + body.slice(0, source.start) + block + body.slice(source.end);
  }
  return null;
}

/** Two places a link leads are the same one: two addresses as `same` says, two pages by their path (`计划`, `计划.md`
 * and `[[计划]]` are one), or one conversation. */
const sameTo = (a: DoorTo, b: DoorTo, same: (a: string, b: string) => boolean): boolean => {
  if (a.kind === "web") return b.kind === "web" && same(a.url, b.url);
  if (a.kind === "chat") return b.kind === "chat" && a.id === b.id;
  return b.kind === "page" && a.target.trim() === b.target.trim();
};

/** A links component's block, as the file has it (`source`, its fences too), with the pages its rows lead to named
 * anew: `find` answers what a row that names a page says now, or null to leave it. Only what follows the row's dash
 * changes, and only in those rows. Null when no row does, or the block is no links component (relink.ts). */
export function withRowPages(block: Block, source: string, find: (target: string) => string | null): string | null {
  const widget = widgetOf(block);
  if (!widget || kindNow(widget.kind) !== "links") return null;
  let changed = false;
  const lines = source.split("\n").map((line) => {
    const row = /^(\s*[-*]\s+)(.*?)(\s*)$/.exec(line);
    const link = row ? readLink(row[2], widget.kind === "doors") : null;
    const target = link?.to.kind === "page" ? find(link.to.target) : null;
    if (!row || !link || target === null) return line;
    changed = true;
    return row[1] + writeLink({ ...link, to: { kind: "page", target } }) + row[3];
  });
  return changed ? lines.join("\n") : null;
}

/** A cover page's text with its first links block changed by `change` (a `doors` block read as links first); every
 * other character stays as it was. Null when there is no links block, or `change` changes nothing. */
function changingLinks(text: string, change: (widget: Widget) => Widget | null): string | null {
  const bom = text.startsWith("﻿") ? "﻿" : "";
  const body = text.slice(bom.length);
  const eol = body.includes("\r\n") ? "\r\n" : "\n";
  for (const source of parsePage(body).blocks) {
    const widget = widgetOf(source.block);
    if (!widget || kindNow(widget.kind) !== "links") continue;
    const next = change(asLinks(widget));
    if (!next) return null;
    const block = `\`\`\`${WIDGET_LANG}${eol}${writeWidget(next).split("\n").join(eol)}${eol}\`\`\``;
    return bom + body.slice(0, source.start) + block + body.slice(source.end);
  }
  return null;
}

/** A cover page's text with a web page or a page of the notes pinned (`| pin`, desk.md v0.7 §3.1) or no longer pinned.
 * Pinned, its row goes after the pinned rows there are, so it is the last of them (a row of its own made first where
 * the links have none for it; a links block made where the page has none); unpinned, a web page stays among the links
 * where it is, a page of the notes leaves them (its row was only there to keep it pinned). Null when it is so already. */
export function withPin(text: string, to: DoorTo, pin: boolean, same: (a: string, b: string) => boolean = (a, b) => a === b): string | null {
  const row = writeLink({ name: "", to, pin: true });
  const changed = changingLinks(text, (widget) => {
    const rows = rowsOf(widget);
    const links = linksOf(widget);
    const hit = links.find((one) => sameTo(one.link.to, to, same));
    if (pin) {
      if (hit?.link.pin) return null;
      const kept = rows.filter((_, at) => at !== hit?.at);
      const after = links.filter((one) => one.link.pin && one.at !== hit?.at).map((one) => one.at - (hit && one.at > hit.at ? 1 : 0));
      const at = after.length ? Math.max(...after) + 1 : 0;
      const mine = hit ? writeLink({ name: hit.link.name, to: hit.link.to, pin: true }) : row;
      return withRows(widget, [...kept.slice(0, at), mine, ...kept.slice(at)]);
    }
    if (!hit?.link.pin) return null;
    if (hit.link.to.kind === "page") return withRows(widget, rows.filter((_, at) => at !== hit.at));
    return withRows(widget, rows.map((one, at) => (at === hit.at ? writeLink({ ...hit.link, pin: false }) : one)));
  });
  if (changed !== null || !pin) return changed;
  // No links block at all: one with this row, after everything (a block there that changed nothing answers null above).
  const body = text.slice(text.startsWith("﻿") ? 1 : 0);
  if (parsePage(body).blocks.some((one) => { const widget = widgetOf(one.block); return !!widget && kindNow(widget.kind) === "links"; })) return null;
  return withLink(text, { name: "", to, pin: true }, same);
}

/** A cover page's text with its pinned rows in this order (each said by where it leads), in the places the pinned rows
 * had; a pinned row the order does not name keeps its turn after those it does. Null when the order is the same. */
export function withPinOrder(text: string, order: readonly DoorTo[], same: (a: string, b: string) => boolean = (a, b) => a === b): string | null {
  return changingLinks(text, (widget) => {
    const rows = rowsOf(widget);
    const pinned = linksOf(widget).filter((one) => one.link.pin);
    const rank = (one: { link: DeskLink }) => { const at = order.findIndex((to) => sameTo(to, one.link.to, same)); return at === -1 ? order.length : at; };
    const sorted = [...pinned].sort((a, b) => rank(a) - rank(b) || a.at - b.at);
    if (sorted.every((one, at) => one === pinned[at])) return null;
    const next = [...rows];
    pinned.forEach((slot, at) => { next[slot.at] = rows[sorted[at].at]; });
    return withRows(widget, next);
  });
}
