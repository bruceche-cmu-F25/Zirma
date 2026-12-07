/** A component on a page (docs/design/workbench.md §4.1, §5.3): a fenced code block whose language is `zirma`.
 *
 * ```zirma
 * widget: doors
 * size: main
 * - LeetCode | https://leetcode.com/problemset/
 * ```
 *
 * Its first line that says anything is `widget: <name>`; a line `key: value` is one of its settings; a line that
 * starts with `- ` is one of its rows (a door). Anything else is kept as written. The block is plain text in any
 * other reader of the file, and stays what the file says: a change made from the component rewrites only the lines
 * it changed.
 *
 * A page named 工作台 (Workbench) is a folder's cover (§4): its components are laid out in three places, one strip,
 * one main component, a column of small ones, by the order they have in the page (§4.2). Nothing here draws. */
import type { Block } from "./model.ts";

export const WIDGET_LANG = "zirma";

export { BENCH_NAMES, isBenchName } from "../types.ts";

export type WidgetSize = "strip" | "main" | "small";

type Line = { t: "prop"; key: string; value: string } | { t: "row"; text: string } | { t: "other"; text: string };

/** A component as its block says it. `lines` are the block's lines in order, so it is written back as it was. */
export interface Widget {
  /** Its name: `doors`, `todos`, `note`, … (one this version does not draw is still a widget). */
  kind: string;
  /** Where it asks to be: `size: main`, `size: strip`; small when it says neither. */
  size: WidgetSize;
  lines: readonly Line[];
}

const PROP = /^([A-Za-z][\w-]*)\s*[:：]\s*(.*)$/;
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
  return { kind: first.value.toLowerCase(), size: said === "main" || said === "strip" ? said : "small", lines };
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
  /** One of the column: `nth` from 0; `folded` past the first SMALL_SHOWN. */
  | { at: "small"; nth: number; folded: boolean };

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
 * `widgets[i]` is block i's component, null for a block that is not one. */
export function layoutBench(widgets: ReadonlyArray<Pick<Widget, "size"> | null>): BenchLayout {
  const strip = widgets.findIndex((widget) => widget?.size === "strip");
  const asked = widgets.findIndex((widget) => widget?.size === "main");
  const main = asked !== -1 ? asked : widgets.findIndex((widget, index) => widget !== null && index !== strip);
  const small: number[] = [];
  const places = widgets.map((widget, index): Place => {
    if (!widget) return { at: "words" };
    if (index === strip) return { at: "strip" };
    if (index === main) return { at: "main" };
    small.push(index);
    return { at: "small", nth: small.length - 1, folded: small.length > SMALL_SHOWN };
  });
  return { places, strip: strip === -1 ? null : strip, main: main === -1 ? null : main, small };
}

/* ── Doors (§5.3): one row each, `name | where` ── */

export type DoorTo =
  /** A web address. */
  | { kind: "web"; url: string }
  /** A page of the notes, by its name or path (`计划`, `计划.md`, `[[计划]]`), found from the bench's folder. */
  | { kind: "page"; target: string };

export interface Door {
  /** The name the user gave it; empty when they gave none (a site's own title is shown then). */
  name: string;
  to: DoorTo;
}

const WEB = /^https?:\/\/[^\s<>]+$/i;
/** `example.com/page`, written without its scheme. */
const BARE_HOST = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?$/i;

/** Where a door's words lead, or null when they are neither an address nor a page's name. `example.com/page` is taken
 * as https; a name that ends in `.md` or is written `[[so]]` is a page. */
export function doorTo(said: string): DoorTo | null {
  const where = said.trim().replace(/^<(.+)>$/, "$1");
  if (!where) return null;
  if (WEB.test(where)) return { kind: "web", url: where };
  const wiki = /^\[\[([^[\]|#^]+)(?:[#^|][^[\]]*)?\]\]$/.exec(where);
  if (wiki) return { kind: "page", target: wiki[1].trim() };
  if (/\.md$/i.test(where)) return { kind: "page", target: where.replace(/\.md$/i, "").trim() };
  if (BARE_HOST.test(where) && !/\s/.test(where)) return { kind: "web", url: `https://${where}` };
  if (/^[a-z][a-z0-9+.-]*:/i.test(where)) return null;
  return { kind: "page", target: where };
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

/** A component's doors, in order; a row that leads nowhere is left out (it stays in the file). */
export function doorsOf(widget: Pick<Widget, "lines">): Door[] {
  return rowsOf(widget).flatMap((row) => { const door = readDoor(row); return door ? [door] : []; });
}

/** A door as its row. */
export function writeDoor(door: Door): string {
  const where = door.to.kind === "web" ? door.to.url : `${door.to.target}.md`;
  const name = door.name.replace(/[|\n]/g, " ").replace(/\s+/g, " ").trim();
  return name ? `${name} | ${where}` : where;
}
