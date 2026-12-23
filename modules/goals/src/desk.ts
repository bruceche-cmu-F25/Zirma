/** A goal's desk as Zirma reads it (docs/design/workbench.md §16.6; D1): which thing it is, what stands on its
 * workbench (the components of its cover page, in the order they stand, each with what it holds now), the pages in
 * its folder, and the page the user has open there when the question was asked from the desk. Nothing here writes,
 * and nothing is kept: the desk is read from the cover page, the folder, the todo list and the saved links as they
 * are now.
 *
 * The goals module does not import the modules those belong to: the code that puts the home node together hands it
 * the little it reads of each (`GoalTodos`, `GoalLinks`).
 *
 * A component this version does not know how to read is still named, so Zirma can say it is there. */
import { readdirSync, type Dirent } from "node:fs";
import { actingTurn, Refused, type World } from "@zirma/module-kit";
import type { Library } from "@zirma/module-notes";
import { kindNow, layoutBench, linksOf, parsePage, propOf, widgetOf, type Widget } from "@zirma/module-notes/markdown";
import { findPage, listGoals, pageIds } from "./domain.ts";
import { findGoal, handsOf, type GoalTodos } from "./hands.ts";
import type { GoalHands, GoalSummary } from "./types.ts";

/** What the Mac app's browser pane shows, as the goals read it: on a desk it is the web page out in the middle
 * (docs/design/workbench.md §16.4 网页). The home node hands the way to it in (GoalsOptions.browser); the goals do not
 * import the node. */
export interface WebLike { open: boolean; url?: string; title?: string; loading?: boolean; text?: string; console?: string[] }
export interface GoalBrowser {
  /** Its address and title, without reading the page. */
  where(): Promise<WebLike>;
  /** Its visible text and what it logged as warnings and errors. */
  read(): Promise<WebLike>;
}

/** The view the goals have in the workspace: a question asked from it carries the page open on a desk. */
const VIEW = /^goal\./;
/** The most pages of a folder that are listed by name; the rest are counted. */
export const DESK_PAGES = 60;

/** A link saved in Links, as the goals read it: only its address, its name and whether the user has looked at it
 * (`unread`, `seen`, `todo`). */
export interface LinkLike { url: string; title: string; state: string }
/** The saved links as the goals read them. */
export type GoalLinks = (world: World) => readonly LinkLike[];

export interface DeskPiece {
  /** The component's name: `todos`, `links`, `note`, … (a `doors` block of before is `links`). */
  kind: string;
  /** Where it stands: the main one, the strip, one of the small ones, or taken off and kept in the page. */
  at: "main" | "strip" | "small" | "off";
  /** What it holds now, a line each; none for one this version does not read. */
  holds: string[];
}

export interface GoalDesk {
  goal: GoalSummary;
  /** The page open on the desk, when the question was asked from this goal's desk; null otherwise. */
  open: string | null;
  /** The cover page; null while the folder has none. */
  bench: string | null;
  pieces: DeskPiece[];
  /** The folder's other pages, by path; the goal's own file, its cover and the note Zirma keeps are not among them. */
  pages: string[];
  /** How many pages the folder has beyond the ones listed. */
  more: number;
}

/** The goal whose desk the question being answered was asked from, with the page open there; null when it was asked
 * from anywhere else. A goal's page is told by its folder, as the workspace tells it. */
export function atDesk(world: World): { goal: GoalSummary; open: string } | null {
  const turn = actingTurn(world);
  if (!turn?.view || !VIEW.test(turn.view) || !turn.open) return null;
  const open = turn.open;
  const goal = listGoals(world).find((one) => open === one.folder || open.startsWith(`${one.folder}/`));
  return goal ? { goal, open } : null;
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

/** A thing's links, a line each: its name, where it leads, whether it is kept at the top, and what Links says of it
 * (looked at or not) when it is saved there. One Zirma found that the user has not kept yet says so. */
function linkLines(widget: Widget, folder: string, saved: () => ReadonlyMap<string, LinkLike>): string[] {
  return linksOf(widget).map(({ link }) => {
    if (link.to.kind === "page") return `${link.name || link.to.target} → [page:${link.to.target.includes("/") ? link.to.target : `${folder}/${link.to.target}`}]`;
    if (link.to.kind === "chat") return `${link.name || "a conversation"} → zirma://chat/${link.to.id}`;
    const known = saved().get(link.to.url);
    const marks = [link.found !== undefined ? `found by you, not kept yet${link.found ? `: ${link.found}` : ""}` : null, link.pin ? "kept at the top" : null, known ? LOOKED[known.state] ?? null : null].filter(Boolean);
    return `${link.name || known?.title || link.to.url} → ${link.to.url}${marks.length ? ` (${marks.join("; ")})` : ""}`;
  });
}

/** What one component holds now. `folder`: the goal's, where a page it names is looked for. */
function holdsOf(widget: Widget, folder: string, hands: () => GoalHands, saved: () => ReadonlyMap<string, LinkLike>): string[] {
  if (widget.kind === "todos") return todoLines(hands());
  if (kindNow(widget.kind) === "links") return linkLines(widget, folder, saved);
  if (widget.kind === "note") { const page = propOf(widget, "page"); return page ? [`what is jotted here goes to [page:${page.includes("/") ? page : `${folder}/${page}`}]`] : []; }
  return [];
}

/** A goal's desk, read now. `ref`: the goal's id or a distinctive part of its name; left out, the goal whose desk the
 * question was asked from. */
export function deskOf(world: World, deps: { library: Library; todos?: GoalTodos; links?: GoalLinks }, ref?: string): GoalDesk {
  const here = atDesk(world);
  const goal = ref?.trim() ? findGoal(world, ref) : here?.goal;
  if (!goal) throw new Refused("invalid", "Say which goal: the user is not asking from a goal's desk");
  const cover = findPage(deps.library, goal.folder, "bench");
  const widgets = cover ? parsePage(cover.text).blocks.map((source) => widgetOf(source.block)) : [];
  const places = layoutBench(widgets).places;
  let read: GoalHands | null = null;
  const hands = () => (read ??= handsOf(world, deps.todos, goal.id));
  let links: Map<string, LinkLike> | null = null;
  const saved = () => (links ??= new Map((deps.links?.(world) ?? []).map((one) => [one.url, one])));
  const pieces = widgets.flatMap((widget, index): DeskPiece[] => {
    const at = places[index].at;
    return widget && at !== "words" ? [{ kind: kindNow(widget.kind), at, holds: at === "off" ? [] : holdsOf(widget, goal.folder, hands, saved) }] : [];
  });
  // Not listed as pages: the goal's own file, its cover, and the note Zirma keeps there (each under either name); and
  // its workbenches, which say what is on them and hold no words.
  const own = new Set([...pageIds(goal.folder, "goal"), ...pageIds(goal.folder, "bench"), ...pageIds(goal.folder, "now"), ...goal.benches.map((bench) => bench.page)]);
  const all = pagesUnder(deps.library, goal.folder).filter((id) => !own.has(id));
  return {
    goal, bench: cover?.id ?? null, pieces,
    open: here && here.goal.id === goal.id ? here.open : null,
    pages: all.slice(0, DESK_PAGES), more: Math.max(0, all.length - DESK_PAGES),
  };
}

const AT = { main: "the main one", strip: "the strip", small: "small", off: "taken off, kept in the page" } as const;
const titleOf = (page: string) => page.slice(page.lastIndexOf("/") + 1);

/** The web page out on the desk, as goal_desk says it: where it is, and whether the user lets Zirma read it. */
export interface DeskWeb { url: string; title: string; readable: boolean }

/** The desk as a model reads it. Pages are named as the notes' tools take them. */
export function formatDesk(desk: GoalDesk, web: DeskWeb | null = null): string {
  const { goal } = desk;
  const lines = [`${goal.name} (${goal.id}): ${goal.sentence}${goal.deadline ? ` (by ${goal.deadline})` : ""}${goal.state === "active" ? "" : ` (${goal.state === "paused" ? "put down for now" : "done"})`}`];
  // A web page in use leaves the address naming no page (the cover stands for none), so the web page is the one in use.
  const webInUse = !!web && desk.open === desk.bench;
  if (desk.open && !webInUse) lines.push(desk.open === desk.bench ? "Open on the desk now: the workbench itself." : `Open on the desk now: ${titleOf(desk.open)} [page:${desk.open}]`);
  if (web) {
    const page = `${web.title ? `"${web.title}" ` : ""}${web.url}`;
    lines.push(`${webInUse ? "In use in the middle of the desk now: a web page" : "Out in the middle beside it: a web page"}, ${page}. ${web.readable ? "The user lets you read this site on this desk: goal_web reads it." : "The user has not let you read this site on this desk; if they want you to, they press 「让 Zirma 看」 on the page's bar."}`);
  }
  if (!desk.bench) lines.push("The folder has no workbench page yet.");
  else if (!desk.pieces.length) lines.push(`The workbench [page:${desk.bench}] has nothing on it.`);
  else {
    lines.push(`On the workbench [page:${desk.bench}], in the order they stand:`);
    for (const piece of desk.pieces) {
      lines.push(`- ${piece.kind} (${AT[piece.at]})${piece.at === "off" ? "" : piece.kind === "todos" ? `: ${piece.holds.length} open` : piece.holds.length || piece.kind === "links" ? `: ${piece.holds.length}` : ""}`);
      lines.push(...piece.holds.map((line) => `  - ${line}`));
    }
  }
  lines.push(desk.pages.length
    ? `Pages in the folder (${desk.pages.length + desk.more}): ${desk.pages.map((page) => `${titleOf(page)} [page:${page}]`).join("; ")}${desk.more ? `; and ${desk.more} more` : ""}`
    : "No other pages in the folder.");
  lines.push("Read or change a page with the notes' tools, by the path in [page:…].");
  return lines.join("\n");
}
