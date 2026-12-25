/** What devices get from the goals module (StateResponse.modules.goal). No imports, so browser code can use them.
 * docs/design/goals.md §3 has the words: a goal is one long thing the user wants to reach. */

export interface GoalSummary {
  /** Stable: kept in the goal's own file, so renaming its folder loses nothing. */
  id: string;
  /** The folder's name: a short handle the user can change. */
  name: string;
  /** The folder itself, as a path in the notes (`目标/学机器学习`): a page in it belongs to this goal. */
  folder: string;
  /** The goal's own file in that folder (its sentence, deadline, colour): kept out of the pages its overview counts and its
   * folder counts, as its cover is. */
  page: string;
  /** The goal in the user's own words. Zirma never rewrites it. */
  sentence: string;
  /** `YYYY-MM-DD`, the user's; null while they have not set one. */
  deadline: string | null;
  /** Sittings a week, the user's; null while not set. */
  pace: number | null;
  /** Whether its folder is on the shelf or put away (docs/design/desk.md §17.1). The user's word (`state:` in the goal's
   * own file); `active` when it says nothing. */
  state: GoalState;
  /** The group its folder stands in on the shelf, by the name the user gave it (`group:` in the goal's own file); null
   * for none. */
  group: string | null;
  /** The folder's colour, one of the seven the areas of life have (tokens.css `data-k`): the user's (`color:` in the
   * goal's file), else one that stays with the goal. */
  hue: GoalHue;
  /** Its workbenches, archived ones too, in the order the user put them in (docs/design/desk.md §17.7). */
  benches: GoalBench[];
}

/** One of a thing's workbenches: a name the user gave two things side by side (docs/design/desk.md §17.4). It is a page
 * under the folder's cover (`工作台/推一遍反向传播.md`), so it goes with the folder. How wide a device has them, and
 * where each was read to, stays on that device. */
export interface GoalBench {
  /** Stable: kept in its page, so renaming or moving the page loses nothing. */
  id: string;
  /** As the user wrote it, also where a file could not be called that. */
  name: string;
  archived: boolean;
  /** The two, the left one first: the first two its page names. */
  items: BenchItem[];
  page: string;
}

/** A page of the notes, a web page or a conversation, as a workbench or a thing's own lists name it. A reference: the
 * thing itself stays where it is. `name`: what the user calls it there, when they said. */
export type BenchItem = ({ kind: "page"; page: string } | { kind: "web"; url: string } | { kind: "chat"; id: string }) & { name?: string };

/** A web address as a row of a page can say it: a bar or an angle bracket in it would end it there. */
export const rowUrl = (url: string): string => url.replace(/[|<>]/g, encodeURIComponent);

/** The conversation a workbench names for the thing's main thread, whichever that is by then (docs/design/desk.md
 * §17.7); no conversation has this id. */
export const MAIN_CHAT = "main";

/** Two addresses that open the same page, written two ways: as they are typed, or as a row has them. */
export const sameUrl = (a: string, b: string): boolean => { try { return rowUrl(new URL(a).href) === rowUrl(new URL(b).href); } catch { return a === b; } };
export const sameItem = (a: BenchItem, b: BenchItem): boolean =>
  a.kind === "page" ? b.kind === "page" && a.page === b.page : a.kind === "web" ? b.kind === "web" && sameUrl(a.url, b.url) : b.kind === "chat" && a.id === b.id;
/** Whether an item is the thing's without being on any list: a page of its folder, or its main thread. */
export const isOwn = (item: BenchItem, folder: string): boolean => (item.kind === "page" ? item.page.startsWith(`${folder}/`) : item.kind === "chat" && item.id === MAIN_CHAT);

/** What a thing's cover lists (docs/design/desk.md §17.7), each in the user's order: what the thing has that is not a
 * page of its folder (web pages, pages of the notes from elsewhere, conversations begun elsewhere), and what the user
 * keeps at hand (「手边」). */
export interface GoalThings { kept: BenchItem[]; hand: BenchItem[] }
/** The first of the two of every goal, by the goal's id (the query `goal.kept`). */
export type GoalsKept = Record<string, BenchItem[]>;

export type GoalState = "active" | "archived";
/** What a goal's file says of it. One set down or finished, as a file could say before v0.11, is put away too; the file
 * is not changed for that (docs/design/desk.md §17.8). */
export const stateOf = (said: string | null): GoalState => (said === "archived" || said === "paused" || said === "done" ? "archived" : "active");
/** The longest name a group on the shelf may have, and a workbench; and the longest sentence of a goal. */
export const GROUP_MAX = 60, BENCH_MAX = 200, SENTENCE_MAX = 500;
/** In the order a new folder takes them (docs/design/style.md §2.1). */
export const GOAL_HUES = ["blue", "green", "violet", "orange", "teal", "yellow", "pink"] as const;
export type GoalHue = (typeof GOAL_HUES)[number];

export interface GoalsSnapshot {
  /** In the user's order, put away or not. */
  goals: GoalSummary[];
  /** The shelf's groups in the user's order, those with nothing in them too. */
  groups: string[];
}

/** A page of a goal, as a page of the notes: where it is, so the notes' editor can open it. */
export interface GoalPages {
  folder: string;
  goal: string;
  picture: string | null;
  route: string | null;
  /** The folder's cover, its workbench (docs/design/workbench.md §4.1): null while the folder has none. */
  bench: string | null;
}

export interface GoalDetail extends GoalSummary {
  /** Why the user wants it: theirs to write, never Zirma's. */
  why: string;
  /** The sites Zirma may read on this thing's desk (docs/design/workbench.md §16.6): the user let it, one by one, with
   * 「让 Zirma 看这个网站」 on the page's bar; kept in the goal's file (`reads:`). */
  reads: string[];
  pages: GoalPages;
  /** Its main thread (docs/design/desk.md §4): the conversation that began on its main thread page; null before the
   * user first said something there. */
  thread: string | null;
  /** The drafts agreed in its main thread, oldest first: which page, the turn that wrote it, and when it was agreed.
   * The main thread draws each under its turn as one line (desk.md §4.1 4, 5). */
  settled: GoalSettled[];
  /** The turns of its main thread that asked Zirma to change a draft, each with the words the user said: what the
   * thread shows of such a turn's message. */
  revised: Array<{ runId: string; request: string }>;
  /** The lists of to-dos agreed in its main thread (desk.md §17.3), oldest first, each a line under its turn. */
  listed: GoalListed[];
}

/** A draft of the big picture or the method that the user agreed to in the main thread. */
export interface GoalSettled { id: string; page: "picture" | "route"; runId: string | null; at: string }
/** A list of to-dos Zirma proposed in the main thread that the user agreed to: how many of them, less what they left out. */
export interface GoalListed { id: string; n: number; runId: string | null; at: string }

/** One of the user's own notes or saved links, found for a goal (look.ts): a page by its id or a link by its address, what
 * it is called, and where it is (the page it is under, the site it is on). */
export interface FoundThing { ref: string; name: string; at: string }
/** What one of a goal's automations came back with (results.ts): the run, the automation's name, the conversation it is
 * in, when, and the first line of it. */
export interface GoalResult { id: string; title: string; conversation: string; at: string; failed: boolean; line: string }

/** The operations a device may ask of the goals module (POST /api/ops/<name>). Writing the big picture and the
 * route by hand is the notes' own save (POST /api/notes/save): they are pages of the notes. */
/** A goal's work by whose hands it is in now (docs/design/one-place.md §2): each piece is a thing the user already
 * has, named by its ref (`todo:<id>`, `automation:<id>`). */
export interface GoalHands {
  goal: string;
  /** The user's: open todos on the goal that wait on nobody; what is in progress first, then by due day. */
  mine: Array<{ ref: string; id: string; title: string; doing: boolean; due: string | null; at: string | null }>;
  /** Someone else's: open todos that wait on a person, the longest wait first. `days` since `since`, by local days. */
  others: Array<{ ref: string; id: string; title: string; waitingOn: string; since: string | null; days: number | null }>;
  /** Zirma's: the automations on the goal that are on, with when each next runs and how its last run went. */
  zirma: Array<{ ref: string; id: string; title: string; nextAt: string | null; lastAt: string | null; lastState: string | null }>;
  /** In nobody's hands any more: how many of the goal's todos were finished this week (the user's local week, from
   * Monday). What a desk's progress row counts (docs/design/workbench.md §16.5). */
  doneThisWeek: number;
}

export const GOAL_OPS = ["goal.create", "goal.update", "goal.page", "goal.write", "goal.remove", "goal.restore", "goal.attach", "goal.detach", "goal.tidy", "goal.place", "goal.archive", "goal.unarchive", "goal.group_make", "goal.group_rename", "goal.group_order", "goal.group_remove", "goal.bench_make", "goal.bench_change", "goal.bench_order", "goal.bench_hold", "goal.bench_remove", "goal.bench_restore", "goal.list_add", "goal.list_take", "goal.list_sort", "goal.next_add", "goal.next_take"] as const;
export type GoalOp = (typeof GOAL_OPS)[number];

/** A web address's site as a desk keeps it for 「让 Zirma 看这个网站」: its host, lower-cased, without `www.`; null
 * for anything that is not an http or https address. */
export function siteOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.hostname.toLowerCase().replace(/^www\./, "") || null : null;
  } catch { return null; }
}

/** The `reads:` property as written: sites one after another, separated by commas. */
export const readsOf = (said: string | null): string[] => [...new Set((said ?? "").split(",").map((one) => one.trim().toLowerCase()).filter((one) => /^[a-z0-9.\-:[\]]+$/.test(one)))];
