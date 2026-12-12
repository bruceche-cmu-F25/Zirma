/** The ways a long-term thing's folder can start (docs/design/workbench.md §7): a template is a starting folder, its
 * cover with the components laid out and a few pages, empty or nearly. A new folder is made from one; any bench can
 * be saved as one (its arrangement, not what is on it).
 *
 * They are the user's: the three here are a sample to start from, theirs to change, delete or add to, and to set
 * back (ARCHITECTURE §9.1). Nothing in the code depends on any of them: a folder made from one is its pages and
 * nothing more. Kept as one list, in the one row of `goal_templates`; null there means the sample, in the user's
 * language. A sample names only components this version draws (the first three, W1); it grows as they do. */
import { newId, recordDomainEvent, type Migration, type World } from "@zirma/module-kit";
import { BENCH_NAMES, benchShape, benchText, newWidget, parsePage, widgetOf } from "@zirma/module-notes/markdown";
import type { GoalTemplate, GoalTemplates } from "./types.ts";

export const TEMPLATES_MIGRATIONS: Migration[] = [{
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
}];

/** At most this many, each named in a few words: they are cards to pick from. */
export const TEMPLATES_MAX = 12;
export const TEMPLATE_NAME_CHARS = 40;
/** A template's pages: a few, each a name and at most a screen of words. */
const PAGES_MAX = 12, PAGE_CHARS = 4000, BENCH_CHARS = 8000;

type Lang = "zh" | "en";

const WORDS = {
  zh: {
    jots: "速记", picture: "世界观", plan: "计划",
    exam: { name: "刷题备考", table: "题目表", head: "做一道，记一行。\n\n| 题目 | 类型 | 状态 | 上次 |\n| --- | --- | --- | --- |\n" },
    jobs: { name: "求职", table: "投递表", head: "投一家，记一行。\n\n| 公司 | 职位 | 状态 | 日期 |\n| --- | --- | --- | --- |\n", resume: "简历" },
    blank: { name: "空白" },
  },
  en: {
    jots: "Quick notes", picture: "Big picture", plan: "Plan",
    exam: { name: "Exam prep", table: "Problems", head: "One row for each problem.\n\n| Problem | Kind | Status | Last |\n| --- | --- | --- | --- |\n" },
    jobs: { name: "Job search", table: "Applications", head: "One row for each application.\n\n| Company | Role | Status | Date |\n| --- | --- | --- | --- |\n", resume: "Résumé" },
    blank: { name: "Blank" },
  },
} as const;

/** The three to start from (§7), as far as this version draws them: the to-dos as the main component with doors and
 * a quick note beside them, and the pages each thing tends to need; and a blank one, a slip of paper alone. No door
 * leads anywhere and no page says anything but what its table is for: which site, which company is the user's to put.
 * (A table's page starts with that line of words, not with the table, so the page opens with the caret in words.) */
export function sampleTemplates(lang: Lang): GoalTemplate[] {
  const words = WORDS[lang];
  const working = benchText([newWidget("todos", { size: "main" }), newWidget("doors"), newWidget("note", { props: { page: words.jots } })]);
  const empty = (title: string) => ({ title, text: "" });
  return [
    { id: "exam", name: words.exam.name, bench: working, pages: [empty(words.picture), empty(words.plan), { title: words.exam.table, text: words.exam.head }] },
    { id: "jobs", name: words.jobs.name, bench: working, pages: [empty(words.picture), empty(words.plan), { title: words.jobs.table, text: words.jobs.head }, empty(words.jobs.resume)] },
    { id: "blank", name: words.blank.name, bench: benchText([newWidget("note", { size: "main", props: { page: words.jots } })]), pages: [] },
  ];
}

const oneLine = (text: string, most: number) => text.replace(/\s+/g, " ").trim().slice(0, most);

/** A template as it is kept: a name, a bench that has at least one component, pages with names of their own (none
 * named as the cover is). Null for one that is none. */
function clean(given: GoalTemplate): GoalTemplate | null {
  const name = oneLine(given.name, TEMPLATE_NAME_CHARS);
  const bench = given.bench.slice(0, BENCH_CHARS);
  if (!name || !parsePage(bench).blocks.some((source) => widgetOf(source.block))) return null;
  const seen = new Set<string>(Object.values(BENCH_NAMES).map((title) => title.toLowerCase()));
  const pages = given.pages.flatMap((page) => {
    const title = oneLine(page.title, 120);
    if (!title || seen.has(title.toLowerCase())) return [];
    seen.add(title.toLowerCase());
    return [{ title, text: page.text.slice(0, PAGE_CHARS) }];
  }).slice(0, PAGES_MAX);
  return { id: oneLine(given.id, 64) || freshId(), name, bench, pages };
}

const freshId = () => `t${newId().replace(/[^A-Za-z0-9]/g, "")}`;

/** The templates as the user has them, or the sample. */
export function templates(world: World, lang: Lang): GoalTemplates {
  const said = world.db.prepare("SELECT list FROM goal_templates WHERE one = 1").get()?.list as string | null | undefined;
  return said ? { list: JSON.parse(said) as GoalTemplate[], custom: true } : { list: sampleTemplates(lang), custom: false };
}

/** The user's templates, or null to go back to the sample. One that is none (no name, no component) is dropped, a
 * name is kept once (the later one stands); an empty list is kept as theirs: no templates at all. */
export function setTemplates(world: World, list: readonly GoalTemplate[] | null, lang: Lang): GoalTemplates {
  let kept: GoalTemplate[] | null = null;
  if (list !== null) {
    const byName = new Map<string, GoalTemplate>(), ids = new Set<string>();
    for (const given of list) {
      const one = clean(given);
      if (!one) continue;
      // An id is one template's: a second with it gets its own.
      if (ids.has(one.id) && byName.get(one.name.toLowerCase())?.id !== one.id) one.id = freshId();
      ids.add(one.id);
      byName.set(one.name.toLowerCase(), one);
    }
    kept = [...byName.values()].slice(0, TEMPLATES_MAX);
  }
  world.tx((db) => {
    db.prepare("INSERT OR REPLACE INTO goal_templates (one, list, at) VALUES (1, ?, ?)").run(kept === null ? null : JSON.stringify(kept), new Date().toISOString());
    recordDomainEvent(world, { kind: "goal.templates_set", subject: "goal", payload: { custom: kept !== null, templates: kept?.length ?? null } });
  });
  return templates(world, lang);
}

/** A bench as a template (§7 "存成模板"): how it is laid out, not what is on it. `pages` are the empty pages a folder
 * made from it starts with. Null when nothing is laid out on the bench. */
export function templateOfBench(name: string, cover: string, pages: readonly string[]): GoalTemplate | null {
  const bench = benchShape(parsePage(cover).blocks.map((source) => widgetOf(source.block)));
  return clean({ id: freshId(), name, bench, pages: pages.map((title) => ({ title, text: "" })) });
}

/** The templates with one more: it takes the place of the one of its name, else it is added at the end. */
export function withTemplate(list: readonly GoalTemplate[], made: GoalTemplate): GoalTemplate[] {
  const at = list.findIndex((one) => one.name.toLowerCase() === made.name.toLowerCase());
  return at === -1 ? [...list, made] : list.map((one, index) => (index === at ? { ...made, id: one.id } : one));
}
