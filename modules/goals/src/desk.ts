/** A goal's desk as Zirma reads it (docs/design/workbench.md §16.6; D1): which thing it is, what stands on its
 * workbench (the components of its cover page, in the order they stand, each with what it holds now), the pages in
 * its folder, and the page the user has open there when the question was asked from the desk. Nothing here writes,
 * and nothing is kept: the desk is read from the cover page, the folder and the todo list as they are now.
 *
 * A component this version does not know how to read is still named, so Zirma can say it is there. */
import { readdirSync, type Dirent } from "node:fs";
import { actingTurn, type World } from "@zirma/module-kit";
import type { Library } from "@zirma/module-notes";
import { doorsOf, layoutBench, parsePage, propOf, widgetOf, type Widget } from "@zirma/module-notes/markdown";
import { findPage, GoalError, listGoals, pageIds } from "./domain.ts";
import { findGoal, handsOf, type GoalTodos } from "./hands.ts";
import type { GoalHands, GoalSummary } from "./types.ts";

/** The view the goals have in the workspace: a question asked from it carries the page open on a desk. */
const VIEW = /^goal\./;
/** The most pages of a folder that are listed by name; the rest are counted. */
export const DESK_PAGES = 60;

export interface DeskPiece {
  /** The component's name in its block: `todos`, `doors`, `note`, … */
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

/** What one component holds now. `folder`: the goal's, where a page it names is looked for. */
function holdsOf(widget: Widget, folder: string, hands: () => GoalHands): string[] {
  if (widget.kind === "todos") return todoLines(hands());
  if (widget.kind === "doors") return doorsOf(widget).map((door) => `${door.name || (door.to.kind === "web" ? door.to.url : door.to.target)} → ${door.to.kind === "web" ? door.to.url : `[page:${door.to.target.includes("/") ? door.to.target : `${folder}/${door.to.target}`}]`}`);
  if (widget.kind === "note") { const page = propOf(widget, "page"); return page ? [`what is jotted here goes to [page:${page.includes("/") ? page : `${folder}/${page}`}]`] : []; }
  return [];
}

/** A goal's desk, read now. `ref`: the goal's id or a distinctive part of its name; left out, the goal whose desk the
 * question was asked from. */
export function deskOf(world: World, deps: { library: Library; todos?: GoalTodos }, ref?: string): GoalDesk {
  const here = atDesk(world);
  const goal = ref?.trim() ? findGoal(world, ref) : here?.goal;
  if (!goal) throw new GoalError("bad_input", "Say which goal: the user is not asking from a goal's desk");
  const cover = findPage(deps.library, goal.folder, "bench");
  const widgets = cover ? parsePage(cover.text).blocks.map((source) => widgetOf(source.block)) : [];
  const places = layoutBench(widgets).places;
  let read: GoalHands | null = null;
  const hands = () => (read ??= handsOf(world, deps.todos, goal.id));
  const pieces = widgets.flatMap((widget, index): DeskPiece[] => {
    const at = places[index].at;
    return widget && at !== "words" ? [{ kind: widget.kind, at, holds: at === "off" ? [] : holdsOf(widget, goal.folder, hands) }] : [];
  });
  // Not listed as pages: the goal's own file, its cover, and the note Zirma keeps there (each under either name).
  const own = new Set([...pageIds(goal.folder, "goal"), ...pageIds(goal.folder, "bench"), ...pageIds(goal.folder, "now")]);
  const all = pagesUnder(deps.library, goal.folder).filter((id) => !own.has(id));
  return {
    goal, bench: cover?.id ?? null, pieces,
    open: here && here.goal.id === goal.id ? here.open : null,
    pages: all.slice(0, DESK_PAGES), more: Math.max(0, all.length - DESK_PAGES),
  };
}

const AT = { main: "the main one", strip: "the strip", small: "small", off: "taken off, kept in the page" } as const;
const titleOf = (page: string) => page.slice(page.lastIndexOf("/") + 1);

/** The desk as a model reads it. Pages are named as the notes' tools take them. */
export function formatDesk(desk: GoalDesk): string {
  const { goal } = desk;
  const lines = [`${goal.name} (${goal.id}): ${goal.sentence}${goal.deadline ? ` (by ${goal.deadline})` : ""}${goal.state === "active" ? "" : ` (${goal.state === "paused" ? "put down for now" : "done"})`}`];
  if (desk.open) lines.push(desk.open === desk.bench ? "Open on the desk now: the workbench itself." : `Open on the desk now: ${titleOf(desk.open)} [page:${desk.open}]`);
  if (!desk.bench) lines.push("The folder has no workbench page yet.");
  else if (!desk.pieces.length) lines.push(`The workbench [page:${desk.bench}] has nothing on it.`);
  else {
    lines.push(`On the workbench [page:${desk.bench}], in the order they stand:`);
    for (const piece of desk.pieces) {
      lines.push(`- ${piece.kind} (${AT[piece.at]})${piece.at === "off" ? "" : piece.kind === "todos" ? `: ${piece.holds.length} open` : piece.holds.length || piece.kind === "doors" ? `: ${piece.holds.length}` : ""}`);
      lines.push(...piece.holds.map((line) => `  - ${line}`));
    }
  }
  lines.push(desk.pages.length
    ? `Pages in the folder (${desk.pages.length + desk.more}): ${desk.pages.map((page) => `${titleOf(page)} [page:${page}]`).join("; ")}${desk.more ? `; and ${desk.more} more` : ""}`
    : "No other pages in the folder.");
  lines.push("Read or change a page with the notes' tools, by the path in [page:…].");
  return lines.join("\n");
}
