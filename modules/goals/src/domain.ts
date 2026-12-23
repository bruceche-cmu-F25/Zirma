/** The goals module's rules (docs/design/goals.md 4.1): a goal is a folder in the notes; its files are the truth.
 * `goal_goals` is an index of them that can be dropped and built again; `goal_steps` is the record of which steps
 * the user said are done, and when (a fact, kept by the step's block id so renaming a step loses nothing). */
import { existsSync, readdirSync } from "node:fs";
import { conversationsAbout, localDate, newId, orElse, proposalsOf, recordDomainEvent, Refused, type Migration, type World } from "@zirma/module-kit";
import { type Library, type NotesPages, safeName } from "@zirma/module-notes";
import { BENCH_NAMES, benchText, newWidget, parsePage, setProperty } from "@zirma/module-notes/markdown";
import { BENCHES_MIGRATIONS, readBenches } from "./bench-page.ts";
import { freeStepId, isDate, readGoal, readOutline, withStepId, writeGoal, type Outline } from "./format.ts";
import { setTemplates, templateOfBench, templates, TEMPLATES_MIGRATIONS, withTemplate } from "./templates.ts";
import { GOAL_HUES, GOAL_STATES, readsOf, type GoalBench, type GoalDetail, type GoalSettled, type GoalHue, type GoalPages, type GoalRecent, type GoalShelfLine, type GoalStage, type GoalState, type GoalSummary, type GoalTemplates } from "./types.ts";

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
  // The books of tidying a goal's desk (tidy.ts, docs/design/one-place.md §4.1). `seq`: how far in the log the last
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
  // goal:3 (templates.ts): the user's templates; where each folder stands (worked on, put down, done) and in which
  // colour; and `goal_places`, the order the user has put the folders in. That order is theirs and in no file, so it
  // is kept apart from `goal_goals`, which is built again from the files.
}, ...TEMPLATES_MIGRATIONS, ...BENCHES_MIGRATIONS];

/** What a goal's folder and files are called when Zirma makes them, in the user's language. A folder made in the
 * other language (or by hand) is read the same. `bench` is the folder's cover, its workbench (workbench.md §4.1);
 * `jots` is the page its quick notes go to. The route's page is made as 计划, "the plan", the user's own word for it
 * (workbench.md §14, row 12). */
const NAMES = {
  zh: { root: "目标", goal: "目标", picture: "世界观", route: "计划", now: "近况", bench: BENCH_NAMES.zh, jots: "速记", why: "我为什么要它" },
  en: { root: "Goals", goal: "Goal", picture: "Big picture", route: "Plan", now: "Now", bench: BENCH_NAMES.en, jots: "Quick notes", why: "Why I want it" },
} as const;
export type Lang = keyof typeof NAMES;
const LANGS = Object.keys(NAMES) as Lang[];
/** `now` is the note Zirma keeps (tidy.ts). */
type Kind = "goal" | "picture" | "route" | "now" | "bench";
/** Other names a page of a kind is read by. A folder made before the plan was called that has `路线.md`: it and
 * `计划.md` are one kind of page (docs/design/workbench.md §14, row 12). */
const ALSO: Record<Lang, Partial<Record<Kind, readonly string[]>>> = {
  zh: { route: ["路线"] },
  en: { route: ["Route"] },
};

/** The cover a goal's folder starts with when no template is named (workbench.md §11, W1): its to-dos as the main
 * component, then its links and a quick note. A sample, not a rule: the page is the user's, to change or to empty. */
export function starterBench(lang: Lang): string {
  return benchText([newWidget("todos", { size: "main" }), newWidget("links"), newWidget("note", { props: { page: NAMES[lang].jots } })]);
}
/** A new page's file with words to start from: the day it was made, then the words. */
const dated = (words: string) => `---\ncreated: ${localDate()}\n---\n${words}`;
/** A new cover page's file: the day it was made, then the starting components. */
const benchPage = (lang: Lang) => dated(starterBench(lang));

const isState = (value: unknown): value is GoalState => (GOAL_STATES as readonly unknown[]).includes(value);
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

/** The two pages a thing's main thread may settle (docs/design/desk.md v0.7 §4.1), each only if the user wants it: the
 * big picture (what it is, why) and the method (how, in stages; the route's page). */
export const THREAD_PAGES = ["picture", "route"] as const;
export type ThreadPage = (typeof THREAD_PAGES)[number];
/** The step a draft of one of the two pages runs once the user agrees (thread.ts). */
export const WRITE_OP = "goal.write";

/** A page's own words: what is left without its properties and its title. Empty for a page as a new folder has it. */
export function pageWords(text: string): string {
  const page = parsePage(text);
  const body = page.front ? page.body.slice(page.front.end) : page.body;
  return body.replace(/^\s*#\s+[^\n]*\n/, "").trim();
}

/** The thing's main thread (docs/design/desk.md v0.7 §4, §10.1): the one conversation about the whole thing, begun on its
 * Home and come back to from there. A question on the Home is asked with the thing's cover open (its Home in the
 * files, core refs.ts), so this is the conversation asked there that was last going on; a new one begun there takes
 * its place. Null before the first question on the Home, or while the folder has no cover. No file of the user's and no
 * table records which one it is. */
export function threadOf(world: World, library: Library, goal: string): string | null {
  const cover = findPage(library, goalPages(world, goal).folder, "bench");
  return cover ? conversationsAbout(world, "note", cover.id, { hows: ["asked"], limit: 1 })[0]?.id ?? null : null;
}

/** What a main thread shows of its drafts besides the ones waiting: the ones the user agreed to, oldest first, and the
 * turns that asked for a change to one, with the user's words. */
function draftsIn(world: World, thread: string | null): Pick<GoalDetail, "settled" | "revised"> {
  const drafts = thread ? proposalsOf(world, thread).filter((proposal) => proposal.steps[0]?.op === WRITE_OP) : [];
  const settled = drafts.flatMap((proposal): GoalSettled[] => {
    const page = (proposal.steps[0]?.input as { page?: unknown } | undefined)?.page;
    if (proposal.state !== "executed" || (page !== "picture" && page !== "route")) return [];
    return [{ id: proposal.id, page, runId: proposal.runId, at: proposal.decidedAt ?? proposal.updatedAt }];
  });
  return { settled, revised: drafts.flatMap((proposal) => (proposal.revisedBy ? [proposal.revisedBy] : [])) };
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

/** A route's stages as devices list them: every step with the key an operation names it by. */
function stagesOf(route: Outline | null): Array<{ title: string; steps: Array<{ key: string; title: string }> }> {
  let n = 0;
  return (route?.parts ?? []).map((part) => ({
    title: part.title,
    // Counted over every step, with or without an id: `#3` is the third step of the route.
    steps: part.items.map((item) => { n += 1; return { key: item.id ?? `#${n}`, title: item.title }; }),
  }));
}

interface Indexed {
  id: string; folder: string; name: string; sentence: string; deadline: string | null; pace: number | null;
  goal_page: string; picture_page: string | null; route_page: string | null; parts: number; topics: number; stages: string; created: string | null;
  /** As the goal's file says them; null for a file that says nothing, or something the shelf does not know. */
  state: GoalState | null; hue: GoalHue | null;
  benches: string;
}

/** `known`: the goal's benches as the index has them, told by its id. */
function readFolder(world: World, notes: NotesPages, library: Library, folder: string, keeps: (id: string) => boolean, known: (id: string) => readonly GoalBench[]): Indexed | null {
  const goal = findPage(library, folder, "goal");
  if (!goal) return null;
  const file = readGoal(goal.text);
  let id = file.id;
  // A folder made by hand, or a copy of another goal's folder: it gets an id of its own, written in its file.
  if (!id || !keeps(id)) {
    id = `g${newId().replace(/[^A-Za-z0-9]/g, "")}`;
    if (!notes.save(world, { id: goal.id, base: goal.fp, text: setProperty(goal.text, "zirma-goal", id) }).ok) return null;
  }
  const picture = findPage(library, folder, "picture"), route = findPage(library, folder, "route");
  const parts = picture ? readOutline(picture.text).parts.filter((part) => part.items.length) : [];
  const created = /^created:\s*"?(\d{4}-\d{2}-\d{2})/m.exec(goal.text)?.[1] ?? null;
  return {
    id, folder, name: folder.slice(folder.indexOf("/") + 1), sentence: file.sentence, deadline: file.deadline, pace: file.pace,
    goal_page: goal.id, picture_page: picture?.id ?? null, route_page: route?.id ?? null,
    parts: parts.length, topics: parts.reduce((sum, part) => sum + part.items.length, 0),
    stages: JSON.stringify(stagesOf(route ? readOutline(route.text) : null)), created,
    state: isState(file.state) ? file.state : null, hue: isHue(file.color) ? file.color : null,
    benches: JSON.stringify(readBenches(world, notes, {
      covers: pageIds(folder, "bench"), cover: findPage(library, folder, "bench")?.text ?? null,
      known: new Map(known(id).map((bench) => [bench.id, bench.page])),
    })),
  };
}

const benchesIn = (row: Record<string, unknown>) => JSON.parse(row.benches as string) as GoalBench[];

const COLUMNS = ["id", "folder", "name", "sentence", "deadline", "pace", "goal_page", "picture_page", "route_page", "parts", "topics", "stages", "created", "state", "hue", "benches"] as const;

/** Reads the goals' folders into the index. Says whether anything changed; when it did, devices are told. */
export function indexGoals(world: World, notes: NotesPages): boolean {
  const { library } = notes.library(world);
  const folders = goalFolders(library);
  // A folder copied in the Finder carries the original's id. The folder the index already knows by that id keeps it
  // (and so its record of steps); with none known, the first does. The other gets an id of its own.
  const rows = world.db.prepare("SELECT id, folder, benches FROM goal_goals").all();
  const known = new Map(rows.map((row) => [row.id as string, row.folder as string]));
  const benches = new Map(rows.map((row) => [row.id as string, benchesIn(row)]));
  const keeper = new Map<string, string>();
  for (const folder of folders) {
    const id = orElse(`goals: read the goal in ${folder}`, () => { const goal = findPage(library, folder, "goal"); return goal ? readGoal(goal.text).id : null; }, null);
    if (id && (!keeper.has(id) || known.get(id) === folder)) keeper.set(id, folder);
  }
  const found = new Map<string, Indexed>();
  for (const folder of folders) {
    const one = orElse<Indexed | null>(`goals: read the folder ${folder}`, () => readFolder(world, notes, library, folder, (id) => keeper.get(id) === folder, (id) => benches.get(id) ?? []), null);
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
      // The record of its steps stays: the folder may come back from the trash.
      db.prepare("DELETE FROM goal_goals WHERE id = ?").run(id);
      changed = true;
    }
    if (changed) recordDomainEvent(world, { kind: "goal.indexed", subject: "goal", payload: { goals: found.size } });
    return changed;
  });
}

function doneOf(world: World, goal: string): Map<string, string> {
  return new Map(world.db.prepare("SELECT step, done_at FROM goal_steps WHERE goal = ?").all(goal).map((row) => [row.step as string, row.done_at as string]));
}

function summary(world: World, row: Record<string, unknown>): GoalSummary {
  const done = doneOf(world, row.id as string);
  const stages = (JSON.parse(row.stages as string) as Array<{ title: string; steps: Array<{ key: string; title: string }> }>)
    .map((stage): GoalStage => ({ title: stage.title, steps: stage.steps.map((step) => ({ ...step, done: done.has(step.key) })) }));
  return {
    id: row.id as string, name: row.name as string, folder: row.folder as string, page: row.goal_page as string, sentence: row.sentence as string, deadline: row.deadline as string | null, pace: row.pace as number | null,
    parts: row.parts as number, topics: row.topics as number, stages,
    state: isState(row.state) ? row.state : "active", hue: isHue(row.hue) ? row.hue : hueOf(row.id as string),
    benches: benchesIn(row),
  };
}

/** The goals by the day they were made, oldest first; those of one day by name. */
/** Every goal, in the order the user put the folders in (`placeGoals`); the ones never placed after them, the oldest first. */
export function listGoals(world: World): GoalSummary[] {
  return world.db.prepare("SELECT g.* FROM goal_goals g LEFT JOIN goal_places p ON p.id = g.id ORDER BY p.place IS NULL, p.place, g.created IS NULL, g.created, lower(g.name)").all().map((row) => summary(world, row));
}

/** The folders put in this order by the user, who dragged one among the others. Goals the list leaves out keep their
 * turn after it; names it has that are no goal are passed over. */
export function placeGoals(world: World, ids: readonly string[]): { ok: true } {
  world.tx((db) => {
    const known = new Set(db.prepare("SELECT id FROM goal_goals").all().map((row) => row.id as string));
    const wanted = [...new Set(ids)].filter((id) => known.has(id));
    const rest = listGoals(world).map((goal) => goal.id).filter((id) => !wanted.includes(id));
    db.prepare("DELETE FROM goal_places").run();
    [...wanted, ...rest].forEach((id, place) => db.prepare("INSERT INTO goal_places (id, place) VALUES (?, ?)").run(id, place));
    recordDomainEvent(world, { kind: "goal.placed", subject: "goal", payload: { goals: wanted.length } });
  });
  return { ok: true };
}

/** One goal as the index has it. */
export const goalOf = (world: World, id: string): GoalSummary => summary(world, rowOf(world, id));

function rowOf(world: World, id: string): Record<string, unknown> {
  const row = world.db.prepare("SELECT * FROM goal_goals WHERE id = ?").get(id);
  if (!row) throw new Refused("missing", "No such goal");
  return row;
}

/** A goal's pages as the index has them. Its cover is not indexed: it is looked for when the goal is read. */
export type IndexedPages = Omit<GoalPages, "bench">;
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
  const pages: GoalPages = { ...pagesOf(row), bench: findPage(library, row.folder as string, "bench")?.id ?? null };
  const goal = library.read(pages.goal);
  if (!goal) throw new Refused("missing", "The goal's file is gone");
  const file = readGoal(goal.text);
  const picture = pages.picture ? library.read(pages.picture) : null, route = pages.route ? library.read(pages.route) : null;
  const thread = threadOf(world, library, id);
  const pictureOutline = readOutline(picture?.text ?? ""), routeOutline = readOutline(route?.text ?? "");
  const done = doneOf(world, id);
  const keys = stagesOf(routeOutline);
  const stages = routeOutline.parts.map((part, at) => ({
    title: part.title, note: part.text,
    steps: part.items.map((item, index) => ({ key: keys[at].steps[index].key, title: item.title, body: item.body, done: done.has(keys[at].steps[index].key) })),
  }));
  const board = pictureOutline.parts.filter((part) => part.items.length);
  return {
    id, name: row.name as string, folder: pages.folder, page: pages.goal, sentence: file.sentence, why: file.why, reads: file.reads, deadline: file.deadline, pace: file.pace,
    state: isState(file.state) ? file.state : "active", hue: isHue(file.color) ? file.color : hueOf(id),
    benches: benchesIn(row),
    parts: board.length, topics: board.reduce((sum, part) => sum + part.items.length, 0),
    stages: stages.map((stage) => ({ title: stage.title, steps: stage.steps.map(({ key, title, done: isDone }) => ({ key, title, done: isDone })) })),
    pages,
    picture: {
      whole: pictureOutline.intro,
      parts: board.map((part) => ({ title: part.title, line: part.text, topics: part.items.map((item) => ({ title: item.title, body: item.body })) })),
      more: pictureOutline.parts.filter((part) => !part.items.length && (part.title || part.text)).map((part) => ({ title: part.title, text: part.text })),
    },
    route: { intro: routeOutline.intro, stages },
    thread,
    ...draftsIn(world, thread),
    written: { picture: !!pageWords(picture?.text ?? ""), route: !!pageWords(route?.text ?? "") },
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

/** A new goal: its folder, with the goal's own file, its cover, and the pages it starts with. From a template
 * (docs/design/workbench.md §7), the cover is laid out as the template has it and the pages are the template's; with
 * none named, an empty big picture, an empty plan and the starting cover. The folder needs a name or the goal's
 * sentence: with a name alone, the sentence is the user's to write once they know it. */
export function createGoal(world: World, notes: NotesPages, lang: Lang, input: { sentence?: string; name?: string; template?: string }): { id: string } {
  const { library } = notes.library(world);
  const sentence = (input.sentence ?? "").trim().replace(/\s*\n\s*/g, " ");
  const named = safeName(input.name?.trim() ?? "");
  if (!sentence && !named) throw new Refused("invalid", "A goal needs a name or its sentence");
  const template = input.template === undefined ? null : templates(world, lang).list.find((one) => one.id === input.template);
  if (template === undefined) throw new Refused("missing", "No such template");
  const names = NAMES[lang];
  const folder = library.freeName(names.root, named || nameFrom(sentence));
  const id = `g${newId().replace(/[^A-Za-z0-9]/g, "")}`;
  // No heading asking why: nothing is asked of a new thing (desk.md v0.7 §3.3, §10.1). It comes once the user writes why.
  const text = `---\nzirma-goal: ${id}\ncreated: ${localDate()}\ncolor: ${freeHue(world)}\n---\n${sentence}\n`;
  notes.create(world, { parent: folder, title: names.goal, text });
  if (template) {
    // The goal's own file and the cover are made here: a template's page of either name is not a second one.
    const own = new Set([names.goal, names.bench].map((title) => title.toLowerCase()));
    for (const page of template.pages) {
      if (own.has(page.title.toLowerCase())) continue;
      notes.create(world, { parent: folder, title: page.title, ...(page.text.trim() ? { text: dated(page.text) } : {}) });
    }
    notes.create(world, { parent: folder, title: names.bench, text: dated(template.bench) });
  } else {
    notes.create(world, { parent: folder, title: names.picture });
    notes.create(world, { parent: folder, title: names.route });
    notes.create(world, { parent: folder, title: names.bench, text: benchPage(lang) });
  }
  world.tx(() => recordDomainEvent(world, { kind: "goal.created", subject: `goal:${id}`, payload: { id, ...(template ? { template: template.id } : {}) } }));
  indexGoals(world, notes);
  return { id };
}

export interface GoalPatch { name?: string; sentence?: string; why?: string; deadline?: string | null; pace?: number | null; state?: GoalState; hue?: GoalHue; reads?: string[] }

/** The user changes their goal: its sentence, why they want it, its deadline, its pace, its folder's name, where the
 * folder stands on the shelf, its colour, or the sites Zirma may read on its desk. */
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
  if (fields.length) {
    const read = library.read(pages.goal);
    if (!read) throw new Refused("missing", "The goal's file is gone");
    let text = read.text;
    if (patch.sentence !== undefined || patch.why !== undefined) text = writeGoal(text, { sentence: patch.sentence, why: patch.why }, NAMES[lang].why);
    if (patch.deadline !== undefined) text = setProperty(text, "deadline", patch.deadline);
    if (patch.pace !== undefined) text = setProperty(text, "pace", patch.pace === null ? null : String(patch.pace));
    // Being worked on is what a file that says nothing means.
    if (patch.state !== undefined) text = setProperty(text, "state", patch.state === "active" ? null : patch.state);
    if (patch.hue !== undefined) text = setProperty(text, "color", patch.hue);
    if (patch.reads !== undefined) { const sites = readsOf(patch.reads.join(",")); text = setProperty(text, "reads", sites.length ? sites.join(", ") : null); }
    if (text !== read.text) {
      const saved = notes.save(world, { id: pages.goal, base: read.fp, text });
      if (!saved.ok) throw new Refused("changed", "The goal's file changed elsewhere; try again");
    }
  }
  world.tx(() => recordDomainEvent(world, { kind: "goal.updated", subject: `goal:${id}`, payload: { id, fields: Object.keys(patch) } }));
  indexGoals(world, notes);
  return { ok: true };
}

/** The big picture's, the route's or the cover's page, made if the folder does not have it yet (a folder made by
 * hand, or before goals had covers). */
export function ensurePage(world: World, notes: NotesPages, lang: Lang, id: string, which: "picture" | "route" | "bench"): { page: string } {
  const { library } = notes.library(world);
  const row = rowOf(world, id);
  const folder = row.folder as string;
  const found = findPage(library, folder, which);
  if (found) return { page: found.id };
  // The page alone was deleted, and those under it are still there: the page of that folder, not a second of the name.
  const left = pageIds(folder, which).find((id) => existsSync(library.folder(id)));
  const text = which === "bench" ? benchPage(lang) : dated("");
  if (left && !notes.save(world, { id: left, base: null, text }).ok) throw new Refused("changed", "The page changed elsewhere; try again");
  const page = left ?? notes.create(world, { parent: folder, title: NAMES[lang][which], text }).id;
  indexGoals(world, notes);
  return { page };
}

/** The user says a step is done, or takes that back. A step with no block id yet gets one in the route's file, so
 * what is recorded stays with the step when it is renamed or moved. */
export function setStep(world: World, notes: NotesPages, id: string, key: string, done: boolean): { key: string; done: boolean } {
  const { library } = notes.library(world);
  const row = rowOf(world, id);
  const routePage = row.route_page as string | null;
  const read = routePage ? library.read(routePage) : null;
  if (!routePage || !read) throw new Refused("missing", "The goal has no route yet");
  let step = key;
  if (key.startsWith("#")) {
    const made = freeStepId(read.text);
    const text = withStepId(read.text, Number(key.slice(1)), made);
    if (text === null) throw new Refused("missing", "No such step");
    const saved = notes.save(world, { id: routePage, base: read.fp, text });
    if (!saved.ok) throw new Refused("changed", "The route changed elsewhere; try again");
    step = made;
  } else if (!readOutline(read.text).parts.some((part) => part.items.some((item) => item.id === key))) {
    throw new Refused("missing", "No such step");
  }
  world.tx((db) => {
    if (done) db.prepare("INSERT OR IGNORE INTO goal_steps (goal, step, done_at) VALUES (?, ?, ?)").run(id, step, new Date().toISOString());
    else db.prepare("DELETE FROM goal_steps WHERE goal = ? AND step = ?").run(id, step);
    recordDomainEvent(world, { kind: done ? "goal.step_done" : "goal.step_reopened", subject: `goal:${id}`, payload: { id, step } });
  });
  indexGoals(world, notes);
  return { key: step, done };
}

/** What each closed folder shows of what is in it (docs/design/workbench.md §3). When it was last worked in is read
 * from the note Zirma keeps in it (tidy.ts) and from nothing else: a folder with no note, or whose note names no
 * page the user stopped in, says nothing. No model is asked and nothing is written. */
export function shelfLines(world: World, notes: NotesPages): Record<string, GoalShelfLine> {
  const { library } = notes.library(world);
  const changed = new Map(notes.pages(world).map((page) => [page.id, page.mtime]));
  const lines: Record<string, GoalShelfLine> = {};
  for (const goal of listGoals(world)) {
    const note = orElse(`goals: read the note of ${goal.folder}`, () => findPage(library, goal.folder, "now"), null);
    const stopped = note ? parsePage(note.text).front?.props.stopped : undefined;
    lines[goal.id] = { last: (stopped && changed.get(stopped)) || null };
  }
  return lines;
}

/** How many pages 「最近」 lists. */
export const RECENT_MAX = 6;

/** The pages most lately changed in the things' folders (docs/design/workbench.md §16.14 「最近」), newest first, each
 * with the thing it is in: the way back to what the user was writing in, whichever thing it was. A thing's own file,
 * its cover, its workbenches and the note Zirma keeps in it are left out: they are about the work, not the work. */
export function recentPages(world: World, notes: NotesPages, most = RECENT_MAX): GoalRecent[] {
  const goals = listGoals(world);
  const own = new Set(goals.flatMap((goal) => [...(["goal", "bench", "now"] as const).flatMap((kind) => pageIds(goal.folder, kind)), ...goal.benches.map((bench) => bench.page)]));
  return notes.pages(world).flatMap((page) => {
    if (!page.file || own.has(page.id)) return [];
    const goal = goals.find((one) => page.id.startsWith(`${one.folder}/`));
    return goal ? [{ goal: goal.id, page: page.id, mtime: page.mtime }] : [];
  }).sort((a, b) => b.mtime - a.mtime).slice(0, most);
}

/** A goal's bench kept as a template (docs/design/workbench.md §7): how it is laid out, with an empty big picture
 * and an empty plan when the folder has them. One of that name already is replaced. */
export function saveTemplate(world: World, notes: NotesPages, lang: Lang, id: string, name: string): GoalTemplates {
  const { library } = notes.library(world);
  const row = rowOf(world, id);
  const cover = findPage(library, row.folder as string, "bench");
  if (!cover) throw new Refused("missing", "The goal has no workbench yet");
  const pages = [row.picture_page, row.route_page].flatMap((page) => (typeof page === "string" ? [page.slice(page.lastIndexOf("/") + 1)] : []));
  const made = templateOfBench(name, cover.text, pages);
  if (!made) throw new Refused("invalid", "A template needs a name and a bench with something on it");
  return setTemplates(world, withTemplate(templates(world, lang).list, made), lang);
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
