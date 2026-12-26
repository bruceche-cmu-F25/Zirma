/** A goal as Zirma finds it when the user asks from there (docs/design/desk.md §17): what is next
 * (its to-dos), what the user keeps at hand, its links and the pages it has from elsewhere, its workbenches with the two
 * things each holds, the pages in its folder, and what the user has open when the question was asked from there. Nothing
 * here writes, and nothing is kept: it is read from the overview page, the folder, the todo list and the saved links as they
 * are now.
 *
 * The goals module does not import the modules those belong to: the code that puts the home node together hands it
 * the little it reads of each (`GoalTodos`, `GoalLinks`). */
import { readdirSync, type Dirent } from "node:fs";
import { actingTurn, Refused, type World } from "@zirma/module-kit";
import type { Library } from "@zirma/module-notes";
import { kindNow, linksOf, parsePage, widgetOf } from "@zirma/module-notes/markdown";
import { overviewItems, titleOf } from "./bench-page.ts";
import { findPage, listGoals, pageIds } from "./domain.ts";
import { findGoal, handsOf, type GoalTodos } from "./hands.ts";
import { MAIN_THREAD, type BenchItem, type GoalHands, type GoalSummary } from "./types.ts";

/** What a browser pane of the Mac app shows, as the goals read it: a web page out in the middle of a goal
 * (docs/design/desk.md §17.5). The home node hands the way to it in (GoalsOptions.browser); the goals do not
 * import the node. */
export interface WebLike { open: boolean; url?: string; title?: string; loading?: boolean; text?: string; console?: string[] }
export interface GoalBrowser {
  /** The address and title of the page in a pane, without reading it. `open: false` once it is out of sight. */
  where(pane: string): Promise<WebLike>;
  /** Its visible text too, and what it logged as warnings and errors. */
  read(pane: string): Promise<WebLike>;
}

/** The view the goals have in the workspace: a question asked from it carries the page open in a goal. */
const VIEW = /^goal\./;
/** The most pages of a folder that are listed by name; the rest are counted. */
export const READING_PAGES = 60;
/** The most of any one list a model is told by name. */
const LINES_MAX = 60;

/** A link saved in Links, as the goals read it: its address, its name, whether the user has looked at it (`unread`,
 * `seen`, `todo`), and what it is looked for by (look.ts): why it was saved, the page's own words for itself, its site
 * and author, and the category it is in. */
export interface LinkLike { url: string; title: string; state: string; note?: string; description?: string; site?: string; author?: string; topic?: string }
/** The saved links as the goals read them. */
export type GoalLinks = (world: World) => readonly LinkLike[];

export interface GoalReading {
  goal: GoalSummary;
  /** The page the question was asked with, when it was asked from this goal: the page in use; the overview's from its
   * overview or its main thread; the goal's own file while something else is in use (a web page, another conversation).
   * Null when it was asked from anywhere else. */
  open: string | null;
  /** The overview's page; null while the folder has none. */
  overview: string | null;
  /** Its open to-dos, a line each: the user's, then those that wait on someone. */
  next: string[];
  /** What the user keeps at hand. */
  hand: string[];
  /** Its web pages, and conversations begun elsewhere, in the user's order; then what Zirma found and the user has not
   * taken yet. */
  links: string[];
  /** Pages of the notes it has from outside its folder. */
  borrowed: string[];
  /** Its workbenches still in use, each with the two things it holds, the left one first. */
  benches: { name: string; holds: string[] }[];
  /** The folder's other pages, by path; the goal's own file, its overview and the note Zirma keeps are not among them. */
  pages: string[];
  /** How many pages the folder has beyond the ones listed. */
  more: number;
}

/** The goal the question being answered was asked from, with the page open there and the panes of the web pages
 * in sight; null when it was asked from anywhere else. A goal's page is told by its folder, as the workspace tells it. */
export function askedFrom(world: World): { goal: GoalSummary; open: string; panes: { asked?: string; beside?: string } } | null {
  const turn = actingTurn(world);
  if (!turn?.view || !VIEW.test(turn.view) || !turn.open) return null;
  const open = turn.open;
  const goal = listGoals(world).find((one) => open === one.folder || open.startsWith(`${one.folder}/`));
  return goal ? { goal, open, panes: turn.panes } : null;
}

/** Every page under a folder, by path, in the order a person would read their names. Hidden files and folders are
 * skipped, as the notes skip them. */
function pagesUnder(library: Library, folder: string): string[] {
  const out: string[] = [];
  const walk = (id: string) => {
    let entries: Dirent[];
    try { entries = readdirSync(library.folder(id), { withFileTypes: true }); } catch { return; }
    for (const entry of entries.filter((one) => !one.name.startsWith(".")).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isFile() && /\.md$/i.test(entry.name)) out.push(`${id}/${entry.name.replace(/\.md$/i, "")}`);
      else if (entry.isDirectory()) walk(`${id}/${entry.name}`);
    }
  };
  walk(folder);
  return out;
}

const todoLines = (hands: GoalHands): string[] => [
  ...hands.mine.map((one) => `${one.ref}  ${one.title}${one.doing ? " (in progress)" : ""}${one.due ? ` (due ${one.due})` : ""}`),
  ...hands.others.map((one) => `${one.ref}  ${one.title} (waiting on ${one.waitingOn}${one.days === null ? "" : `, ${one.days} day(s)`})`),
];

const LOOKED: Record<string, string> = { unread: "not looked at yet", seen: "looked at", todo: "to act on" };

/** One item of a list, as a line: its name and where it leads, and what Links says of a web page saved there. */
function lineOf(item: BenchItem, saved: () => ReadonlyMap<string, LinkLike>, found?: string): string {
  if (item.kind === "page") return `${item.name || titleOf(item.page)} → [page:${item.page}]`;
  if (item.kind === "chat") return item.id === MAIN_THREAD ? "the main thread" : `${item.name || "a conversation"} → zirma://chat/${item.id}`;
  const known = saved().get(item.url);
  const marks = [found !== undefined ? `found by you, not kept yet${found ? `: ${found}` : ""}` : null, known ? LOOKED[known.state] ?? null : null].filter(Boolean);
  return `${item.name || known?.title || item.url} → ${item.url}${marks.length ? ` (${marks.join("; ")})` : ""}`;
}

/** A goal, read now. `ref`: the goal's id or a distinctive part of its name; left out, the goal the
 * question was asked from. */
export function readingOf(world: World, deps: { library: Library; todos?: GoalTodos; links?: GoalLinks }, ref?: string): GoalReading {
  const here = askedFrom(world);
  const goal = ref?.trim() ? findGoal(world, ref) : here?.goal;
  if (!goal) throw new Refused("invalid", "Say which goal: the user is not asking from a goal");
  const overview = findPage(deps.library, goal.folder, "overview");
  const widgets = overview ? parsePage(overview.text).blocks.map((source) => widgetOf(source.block)) : [];
  let links: Map<string, LinkLike> | null = null;
  const saved = () => (links ??= new Map((deps.links?.(world) ?? []).map((one) => [one.url, one])));
  const { kept, hand } = overview ? overviewItems(deps.library, goal.folder, overview.text) : { kept: [], hand: [] };
  const found = widgets.flatMap((widget) => (widget && kindNow(widget.kind) === "links" ? linksOf(widget) : []))
    .flatMap(({ link }) => (link.found !== undefined && link.to.kind === "web" ? [lineOf({ ...link.to, name: link.name }, saved, link.found)] : []));
  const line = (item: BenchItem) => lineOf(item, saved);
  // Not listed as pages: the goal's own file, its overview, and the note Zirma keeps there (each under either name); and
  // its workbenches, which say what is on them and hold no words.
  const own = new Set([...pageIds(goal.folder, "goal"), ...pageIds(goal.folder, "overview"), ...pageIds(goal.folder, "now"), ...goal.benches.map((bench) => bench.page)]);
  const all = pagesUnder(deps.library, goal.folder).filter((id) => !own.has(id));
  return {
    goal, overview: overview?.id ?? null,
    next: todoLines(handsOf(world, deps.todos, goal.id)),
    hand: hand.map(line),
    links: [...kept.filter((item) => item.kind !== "page").map(line), ...found],
    borrowed: kept.filter((item) => item.kind === "page").map(line),
    benches: goal.benches.filter((bench) => !bench.archived).map((bench) => ({ name: bench.name || titleOf(bench.page), holds: bench.items.map(line) })),
    open: here && here.goal.id === goal.id ? here.open : null,
    pages: all.slice(0, READING_PAGES), more: Math.max(0, all.length - READING_PAGES),
  };
}

/** A web page out in the goal, as goal_read says it: where it is, and whether the user lets Zirma read its site. */
export interface MiddleWeb { url: string; title: string; readable: boolean }
/** The web pages in sight as the question was asked: the one it is about, and the one beside (desk.md §17.5). */
export interface MiddleWebs { asked: MiddleWeb | null; beside: MiddleWeb | null }
const NO_WEBS: MiddleWebs = { asked: null, beside: null };
/** What the user does to have a web page read, as a model tells them. */
export const EYE = "if they want you to, they press the eye in the line at the page's foot";
export const ASK_THERE = "to have you read it, the user presses that page and asks from the line at its foot";

/** The goal as a model reads it. Pages are named as the notes' tools take them. */
export function formatReading(reading: GoalReading, { asked, beside }: MiddleWebs = NO_WEBS): string {
  const { goal } = reading;
  const lines = [`${goal.name} (${goal.id}): ${goal.sentence}${goal.deadline ? ` (by ${goal.deadline})` : ""}${goal.state === "active" ? "" : " (put away by the user)"}`];
  // With a web page in use, or a conversation of its own, no page is: the question then names the goal's own file.
  const none = reading.open === goal.page;
  if (reading.open && reading.open === reading.overview) lines.push("The user is on its overview or in its main thread.");
  else if (reading.open && !none) lines.push(`Open now: ${titleOf(reading.open)} [page:${reading.open}]`);
  else if (none && !asked) lines.push("The user is there, with none of its pages in use.");
  const said = (web: MiddleWeb) => `${web.title ? `"${web.title}" ` : ""}${web.url}`;
  if (asked) lines.push(`In use now: a web page, ${said(asked)}. ${asked.readable ? "The user lets you read this site for this goal: goal_web reads it." : `The user has not let you read this site for this goal; ${EYE}.`}`);
  if (beside) lines.push(`Out beside it: a web page, ${said(beside)}. You know only its title and address; ${ASK_THERE}.`);
  const list = (name: string, holds: readonly string[]) => {
    if (holds.length) lines.push(`${name}:`, ...holds.slice(0, LINES_MAX).map((one) => `  - ${one}`), ...(holds.length > LINES_MAX ? [`  - and ${holds.length - LINES_MAX} more`] : []));
  };
  if (reading.next.length) list("Next, its open to-dos", reading.next);
  else lines.push("No open to-dos on it.");
  list("Kept at hand by the user", reading.hand);
  list("Its links, in the user's order", reading.links);
  list("Pages it has from elsewhere in the notes", reading.borrowed);
  list("Its workbenches, each a name the user gave two items side by side, the left one first", reading.benches.map((bench) => `${bench.name}: ${bench.holds.join("; ") || "nothing yet"}`));
  lines.push(reading.pages.length
    ? `Pages in the folder (${reading.pages.length + reading.more}): ${reading.pages.map((page) => `${titleOf(page)} [page:${page}]`).join("; ")}${reading.more ? `; and ${reading.more} more` : ""}`
    : "No other pages in the folder.");
  lines.push("Read or change a page with the notes' tools, by the path in [page:…].");
  return lines.join("\n");
}
