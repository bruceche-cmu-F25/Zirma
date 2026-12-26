/** The goals module's rules (docs/design/goals.md 4.1): a goal is a folder in the notes; its files are the truth.
 * `goal_goals` is an index of them that can be dropped and built again. */
import { existsSync, readdirSync } from "node:fs";
import { carryTicket, conversationsAbout, localDate, newId, orElse, proposalsOf, recordDomainEvent, Refused, TICKET_KEY, type Migration, type World } from "@zirma/module-kit";
import { type Library, type NotesPages, safeName } from "@zirma/module-notes";
import { BENCH_NAMES, parsePage, setProperty } from "@zirma/module-notes/markdown";
import { BENCHES_MIGRATIONS, readBenches } from "./bench-page.ts";
import { isDate, readGoal, writeGoal } from "./format.ts";
import { GOAL_HUES, readsOf, stateOf, type GoalBench, type GoalDetail, type GoalListed, type GoalSettled, type GoalHue, type GoalPages, type GoalSummary } from "./types.ts";

// `goal_steps`, and the columns `parts`, `topics` and `stages`, are from when a goal's plan was read as stages and steps
// to tick off; `goal_templates` is from when a new folder was made from one. Nothing reads them now, and what the user
// put there is left where it is.
export const MIGRATIONS: Migration[] = [{
  id: "goal:1",
  sql: `
CREATE TABLE goal_goals (
  id TEXT PRIMARY KEY NOT NULL,
  folder TEXT NOT NULL,
  name TEXT NOT NULL,
  sentence TEXT NOT NULL,
  deadline TEXT,
  pace INTEGER,
  goal_page TEXT NOT NULL,
  picture_page TEXT,
  route_page TEXT,
  parts INTEGER NOT NULL DEFAULT 0,
  topics INTEGER NOT NULL DEFAULT 0,
  stages TEXT NOT NULL DEFAULT '[]',
  created TEXT
) STRICT;
CREATE TABLE goal_steps (
  goal TEXT NOT NULL,
  step TEXT NOT NULL,
  done_at TEXT NOT NULL,
  PRIMARY KEY (goal, step)
) STRICT;`,
}, {
  // The books of tidying a goal (tidy.ts, docs/design/one-place.md §4.1). `seq`: how far in the log the last
  // tidy that finished had read; `at`, `day`: when it began, and the user's day then; `runs`: how many began that
  // day. `run`, `run_seq`, `run_at`: the one under way. `failed`: when the last one failed. `asked`: the user asked
  // for one. `note_fp`: the note as Zirma last wrote it, to tell whether the user has changed it since. `offered`:
  // what the run under way was given to cite. `noted`: what the last note named as next, and where the user stopped.
  id: "goal:2",
  sql: `
CREATE TABLE goal_tidy (
  goal TEXT PRIMARY KEY NOT NULL,
  seq INTEGER NOT NULL DEFAULT 0,
  at TEXT,
  day TEXT,
  runs INTEGER NOT NULL DEFAULT 0,
  run TEXT,
  run_seq INTEGER,
  run_at TEXT,
  failed TEXT,
  asked TEXT,
  note_fp TEXT,
  offered TEXT,
  noted TEXT
) STRICT;`,
}, {
  // Where each folder stands (worked on, put down, done) and in which colour; and `goal_places`, the order the user has
  // put the folders in. That order is theirs and in no file, so it is kept apart from `goal_goals`, which is built again
  // from the files.
  id: "goal:3",
  sql: `
CREATE TABLE goal_templates (
  one INTEGER PRIMARY KEY CHECK (one = 1),
  list TEXT,
  at TEXT
) STRICT;
ALTER TABLE goal_goals ADD COLUMN state TEXT;
ALTER TABLE goal_goals ADD COLUMN hue TEXT;
CREATE TABLE goal_places (
  id TEXT PRIMARY KEY NOT NULL,
  place INTEGER NOT NULL
) STRICT;`,
}, ...BENCHES_MIGRATIONS, {
  // The shelf's groups in their order, and which automations were stopped when a folder was put away (shelf.ts).
  id: "goal:5",
  sql: `
ALTER TABLE goal_goals ADD COLUMN in_group TEXT;
CREATE TABLE goal_groups (
  name TEXT PRIMARY KEY NOT NULL,
  place INTEGER NOT NULL
) STRICT;
CREATE TABLE goal_stopped (
  goal TEXT NOT NULL,
  automation TEXT NOT NULL,
  PRIMARY KEY (goal, automation)
) STRICT;`,
}, {
  // A tidy's run is a job ticket now (core job-tickets.ts, docs/design/job-runs.md): how it stands is the ticket's, and
  // what it was given is kept by the ticket's id: how far in the log it read (`seq`), when it began (`at`), and what it
  // may cite (`offered`). How far the last tidy that came off had read is its done ticket's, so `goal_tidy` keeps
  // neither that nor a run. Its `failed` is only when looking at the goal went wrong, before there was a run.
  id: "goal:6",
  sql: `
CREATE TABLE goal_tidy_given (
  ticket TEXT PRIMARY KEY NOT NULL ${TICKET_KEY},
  seq INTEGER NOT NULL,
  at TEXT NOT NULL,
  offered TEXT
) STRICT;`,
  apply(db) {
    const given = db.prepare("INSERT INTO goal_tidy_given (ticket, seq, at, offered) VALUES (?, ?, ?, ?)");
    for (const row of db.prepare("SELECT goal, seq, at, run, run_seq, run_at, offered FROM goal_tidy").all()) {
      const job = { module: "goal", job: "tidy", subject: row.goal as string, completes: true };
      if (row.at) given.run(carryTicket(db, { ...job, run: null, was: "done", at: row.at as string }), row.seq as number, row.at as string, null);
      if (row.run) given.run(carryTicket(db, { ...job, run: row.run as string, was: "open", at: row.run_at as string }), row.run_seq as number, row.run_at as string, row.offered as string | null);
    }
    for (const column of ["seq", "at", "run", "run_seq", "run_at", "offered"]) db.exec(`ALTER TABLE goal_tidy DROP COLUMN ${column}`);
  },
}];

/** What a goal's folder and files are called when Zirma makes them, in the user's language. A folder made in the
 * other language (or by hand) is read the same. `overview` is the page a goal opens on (bench-page.ts); on disk it still
 * has the workbench's name (docs/design/goals-before-merge.md §1.1). The route's page is made as 计划, "the plan", the
 * user's own word for it (workbench.md §14, row 12). */
const NAMES = {
  zh: { root: "目标", goal: "目标", picture: "世界观", route: "计划", now: "近况", overview: BENCH_NAMES.zh, why: "我为什么要它" },
  en: { root: "Goals", goal: "Goal", picture: "Big picture", route: "Plan", now: "Now", overview: BENCH_NAMES.en, why: "Why I want it" },
} as const;
export type Lang = keyof typeof NAMES;
const LANGS = Object.keys(NAMES) as Lang[];
/** `now` is the note Zirma keeps (tidy.ts). */
type Kind = "goal" | "picture" | "route" | "now" | "overview";
/** Other names a page of a kind is read by. A folder made before the plan was called that has `路线.md`: it and
 * `计划.md` are one kind of page (docs/design/workbench.md §14, row 12). */
const ALSO: Record<Lang, Partial<Record<Kind, readonly string[]>>> = {
  zh: { route: ["路线"] },
  en: { route: ["Route"] },
};

/** A page made for the user to write in: the day it was made, and no words yet. */
const emptyPage = () => `---\ncreated: ${localDate()}\n---\n`;

const isHue = (value: unknown): value is GoalHue => (GOAL_HUES as readonly unknown[]).includes(value);
/** The colour a goal has while its file names none: one that stays with it (by its id), so the shelf does not change
 * colours when a folder is added or taken away. */
function hueOf(id: string): GoalHue {
  let sum = 0;
  for (const char of id) sum = (sum * 31 + char.codePointAt(0)!) % 9973;
  return GOAL_HUES[sum % GOAL_HUES.length];
}

/** What a goal's page of a kind is called when Zirma makes it, in a language. */
export const goalPageName = (lang: Lang, kind: Kind): string => NAMES[lang][kind];

/** Every id a goal's page of a kind may have, whichever language and name it was made under; the name Zirma gives
 * it comes first. Nothing is read. */
export function pageIds(folder: string, kind: Kind): string[] {
  return LANGS.flatMap((lang) => [NAMES[lang][kind], ...(ALSO[lang][kind] ?? [])]).map((name) => `${folder}/${name}`);
}

/** One of a goal's pages, whichever language and name it was made under. */
export function findPage(library: Library, folder: string, kind: Kind): { id: string; text: string; fp: string } | null {
  for (const id of pageIds(folder, kind)) {
    const read = library.read(id);
    if (read) return { id, text: read.text, fp: read.fp };
  }
  return null;
}

/** The two pages a goal's main thread may settle (docs/design/desk.md v0.7 §4.1), each only if the user wants it: the
 * big picture (what it is, why) and the method (how, in stages; the route's page). */
export const THREAD_PAGES = ["picture", "route"] as const;
export type ThreadPage = (typeof THREAD_PAGES)[number];
/** The step a draft of one of the two pages runs once the user agrees (thread.ts). */
export const WRITE_OP = "goal.write";
/** The step of a list of to-dos agreed there (next.ts): one of them, on the todo list and on the goal. */
export const NEXT_OP = "goal.next_add";

/** A page's own words: what is left without its properties and its title. Empty for a page as a new folder has it. */
export function pageWords(text: string): string {
  const page = parsePage(text);
  const body = page.front ? page.body.slice(page.front.end) : page.body;
  return body.replace(/^\s*#\s+[^\n]*\n/, "").trim();
}

/** The goal's main thread (docs/design/desk.md v0.7 §4, §10.1): the one conversation about the whole goal, begun on its
 * page of its own or from the overview and come back to there. Asked from either, a question has the goal's overview
 * page open (core refs.ts); asked anywhere else in the goal it has the page in use, or the goal's own
 * file while a web page is (packages/ui modules.ts `thingAt`). So this is the conversation asked on the overview that was
 * last going on; a new one begun there takes its place. Null before the first question there, or while the folder has
 * no overview. No file of the user's and no table records which one it is. */
export function threadOf(world: World, library: Library, goal: string): string | null {
  const overview = findPage(library, goalPages(world, goal).folder, "overview");
  return overview ? conversationsAbout(world, "note", overview.id, { hows: ["asked"], limit: 1 })[0]?.id ?? null : null;
}

/** What a main thread shows of its drafts and lists besides the ones waiting: the ones the user agreed to, oldest first,
 * and the turns that asked for a change to a draft, with the user's words. */
function draftsIn(world: World, thread: string | null): Pick<GoalDetail, "settled" | "revised" | "listed"> {
  const made = thread ? proposalsOf(world, thread) : [], drafts = made.filter((proposal) => proposal.steps[0]?.op === WRITE_OP);
  const settled = drafts.flatMap((proposal): GoalSettled[] => {
    const page = (proposal.steps[0]?.input as { page?: unknown } | undefined)?.page;
    if (proposal.state !== "executed" || (page !== "picture" && page !== "route")) return [];
    return [{ id: proposal.id, page, runId: proposal.runId, at: proposal.decidedAt ?? proposal.updatedAt }];
  });
  const listed = made.filter((proposal) => proposal.steps[0]?.op === NEXT_OP && proposal.state === "executed")
    .map((proposal): GoalListed => ({ id: proposal.id, n: proposal.steps.filter((step) => !step.dropped).length, runId: proposal.runId, at: proposal.decidedAt ?? proposal.updatedAt }));
  return { settled, revised: drafts.flatMap((proposal) => (proposal.revisedBy ? [proposal.revisedBy] : [])), listed };
}

/** The folders that may be goals: the ones directly under `目标/` and `Goals/`. */
function goalFolders(library: Library): string[] {
  const out: string[] = [];
  for (const lang of LANGS) {
    const root = NAMES[lang].root;
    let names: string[];
    try {
      names = readdirSync(library.folder(root), { withFileTypes: true }).filter((entry) => entry.isDirectory() && !entry.name.startsWith(".")).map((entry) => entry.name);
    } catch { continue; }
    for (const name of names.sort((a, b) => a.localeCompare(b))) out.push(`${root}/${name}`);
  }
  return out;
}

interface Indexed {
  id: string; folder: string; name: string; sentence: string; deadline: string | null; pace: number | null;
  goal_page: string; picture_page: string | null; route_page: string | null; created: string | null;
  /** As the goal's file says them; null for a file that says nothing, or a colour the shelf does not know. */
  state: string | null; hue: GoalHue | null; in_group: string | null;
  benches: string;
}

/** `known`: the goal's benches as the index has them, told by its id. */
function readFolder(world: World, notes: NotesPages, library: Library, folder: string, owns: (id: string) => boolean, known: (id: string) => readonly GoalBench[]): Indexed | null {
  const goal = findPage(library, folder, "goal");
  if (!goal) return null;
  const file = readGoal(goal.text);
  let id = file.id;
  // A folder made by hand, or a copy of another goal's folder: it gets an id of its own, written in its file.
  if (!id || !owns(id)) {
    id = `g${newId().replace(/[^A-Za-z0-9]/g, "")}`;
    if (!notes.save(world, { id: goal.id, base: goal.fp, text: setProperty(goal.text, "zirma-goal", id) }).ok) return null;
  }
  const picture = findPage(library, folder, "picture"), route = findPage(library, folder, "route");
  return {
    id, folder, name: folder.slice(folder.indexOf("/") + 1), sentence: file.sentence, deadline: file.deadline, pace: file.pace,
    goal_page: goal.id, picture_page: picture?.id ?? null, route_page: route?.id ?? null,
    created: file.created,
    state: file.state, hue: isHue(file.color) ? file.color : null, in_group: file.group,
    benches: JSON.stringify(readBenches(world, notes, {
      id: folder, overviews: pageIds(folder, "overview"), overview: findPage(library, folder, "overview")?.text ?? null,
      known: new Map(known(id).map((bench) => [bench.id, bench.page])),
    })),
  };
}

const benchesIn = (row: Record<string, unknown>) => JSON.parse(row.benches as string) as GoalBench[];

const COLUMNS = ["id", "folder", "name", "sentence", "deadline", "pace", "goal_page", "picture_page", "route_page", "created", "state", "hue", "in_group", "benches"] as const;

/** Reads the goals' folders into the index. Says whether anything changed; when it did, devices are told. */
export function indexGoals(world: World, notes: NotesPages): boolean {
  const { library } = notes.library(world);
  const folders = goalFolders(library);
  // A folder copied in the Finder carries the original's id. The folder the index already knows by that id keeps it;
  // with none known, the first does. The other gets an id of its own.
  const rows = world.db.prepare("SELECT id, folder, benches FROM goal_goals").all();
  const known = new Map(rows.map((row) => [row.id as string, row.folder as string]));
  const benches = new Map(rows.map((row) => [row.id as string, benchesIn(row)]));
  const owner = new Map<string, string>();
  for (const folder of folders) {
    const id = orElse(`goals: read the goal in ${folder}`, () => { const goal = findPage(library, folder, "goal"); return goal ? readGoal(goal.text).id : null; }, null);
    if (id && (!owner.has(id) || known.get(id) === folder)) owner.set(id, folder);
  }
  const found = new Map<string, Indexed>();
  for (const folder of folders) {
    const one = orElse<Indexed | null>(`goals: read the folder ${folder}`, () => readFolder(world, notes, library, folder, (id) => owner.get(id) === folder, (id) => benches.get(id) ?? []), null);
    if (one) found.set(one.id, one);
  }
  return world.tx((db) => {
    const before = new Map(db.prepare("SELECT * FROM goal_goals").all().map((row) => [row.id as string, JSON.stringify(COLUMNS.map((column) => row[column] ?? null))]));
    let changed = false;
    for (const one of found.values()) {
      if (before.get(one.id) === JSON.stringify(COLUMNS.map((column) => one[column] ?? null))) continue;
      db.prepare(`INSERT OR REPLACE INTO goal_goals (${COLUMNS.join(", ")}) VALUES (${COLUMNS.map(() => "?").join(", ")})`).run(...COLUMNS.map((column) => one[column] ?? null));
      changed = true;
    }
    for (const id of before.keys()) {
      if (found.has(id)) continue;
      db.prepare("DELETE FROM goal_goals WHERE id = ?").run(id);
      changed = true;
    }
    if (changed) recordDomainEvent(world, { kind: "goal.indexed", subject: "goal", payload: { goals: found.size } });
    return changed;
  });
}

function summary(row: Record<string, unknown>): GoalSummary {
  return {
    id: row.id as string, name: row.name as string, folder: row.folder as string, page: row.goal_page as string, sentence: row.sentence as string, deadline: row.deadline as string | null, pace: row.pace as number | null,
    state: stateOf(row.state as string | null), hue: isHue(row.hue) ? row.hue : hueOf(row.id as string), group: row.in_group as string | null,
    benches: benchesIn(row),
  };
}

/** Every goal, in the order the user put the folders in (shelf.ts `placeGoals`); the ones never placed after them, the oldest first. */
export function listGoals(world: World): GoalSummary[] {
  return world.db.prepare("SELECT g.* FROM goal_goals g LEFT JOIN goal_places p ON p.id = g.id ORDER BY p.place IS NULL, p.place, g.created IS NULL, g.created, lower(g.name)").all().map(summary);
}

/** One goal as the index has it. */
export const goalOf = (world: World, id: string): GoalSummary => summary(rowOf(world, id));

function rowOf(world: World, id: string): Record<string, unknown> {
  const row = world.db.prepare("SELECT * FROM goal_goals WHERE id = ?").get(id);
  if (!row) throw new Refused("missing", "No such goal");
  return row;
}

/** A goal's pages as the index has them. Its overview is not indexed: it is looked for when the goal is read. */
export type IndexedPages = Omit<GoalPages, "overview">;
const pagesOf = (row: Record<string, unknown>): IndexedPages => ({
  folder: row.folder as string, goal: row.goal_page as string, picture: row.picture_page as string | null, route: row.route_page as string | null,
});

/** Where a goal's folder and pages are, as the index last read them: none of its files is opened. */
export function goalPages(world: World, id: string): IndexedPages {
  return pagesOf(rowOf(world, id));
}

/** One goal as its files say it now (not as the index last read them): a page that was just edited shows at once. */
export function goalDetail(world: World, library: Library, id: string): GoalDetail {
  const row = rowOf(world, id);
  const pages: GoalPages = { ...pagesOf(row), overview: findPage(library, row.folder as string, "overview")?.id ?? null };
  const goal = library.read(pages.goal);
  if (!goal) throw new Refused("missing", "The goal's file is gone");
  const file = readGoal(goal.text);
  const thread = threadOf(world, library, id);
  return {
    id, name: row.name as string, folder: pages.folder, page: pages.goal, sentence: file.sentence, why: file.why, reads: file.reads, deadline: file.deadline, pace: file.pace,
    state: stateOf(file.state), hue: isHue(file.color) ? file.color : hueOf(id), group: file.group,
    benches: benchesIn(row),
    pages,
    thread,
    ...draftsIn(world, thread),
  };
}

/** A short name for the goal's folder from its sentence: its first clause, and of a long one the first words, never
 * cut inside a word. The user can change it. */
export function nameFrom(sentence: string, most = 28): string {
  const clause = /^(.{4,}?)[，。；,;！!]/u.exec(sentence.trim())?.[1] ?? sentence;
  const words = [...safeName(clause)];
  if (words.length <= most) return words.join("") || "Goal";
  const cut = words.slice(0, most).join("");
  // In a language written with spaces, back to the last whole word (unless the cut fell between two words anyway).
  const whole = /\s/.test(words[most]!) ? cut : /^(.{8,})\s\S*$/u.exec(cut)?.[1] ?? cut;
  return whole.trim() || "Goal";
}

/** The colour a new folder takes: the first of the seven no folder has yet; when all are taken, the one fewest have. */
function freeHue(world: World): GoalHue {
  const taken = listGoals(world).map((goal) => goal.hue);
  const count = (hue: GoalHue) => taken.filter((one) => one === hue).length;
  return [...GOAL_HUES].sort((a, b) => count(a) - count(b))[0];
}

/** A new goal: its folder, with the goal's own file and its overview, and nothing else in it (docs/design/desk.md v0.7 §3.3).
 * The folder needs a name or the goal's sentence: with a name alone, the sentence is the user's to write once they know
 * it. */
export function createGoal(world: World, notes: NotesPages, lang: Lang, input: { sentence?: string; name?: string; group?: string }): { id: string } {
  const { library } = notes.library(world);
  const sentence = (input.sentence ?? "").trim().replace(/\s*\n\s*/g, " ");
  const named = safeName(input.name?.trim() ?? "");
  if (!sentence && !named) throw new Refused("invalid", "A goal needs a name or its sentence");
  const names = NAMES[lang];
  const folder = library.freeName(names.root, named || nameFrom(sentence));
  const id = `g${newId().replace(/[^A-Za-z0-9]/g, "")}`;
  // No heading asking why: nothing is asked of a new goal (desk.md v0.7 §3.3, §10.1). It comes once the user writes why.
  const text = setProperty(`---\nzirma-goal: ${id}\ncreated: ${localDate()}\ncolor: ${freeHue(world)}\n---\n${sentence}\n`, "group", input.group?.trim() || null);
  notes.create(world, { parent: folder, title: names.goal, text });
  notes.create(world, { parent: folder, title: names.overview, text: emptyPage() });
  world.tx(() => recordDomainEvent(world, { kind: "goal.created", subject: `goal:${id}`, payload: { id } }));
  indexGoals(world, notes);
  return { id };
}

export interface GoalPatch { name?: string; sentence?: string; why?: string; deadline?: string | null; pace?: number | null; hue?: GoalHue; reads?: string[] }

/** A page of a goal's changed by `change`, over what it says now; tried again on what it says then when another app wrote
 * it in between. What is indexed of it is read again by the caller (`indexGoals`). */
export function rewrite(world: World, notes: NotesPages, page: string, change: (text: string) => string): void {
  const { library } = notes.library(world);
  for (let tries = 0; tries < 3; tries += 1) {
    const read = library.read(page);
    if (!read) throw new Refused("missing", `${page} is gone`);
    const text = change(read.text);
    if (text === read.text || notes.save(world, { id: page, base: read.fp, text }).ok) return;
  }
  throw new Refused("changed", `${page} changed elsewhere; try again`);
}
/** The same for a goal's own file, by its id. */
export const saveOwn = (world: World, notes: NotesPages, id: string, change: (text: string) => string): void => rewrite(world, notes, goalPages(world, id).goal, change);

/** The user changes their goal: its sentence, why they want it, its deadline, its pace, its folder's name, its colour, or
 * the sites Zirma may read for it. */
export function updateGoal(world: World, notes: NotesPages, lang: Lang, id: string, patch: GoalPatch): { ok: true } {
  const { library } = notes.library(world);
  const row = rowOf(world, id);
  let pages = pagesOf(row);
  if (patch.deadline != null && !isDate(patch.deadline)) throw new Refused("invalid", "A deadline is a date");
  const fields = Object.keys(patch).filter((field) => field !== "name" && patch[field as keyof GoalPatch] !== undefined);
  // Looked for before the folder is renamed: a no leaves nothing written (docs/design/refusals.md §3.4).
  if (fields.length && !library.read(pages.goal)) throw new Refused("missing", "The goal's file is gone");
  if (patch.name !== undefined && safeName(patch.name) !== row.name) {
    const title = safeName(patch.name);
    if (!title) throw new Refused("invalid", "A goal needs a name");
    const moved = notes.move(world, { id: pages.folder, title });
    const under = (page: string | null) => (page ? moved.id + page.slice(pages.folder.length) : null);
    pages = { folder: moved.id, goal: under(pages.goal)!, picture: under(pages.picture), route: under(pages.route) };
  }
  if (fields.length) rewrite(world, notes, pages.goal, (was) => {
    let text = was;
    if (patch.sentence !== undefined || patch.why !== undefined) text = writeGoal(text, { sentence: patch.sentence, why: patch.why }, NAMES[lang].why);
    if (patch.deadline !== undefined) text = setProperty(text, "deadline", patch.deadline);
    if (patch.pace !== undefined) text = setProperty(text, "pace", patch.pace === null ? null : String(patch.pace));
    if (patch.hue !== undefined) text = setProperty(text, "color", patch.hue);
    if (patch.reads !== undefined) { const sites = readsOf(patch.reads.join(",")); text = setProperty(text, "reads", sites.length ? sites.join(", ") : null); }
    return text;
  });
  world.tx(() => recordDomainEvent(world, { kind: "goal.updated", subject: `goal:${id}`, payload: { id, fields: Object.keys(patch) } }));
  indexGoals(world, notes);
  return { ok: true };
}

/** The big picture's, the route's or the overview's page, made if the folder does not have it yet (a folder made by
 * hand, or before goals had overviews). */
export function ensurePage(world: World, notes: NotesPages, lang: Lang, id: string, which: "picture" | "route" | "overview"): { page: string } {
  const { library } = notes.library(world);
  const row = rowOf(world, id);
  const folder = row.folder as string;
  const found = findPage(library, folder, which);
  if (found) return { page: found.id };
  // The page alone was deleted, and those under it are still there: the page of that folder, not a second of the name.
  const left = pageIds(folder, which).find((id) => existsSync(library.folder(id)));
  const text = emptyPage();
  if (left && !notes.save(world, { id: left, base: null, text }).ok) throw new Refused("changed", "The page changed elsewhere; try again");
  const page = left ?? notes.create(world, { parent: folder, title: NAMES[lang][which], text }).id;
  indexGoals(world, notes);
  return { page };
}

/** The goal's folder goes to the notes' trash. Returns the entry in the notes' history that puts it back. */
export function removeGoal(world: World, notes: NotesPages, id: string): { entry: string | null } {
  const folder = rowOf(world, id).folder as string;
  const { entry } = notes.trash(world, folder);
  world.tx(() => recordDomainEvent(world, { kind: "goal.removed", subject: `goal:${id}`, payload: { id } }));
  indexGoals(world, notes);
  return { entry };
}

/** Puts a removed goal's folder back. Refused when it can no longer be (`NotesPages.restore`). */
export function restoreGoal(world: World, notes: NotesPages, entry: string): { ok: true } {
  const answer = notes.restore(world, entry);
  indexGoals(world, notes);
  return answer;
}
