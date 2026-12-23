/** What devices get from the goals module (StateResponse.modules.goal). No imports, so browser code can use them.
 * docs/design/goals.md §3 has the words: a goal is one long thing the user wants to reach; its big picture says what
 * the thing is and why; its route is the stages and steps of getting there. */

/** One step of the route. `key` names it in an operation: its block id in the route's file (`s3`), or `#<n>` (the
 * n-th step, from 1) while it has none. Whether it is done is the user's word, never Zirma's judgement. */
export interface GoalStep {
  key: string;
  title: string;
  done: boolean;
}

/** One stage of the route. A stage with no steps yet is a later stretch: one line, laid out when the user gets there. */
export interface GoalStage {
  title: string;
  steps: GoalStep[];
}

export interface GoalSummary {
  /** Stable: kept in the goal's own file, so renaming its folder loses nothing. */
  id: string;
  /** The folder's name: a short handle the user can change. */
  name: string;
  /** The folder itself, as a path in the notes (`目标/学机器学习`): a page in it belongs to this goal. */
  folder: string;
  /** The goal's own file in that folder (its sentence, deadline, colour): kept out of the pages its Home lists and its
   * folder counts, as its cover is. */
  page: string;
  /** The goal in the user's own words. Zirma never rewrites it. */
  sentence: string;
  /** `YYYY-MM-DD`, the user's; null while they have not set one. */
  deadline: string | null;
  /** Sittings a week, the user's; null while not set. */
  pace: number | null;
  /** How much of the big picture there is: its parts, and the topics in them. */
  parts: number;
  topics: number;
  stages: GoalStage[];
  /** Where its folder stands on the shelf (docs/design/workbench.md §3): one being worked on, one set down for now,
   * one that is done. The user's word (`state:` in the goal's own file); `active` when it says nothing. */
  state: GoalState;
  /** The folder's colour, one of the seven the areas of life have (tokens.css `data-k`): the user's (`color:` in the
   * goal's file), else one that stays with the goal. */
  hue: GoalHue;
  /** Its workbenches, archived ones too, each level in the order the user put it in (docs/design/desk.md §17.7). */
  benches: GoalBench[];
}

/** One of a thing's workbenches: a page under the folder's cover (`工作台/推一遍反向传播.md`), so it goes with the folder.
 * What is on it is read by itself (`goal.bench`). How a device has it laid out stays on that device. */
export interface GoalBench {
  /** Stable: kept in its page, so renaming or moving the page loses nothing. */
  id: string;
  /** As the user wrote it, also where a file could not be called that. */
  name: string;
  /** 「下次」: the user's line to themselves; empty when they left none. */
  next: string;
  archived: boolean;
  /** The bench whose folder its page is in; null at the outermost level. */
  parent: string | null;
  page: string;
}

/** One of a workbench's own materials: a page of the notes, a web page or a conversation. A reference: the thing itself
 * stays where it is, and two benches may hold the same one. */
export type BenchItem = { kind: "page"; page: string } | { kind: "web"; url: string } | { kind: "chat"; id: string };

export const GOAL_STATES = ["active", "paused", "done"] as const;
export type GoalState = (typeof GOAL_STATES)[number];
/** In the order a new folder takes them (docs/design/style.md §2.1). */
export const GOAL_HUES = ["blue", "green", "violet", "orange", "teal", "yellow", "pink"] as const;
export type GoalHue = (typeof GOAL_HUES)[number];

/** A way a folder can start (docs/design/workbench.md §7): its cover, and the pages it has besides. Data of the
 * user's: the ones Zirma comes with are a sample. */
export interface GoalTemplate {
  id: string;
  /** A few words: 刷题备考. */
  name: string;
  /** The cover's words: its components, each a `zirma` block, in order. */
  bench: string;
  /** The pages a new folder gets besides its cover and the goal's own file: a name, and words (most have none). */
  pages: Array<{ title: string; text: string }>;
}

export interface GoalTemplates {
  list: GoalTemplate[];
  /** The user has changed them; false while they are the sample. */
  custom: boolean;
}

export interface GoalsSnapshot {
  goals: GoalSummary[];
  templates: GoalTemplates;
}

/** What a closed folder shows of what is in it (docs/design/workbench.md §3): when it was last worked in, from the
 * note Zirma keeps in it. */
export interface GoalShelfLine {
  /** When the user last wrote in the folder, as the note says where they stopped: that page's last change (ms).
   * Null with no note yet, or one that names no page. */
  last: number | null;
}

/** A page of a thing's folder lately written in (docs/design/workbench.md §16.14 「最近」): which thing it is in, the
 * page, and when it last changed (ms). */
export interface GoalRecent { goal: string; page: string; mtime: number }

/** A page of a goal, as a page of the notes: where it is, so the notes' editor can open it. */
export interface GoalPages {
  folder: string;
  goal: string;
  picture: string | null;
  route: string | null;
  /** The folder's cover, its workbench (docs/design/workbench.md §4.1): null while the folder has none. */
  bench: string | null;
}

/** The big picture as its file says it: what comes before the first part is the whole thing explained; a part is a
 * second-level heading, a topic a third-level one under it. Parts without topics (sources, what was not found) come
 * after the board. Every text is Markdown. */
export interface GoalPicture {
  whole: string;
  parts: Array<{ title: string; line: string; topics: Array<{ title: string; body: string }> }>;
  more: Array<{ title: string; text: string }>;
}

export interface GoalRoute {
  intro: string;
  stages: Array<{ title: string; note: string; steps: Array<GoalStep & { body: string }> }>;
}

export interface GoalDetail extends GoalSummary {
  /** Why the user wants it: theirs to write, never Zirma's. */
  why: string;
  /** The sites Zirma may read on this thing's desk (docs/design/workbench.md §16.6): the user let it, one by one, with
   * 「让 Zirma 看这个网站」 on the page's bar; kept in the goal's file (`reads:`). */
  reads: string[];
  pages: GoalPages;
  picture: GoalPicture;
  route: GoalRoute;
  /** Its main thread (docs/design/desk.md §4): the conversation that began on its main thread page; null before the
   * user first said something there. */
  thread: string | null;
  /** Whether its big picture and its method (the route's page) have words of their own (desk.md §4.1 6). Opening the
   * thing goes to its overview once both have, to its main thread before. */
  written: { picture: boolean; route: boolean };
  /** The drafts agreed in its main thread, oldest first: which page, the turn that wrote it, and when it was agreed.
   * The main thread draws each under its turn as one line (desk.md §4.1 4, 5). */
  settled: GoalSettled[];
  /** The turns of its main thread that asked Zirma to change a draft, each with the words the user said: what the
   * thread shows of such a turn's message. */
  revised: Array<{ runId: string; request: string }>;
}

/** A draft of the big picture or the method that the user agreed to in the main thread. */
export interface GoalSettled { id: string; page: "picture" | "route"; runId: string | null; at: string }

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

export const GOAL_OPS = ["goal.create", "goal.update", "goal.step", "goal.page", "goal.write", "goal.remove", "goal.restore", "goal.attach", "goal.detach", "goal.tidy", "goal.templates_set", "goal.template_save", "goal.place", "goal.bench_make", "goal.bench_change", "goal.bench_order", "goal.bench_add"] as const;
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
