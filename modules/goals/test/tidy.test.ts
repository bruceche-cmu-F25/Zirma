/** Tidying a goal's desk (docs/design/one-place.md §4.1): the rules that are code, not words to a model. When a tidy
 * is due and when no model is called at all; what the request carries; which piece is next; that the note is the
 * only page written, in its fixed shape, and that a line with a source it was not given writes nothing; that a look
 * with nothing recorded opens no file, and that a fault is thrown to the home node and not kept quiet. The note's
 * words are the model's: here a stand-in hands them in. Every library is a temporary folder of made-up goals. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, finishRun, latestTicket, listEvents, localDate, openTicket, openWorld, submitRun, withCoreContext, type World } from "@zirma/core";
import { invokeOp, jobProfiles, recordDomainEvent, runQuery, type JobRun } from "@zirma/module-kit";
import { createNotesModule, createPage, listHistory, savePage } from "@zirma/module-notes";
import { addTodo, completeTodo, listTodos, todoModule, updateTodo } from "@zirma/module-todo";
import { createGoalsModule, indexGoals, tidyBooks, type GoalDetail } from "../src/index.ts";

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** Whole days a todo has waited on someone by the clock at `at`, as hands.ts counts them: from the day it began
 * waiting (the real day it was made here) to `at`'s local day. A test near midnight sees one more. */
const daysWaiting = (world: World, title: string, at: number) => {
  const since = listTodos(world, { includeDone: true }).find((todo) => todo.title === title)!.waitingSince!;
  return Math.round((Date.parse(`${localDate(new Date(at))}T00:00:00Z`) - Date.parse(`${since}T00:00:00Z`)) / DAY);
};

function setup(locale: "zh" | "en" = "en") {
  const root = mkdtempSync(join(tmpdir(), "zirma-goal-tidy-test-"));
  const notes = createNotesModule({ defaultRoot: root });
  /** How many times the goals module has opened a file of the notes. */
  let reads = 0;
  const counted = {
    ...notes,
    library(world: World) {
      const found = notes.library(world), read = found.library.read.bind(found.library);
      found.library.read = (id) => { reads += 1; return read(id); };
      return found;
    },
  };
  const module = createGoalsModule({ notes: counted, todos: (world) => listTodos(world, { includeDone: true }) });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...notes.migrations, ...todoModule.migrations, ...module.migrations]);
  world.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('locale', ?, '2026-01-01T00:00:00Z')").run(JSON.stringify(locale));
  const { library, id: libraryId } = notes.library(world);
  let n = 0;
  const op = (name: string, input: unknown) => invokeOp(world, [notes, todoModule, module], { op: name, requestId: `r${++n}`, input }).result as Record<string, unknown>;
  const goal = (sentence: string) => (op("goal.create", { sentence }) as { id: string }).id;
  const detail = (id: string) => runQuery([module], world, "goal.detail", { id }) as GoalDetail;
  const file = (page: string) => readFileSync(join(root, `${page}.md`), "utf8");
  /** The user writes a page of theirs: made if it is not there, saved over what it says if it is. */
  const write = (page: string, text: string) => {
    const read = library.read(page);
    if (!read) createPage(world, library, { parent: page.slice(0, page.lastIndexOf("/")), title: page.slice(page.lastIndexOf("/") + 1), text });
    else assert.ok(savePage(world, library, libraryId, { library: libraryId, id: page, base: read.fp, text }).ok);
  };
  const due = (now: number): JobRun | null => module.jobs!.tidy.due!(world, { now });
  /** A run as the home node starts one for a due job, taken up by the executor (it holds the run's lease). */
  const start = (job: JobRun): string => {
    const id = submitRun(world, { requestId: job.requestId, goal: job.goal, profile: "goal-tidy" }).run.id;
    world.db.prepare("UPDATE core_runs SET state = 'running', lease_owner = 'test', lease_until = ? WHERE id = ?").run(new Date(Date.now() + HOUR).toISOString(), id);
    world.tx(() => job.started(id, openTicket(world, { module: "goal", job: "tidy", subject: job.subject ?? null, run: id, completes: module.jobs!.tidy.doneWhenCompleted }).id));
    return id;
  };
  /** The run stops, and its ticket is settled with it. */
  const stop = (run: string, status: "completed" | "failed") => finishRun(world, run, "test", { status });
  const tools = jobProfiles(world, [module])["goal-tidy"].tools;
  const call = (run: string, name: string, params: Record<string, unknown>) =>
    withCoreContext({ actor: "alfred", run: { id: run, owner: "test" } }, () => tools.find((one) => one.name === name)!.execute(params, new AbortController().signal)) as string;
  const todo = (title: string, on: string, patch: Omit<Parameters<typeof addTodo>[1], "title"> = {}) => {
    const id = addTodo(world, { title, ...patch }).todo.id;
    op("goal.attach", { id: on, part: `todo:${id}` });
    return id;
  };
  return { root, world, module, notes, library, op, goal, detail, file, write, due, start, stop, call, todo, tools, reads: () => reads };
}

test("with nothing recorded since the last tidy, no run is started", () => {
  const { goal, due, start, stop } = setup();
  goal("Train a small model on my own");
  const now = Date.now();
  assert.equal(due(now), null, "the goal was only just made: it is left alone first");
  const first = due(now + 6 * MINUTE);
  assert.ok(first, "the first time, once it has been left alone");
  assert.match(first.goal, /Why now: this is the first time for this goal\./);
  assert.match(first.title, /^Tidying: /);

  const run = start(first);
  assert.equal(due(now + 7 * MINUTE), null, "one tidy of a goal at a time");
  stop(run, "completed");
  assert.equal(due(now + 8 * MINUTE), null, "it read everything; nothing has been recorded since");
  assert.equal(due(now + 3 * HOUR), null);
});

test("the request says what the user did, tagged, and names the next piece by rule", () => {
  const { world, goal, detail, write, due, start, stop, todo } = setup();
  const ml = goal("Train a small model on my own");
  const folder = detail(ml).pages.folder;
  const base = Date.now();
  const first = start(due(base + 6 * MINUTE)!);
  stop(first, "completed");

  const done = todo("Finish chapter 2", ml);
  const exercises = todo("Chapter 3 exercises", ml);
  const video = todo("Rewatch lecture 2", ml, { due: "2026-12-20" });
  todo("Hear back about the study group", ml, { waitingOn: "Sam" });
  completeTodo(world, { id: done });
  write(`${folder}/Chapter 3`, "---\ncreated: 2026-12-01\n---\nForward pass: done.\n");
  write(`${folder}/Chapter 3`, "---\ncreated: 2026-12-01\n---\nForward pass: done.\nBackprop: the chain rule still does not click.\n");

  assert.equal(due(Date.now()), null, "the user may still be at it");
  const at = Date.now() + 6 * MINUTE;
  const job = due(at);
  assert.ok(job);
  const said = job.goal;
  assert.match(said, /Why now: things were recorded, and the user has left the goal alone for a while\./);
  assert.match(said, /\[n\d+\] .* the user finished the todo “Finish chapter 2” \[todo:/);
  assert.match(said, /\[n\d+\] .* the user wrote in the page “Chapter 3”(?: \d+ times)? \[page:.*\/Chapter 3\]/);
  assert.match(said, /<their_words>\nBackprop: the chain rule still does not click\.\n<\/their_words>/, "the words they last wrote, as material");
  assert.match(said, /In the user's hands \(2\):\n- \[todo:\S+\] Rewatch lecture 2 \(due 2026-12-20\)\n- \[todo:\S+\] Chapter 3 exercises/);
  // 0 days, or 1 when the pass's clock has gone past midnight since the todo began waiting.
  const waited = daysWaiting(world, "Hear back about the study group", at);
  assert.match(said, new RegExp(`In someone else's hands \\(1\\):\\n- \\[todo:\\S+\\] Hear back about the study group \\(waiting on Sam, ${waited} day\\(s\\) now\\)`));
  assert.match(said, new RegExp(`The piece to pick up next, by the rule .*: \\[todo:${video}\\] “Rewatch lecture 2”\\.`), "the first in their hands");

  // What is in progress comes before what merely has a day.
  updateTodo(world, { id: exercises }, { status: "doing" });
  assert.match(due(Date.now() + 6 * MINUTE)!.goal, new RegExp(`\\[todo:${exercises}\\] “Chapter 3 exercises”\\.`));
});

test("the note is written in its shape, as Zirma's, and is not news to the next look", () => {
  const { world, goal, detail, write, due, start, stop, call, todo, file } = setup();
  const ml = goal("Train a small model on my own");
  const folder = detail(ml).pages.folder;
  const exercises = todo("Chapter 3 exercises", ml);
  write(`${folder}/Chapter 3`, "---\ncreated: 2026-12-01\n---\nBackprop: the chain rule still does not click.\n");
  const run = start(due(Date.now() + 6 * MINUTE)!);

  const answer = call(run, "goal_note", {
    last: { text: "You stopped in Chapter 3, at backprop: the chain rule had not clicked yet.", sources: [`page:${folder}/Chapter 3`] },
    next: { text: "Read the chain-rule part again, then do the chapter's exercises.", sources: [] },
  });
  assert.equal(answer, `Written: ${folder}/Now.`);
  const note = file(`${folder}/Now`);
  assert.match(note, /^---\nzirma-tidied: .+\nnext: "?todo:[^"\n]+"?\nstopped: .*Chapter 3"?\n---\n/);
  assert.match(note, /\nLast time: You stopped in Chapter 3, at backprop: the chain rule had not clicked yet\. \(\[\[Chapter 3\]\]\)\n/);
  assert.match(note, /\nNext: Read the chain-rule part again, then do the chapter's exercises\. \(the todo “Chapter 3 exercises”\)\n$/, "the piece named by rule is its source");
  assert.equal(listHistory(world, `${folder}/Now`)[0].actor, "alfred");
  assert.equal(tidyBooks(world, ml).noted?.next, `todo:${exercises}`);
  assert.ok(listEvents(world, { subject: `goal:${ml}` }).events.some((event) => event.kind === "goal.tidied"));

  stop(run, "completed");
  assert.equal(due(Date.now() + 20 * MINUTE), null, "its own note does not call for another tidy");
});

test("a line with a source it was not given, or that is not one short sentence, writes nothing", () => {
  const { goal, detail, due, start, call, todo, library } = setup();
  const ml = goal("Train a small model on my own");
  const folder = detail(ml).pages.folder;
  todo("Chapter 3 exercises", ml);
  const run = start(due(Date.now() + 6 * MINUTE)!);

  const made = call(run, "goal_note", { last: { text: "You finished chapter 3.", sources: ["page:Somewhere/Else"] }, next: { text: "Do the exercises.", sources: [] } });
  assert.match(made, /^Not written:\n- last: "page:Somewhere\/Else" is not among the tags you were given/);
  assert.match(call(run, "goal_note", { last: { text: "You finished chapter 3.", sources: [] }, next: { text: "Do the exercises.", sources: [] } }), /last: it names no source/);
  assert.match(call(run, "goal_note", { next: { text: "x".repeat(260), sources: [] } }), /next: too long/);
  assert.match(call(run, "goal_note", { last: { text: "The goal is theirs.", sources: ["goal"] } }), /next: say what picking up \[todo:/);
  assert.equal(library.read(`${folder}/Now`), null, "nothing was written");
});

test("with nothing in the user's hands the note may only ask", () => {
  const { goal, detail, due, start, call, write, file } = setup();
  const ml = goal("Train a small model on my own");
  const folder = detail(ml).pages.folder;
  write(`${folder}/Plan`, "## Basics\n### Chapter 1\n### Chapter 2\n");
  const job = due(Date.now() + 6 * MINUTE)!;
  assert.match(job.goal, /Nothing is in the user's hands\. In `next`, ask whether to start on what comes next in their plan\. Do not decide for them\./);
  assert.match(job.goal, /Their plan \[page:.*\/Plan\], as its page says it[^\n]*:\n<plan>\n## Basics\n### Chapter 1\n### Chapter 2\n<\/plan>/);
  const run = start(job);
  assert.match(call(run, "goal_note", { next: { text: "Start with chapter 1.", sources: [] } }), /may only ask them/);
  assert.match(call(run, "goal_note", { next: { text: "The route begins with chapter 1: start there?", sources: [`page:${folder}/Plan`] } }), /^Written: /);
  assert.match(file(`${folder}/Now`), /\nNext: The route begins with chapter 1: start there\? \(\[\[Plan\]\]\)\n$/);
});

test("the user's own change to the note is what the next tidy starts from", () => {
  const { goal, detail, due, start, stop, call, todo, write, file } = setup();
  const ml = goal("Train a small model on my own");
  const folder = detail(ml).pages.folder;
  todo("Chapter 3 exercises", ml);
  const run = start(due(Date.now() + 6 * MINUTE)!);
  call(run, "goal_note", { next: { text: "Do the chapter's exercises.", sources: [] } });
  stop(run, "completed");

  write(`${folder}/Now`, file(`${folder}/Now`).replace("Do the chapter's exercises.", "Only exercises 3.4.1 and 3.4.2 tonight."));
  assert.equal(due(Date.now() + 20 * MINUTE), null, "their change of the note alone is not news about the goal");
  todo("Rewatch lecture 2", ml);
  const again = due(Date.now() + 6 * MINUTE)!;
  assert.match(again.goal, /Your last note \[note\], written .*; the user has changed it since: start from their version:\n<note>\n[\s\S]*Only exercises 3\.4\.1 and 3\.4\.2 tonight\./);
});

test("asked for, a tidy is due at once; after one failed, the next waits", () => {
  const { op, goal, due, start, stop } = setup();
  const ml = goal("Train a small model on my own");
  const base = Date.now();
  const first = start(due(base + 6 * MINUTE)!);
  stop(first, "completed");
  assert.equal(due(base + 7 * MINUTE), null);

  assert.deepEqual(op("goal.tidy", { id: ml }), { goal: ml });
  const asked = due(base + 8 * MINUTE);
  assert.ok(asked);
  assert.match(asked.goal, /Why now: the user asked for it\./);
  const run = start(asked);
  stop(run, "failed");
  assert.equal(due(base + 9 * MINUTE), null, "asked once: it is not asked again by itself");

  op("goal.update", { id: ml, sentence: "Train a small model on my own, by June" });
  assert.equal(due(Date.now() + 10 * MINUTE), null, "something was recorded, but the last tidy failed a moment ago");
  assert.ok(due(Date.now() + 2 * HOUR), "after a while it is tried again");
  assert.throws(() => op("goal.tidy", { id: "nope" }), { name: "Refused", code: "missing" });
});

test("a new day calls for a tidy only when something of the goal has a date or waits on someone", () => {
  const { world, goal, due, start, stop, todo } = setup();
  const quiet = goal("Read more poetry"), job = goal("A backend offer by March");
  const base = Date.now();
  for (let i = 0; i < 2; i++) { const run = start(due(base + 6 * MINUTE)!); stop(run, "completed"); }
  todo("Hear back from D", job, { waitingOn: "D's recruiter" });
  const run = start(due(Date.now() + 6 * MINUTE)!);
  stop(run, "completed");
  assert.equal(due(Date.now() + 30 * MINUTE), null);

  // Noon of the day after the last tidy began, by the user's clock.
  const then = new Date(tidyBooks(world, job).at!);
  const nextNoon = new Date(then.getFullYear(), then.getMonth(), then.getDate() + 1, 12, 0, 0).getTime();
  const daily = due(nextNoon);
  assert.ok(daily);
  assert.match(daily.goal, /^Tidy the desk of the goal “A backend offer by March”\./);
  assert.match(daily.goal, /Why now: a new day/);
  // A day, or two when the first tidy's clock had already gone past midnight.
  assert.match(daily.goal, new RegExp(`waiting on D's recruiter, ${daysWaiting(world, "Hear back from D", nextNoon)} day\\(s\\) now`));
  const again = start(daily);
  stop(again, "completed");
  assert.equal(due(nextNoon + HOUR), null, "once a day, and never for the goal with nothing dated");
  assert.equal(tidyBooks(world, quiet).runs, 0);
  assert.ok(nextNoon - base < 2 * DAY);
});

test("the job's tools act only for the run that is tidying, and read only that goal's pages", () => {
  const { world, goal, detail, due, start, call, write, tools } = setup();
  const ml = goal("Train a small model on my own"), other = goal("A backend offer by March");
  const folder = detail(ml).pages.folder, elsewhere = detail(other).pages.folder;
  write(`${folder}/Chapter 3`, "Backprop.\n");
  write(`${elsewhere}/Résumé`, "Private.\n");
  assert.deepEqual(tools.map((one) => one.name).sort(), ["goal_note", "goal_page"]);

  const stray = submitRun(world, { requestId: "stray", goal: "x", profile: "goal-tidy" }).run.id;
  world.db.prepare("UPDATE core_runs SET state = 'running', lease_owner = 'test', lease_until = ? WHERE id = ?").run(new Date(Date.now() + HOUR).toISOString(), stray);
  assert.equal(call(stray, "goal_note", { next: { text: "Anything?", sources: [] } }), "This run is not tidying a goal.");

  const job = due(Date.now() + 6 * MINUTE)!;
  const tidied = /“(.+?)”/.exec(job.goal)![1];
  const run = start(job);
  const [mine, theirs] = tidied.startsWith("Train") ? [`${folder}/Chapter 3`, `${elsewhere}/Résumé`] : [`${elsewhere}/Résumé`, `${folder}/Chapter 3`];
  assert.match(call(run, "goal_page", { page: `page:${mine}` }), /^<page id=".*">\n/);
  assert.equal(call(run, "goal_page", { page: theirs }), "That page is not one of this goal's.");
});

test("a tidy whose run has stopped writes nothing more, and is tried again: in half an hour, and after three in a row in six", () => {
  const { goal, due, start, stop, call } = setup();
  goal("Train a small model on my own");
  let now = Date.now() + 6 * MINUTE;
  for (const wait of [30 * MINUTE, 30 * MINUTE, 6 * HOUR]) {
    const run = start(due(now)!);
    stop(run, "failed");
    assert.equal(call(run, "goal_note", { next: { text: "Anything?", sources: [] } }), "This run is not tidying a goal.");
    // Counted from when the run stopped, by the world's clock.
    const stopped = Date.now();
    assert.equal(due(stopped + wait - MINUTE), null, "not before the wait is over");
    now = stopped + wait + MINUTE;
    assert.ok(due(now), "then it is tried again, with what it had not read");
  }
});

test("a world from before job tickets goes on where its tidies were", () => {
  const { root, notes, module, world: made, goal } = setup();
  const [read, going, lost, never] = ["Read more poetry", "Learn to sail", "A backend offer by March", "Train a small model"].map(goal);
  made.close();
  const path = join(mkdtempSync(join(tmpdir(), "zirma-goal-tidy-old-")), "world.sqlite");
  const all = [...CORE_MIGRATIONS, ...notes.migrations, ...todoModule.migrations, ...module.migrations];
  const before = openWorld(path, all.filter((one) => one.id !== "goal:6"));
  const run = submitRun(before, { requestId: "old", goal: "x", profile: "goal-tidy" }).run.id;
  const put = before.db.prepare("INSERT INTO goal_tidy (goal, seq, at, day, runs, run, run_seq, run_at, failed, asked, note_fp, offered, noted) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const offered = JSON.stringify({ tags: { goal: "[[Goal]]" }, next: null, stopped: null }), noted = JSON.stringify({ next: "todo:1", stopped: null });
  const day = "2026-12-20", at = `${day}T10:00:00.000Z`, later = `${day}T12:00:00.000Z`;
  put.run(read, 41, at, day, 2, null, null, null, null, null, "fp", null, noted);
  put.run(going, 12, at, day, 1, run, 50, later, null, null, null, offered, null);
  put.run(lost, 0, null, day, 1, "no-such-run", 60, later, null, null, null, offered, null);
  before.close();

  const world = openWorld(path, all);
  const stands = (id: string) => { const one = latestTicket(world, { module: "goal", job: "tidy", subject: id }); return one && [one.state, one.ended]; };
  assert.deepEqual(tidyBooks(world, read), { goal: read, seq: 41, at, day, runs: 2, failed: null, asked: null, noteFp: "fp", noted: { next: "todo:1", stopped: null } });
  assert.deepEqual([stands(read), stands(going), stands(lost), stands(never)], [["done", null], ["open", null], ["ended", "gone"], null]);
  assert.equal(tidyBooks(world, going).seq, 12, "the one under way has not come off yet");
  world.db.prepare("UPDATE core_runs SET state = 'running', lease_owner = 'test', lease_until = ? WHERE id = ?").run(new Date(Date.now() + HOUR).toISOString(), run);
  finishRun(world, run, "test", { status: "completed" });
  assert.deepEqual([tidyBooks(world, going).seq, tidyBooks(world, going).at], [50, later], "it came off after the change of version: the log is read from there");
  assert.equal(tidyBooks(world, lost).seq, 0);
  world.close();
  rmSync(root, { recursive: true, force: true });
});

test("a goal whose own file says `tidy: off` is tidied only when asked", () => {
  const { op, goal, detail, due, write, file } = setup();
  const ml = goal("Train a small model on my own");
  const page = detail(ml).pages.goal;
  write(page, file(page).replace("---\nzirma-goal:", "---\ntidy: off\nzirma-goal:"));
  assert.match(file(page), /^---\ntidy: off\n/);
  assert.equal(due(Date.now() + 6 * MINUTE), null, "switched off by the user");
  op("goal.tidy", { id: ml });
  assert.ok(due(Date.now() + 6 * MINUTE), "their asking still does it");
});

test("`tidy: off` holds in a goal's file with other line ends", () => {
  const { goal, detail, due, write, file } = setup();
  const ml = goal("Train a small model on my own");
  const page = detail(ml).pages.goal;
  write(page, file(page).replace("---\nzirma-goal:", "---\ntidy: off\nzirma-goal:").replaceAll("\n", "\r\n"));
  assert.match(file(page), /^---\r\ntidy: off\r\n/);
  assert.equal(due(Date.now() + 6 * MINUTE), null, "switched off by the user, as the file says it");
});

test("a goal put away is tidied only when asked, and what happened meanwhile is news once it is back", () => {
  const { op, goal, detail, due, write } = setup();
  const ml = goal("Train a small model on my own");
  op("goal.archive", { id: ml });
  write(`${detail(ml).pages.folder}/Ideas`, "one more\n");
  assert.equal(due(Date.now() + 6 * MINUTE), null);
  op("goal.unarchive", { id: ml });
  assert.ok(due(Date.now() + 6 * MINUTE));
  op("goal.archive", { id: ml });
  op("goal.tidy", { id: ml });
  assert.ok(due(Date.now() + 6 * MINUTE), "their asking still does it");
});

test("a look with nothing recorded opens none of the goal's files", () => {
  const { goal, due, start, stop, reads } = setup();
  goal("Train a small model on my own");
  const now = Date.now();
  const run = start(due(now + 6 * MINUTE)!);
  stop(run, "completed");
  assert.equal(due(now + 7 * MINUTE), null);

  const before = reads();
  assert.ok(before > 0, "the tidy that ran did read the goal's files");
  assert.equal(due(now + 8 * MINUTE), null);
  assert.equal(due(now + 3 * HOUR), null);
  assert.equal(reads(), before, "the log said nothing had happened: no file was opened to learn it");
});

test("a fault while one goal is looked at is thrown to the home node, and that goal waits before the next try", () => {
  const { root, world, goal, detail, due, start } = setup();
  const broken = goal("A backend offer by March");
  goal("Read more poetry");
  // A folder sits where the first goal's own file was: it cannot be read.
  const page = join(root, `${detail(broken).pages.goal}.md`);
  rmSync(page);
  mkdirSync(page);

  const now = Date.now() + 6 * MINUTE;
  assert.throws(() => due(now), /^Error: Tidying “A backend offer by March”: EISDIR/, "said, with the goal's name, for the home node's log");
  assert.ok(tidyBooks(world, broken).failed, "it waits as after a tidy that failed");

  const next = due(now + MINUTE / 2);
  assert.ok(next, "the goal after it waited one asking, no longer");
  assert.match(next.goal, /^Tidy the desk of the goal “Read more poetry”\./);
  start(next);
  assert.equal(due(now + MINUTE), null, "and the log is not written to every half minute");
  assert.throws(() => due(now + 31 * MINUTE), /Tidying “A backend offer by March”/, "after the wait it is tried, and said, again");
});

test("a folder made when the plan was called the route is read the same, and shown by the title it has", () => {
  const { world, notes, goal, detail, write, due, start, call, file } = setup();
  const ml = goal("Train a small model on my own");
  const folder = detail(ml).pages.folder;
  write(`${folder}/Route`, "## Basics\n### Chapter 1\n### Chapter 2\n");
  indexGoals(world, notes);
  assert.equal(detail(ml).pages.route, `${folder}/Route`);

  const job = due(Date.now() + 6 * MINUTE)!;
  assert.match(job.goal, /Their plan \[page:.*\/Route\], as its page says it/);
  const run = start(job);
  assert.match(call(run, "goal_note", { next: { text: "Chapter 1 is first on your plan: start it?", sources: [`page:${folder}/Route`] } }), /^Written: /);
  assert.match(file(`${folder}/Now`), /\nNext: Chapter 1 is first on your plan: start it\? \(\[\[Route\]\]\)\n/, "not [[Plan]], which this folder does not have");

  // The same in Chinese: 路线 beside 计划.
  const zh = setup("zh");
  const id = zh.goal("自己训练一个小模型");
  const dir = zh.detail(id).pages.folder;
  zh.write(`${dir}/路线`, "## 基础\n### 第 1 章\n");
  indexGoals(zh.world, zh.notes);
  assert.equal(zh.detail(id).pages.route, `${dir}/路线`);
});

test("the workbench a new goal starts with is not shown to the model; a quick note kept from it is", () => {
  const { goal, detail, library, write, due, start, stop } = setup();
  const ml = goal("Train a small model on my own");
  const pages = detail(ml).pages;
  assert.ok(pages.bench && library.read(pages.bench), "the goal was made with its cover");
  const first = due(Date.now() + 6 * MINUTE)!;
  assert.doesNotMatch(first.goal, /Workbench|widget:/, "the first tidy is not given the cover, by its name or by its words");
  stop(start(first), "completed");

  write(`${pages.folder}/Quick notes`, "## 2026-12-06\n\nAsk Sam which chapter the group is on.\n");
  const job = due(Date.now() + 6 * MINUTE)!;
  assert.match(job.goal, /the page “Quick notes” was created by the user \[page:.*\/Quick notes\]/, "what the user jotted from the desk is their work at the goal");
  assert.doesNotMatch(job.goal, /Workbench|widget:/);
});

test("arranging the workbench is not something happening to the goal", () => {
  const { goal, detail, write, due, start, stop } = setup();
  const ml = goal("Train a small model on my own");
  const folder = detail(ml).pages.folder;
  const first = start(due(Date.now() + 6 * MINUTE)!);
  stop(first, "completed");

  const doors = "```zirma\nwidget: doors\n- Course | https://example.com/course\n```\n";
  write(`${folder}/Workbench`, doors);
  assert.equal(due(Date.now() + 6 * MINUTE), null, "putting a door on the desk is not working at the goal");

  write(`${folder}/Chapter 3`, "Forward pass: done.\n");
  write(`${folder}/Chapter 3`, "Forward pass: done.\nBackprop: the chain rule still does not click.\n");
  write(`${folder}/Workbench`, `${doors}\n\`\`\`zirma\nwidget: note\n\`\`\`\n`);
  const job = due(Date.now() + 6 * MINUTE)!;
  assert.match(job.goal, /in the page “Chapter 3” \[page:.*\/Chapter 3\] \(their words/, "where they stopped is the page they worked in, not the desk they arranged afterwards");
  assert.doesNotMatch(job.goal, /Workbench/);
});

test("a long sitting is read to its end: the goal is left alone from its last save, however many came before", () => {
  const { world, goal, detail, write, due, start, stop } = setup();
  const ml = goal("Train a small model on my own");
  const folder = detail(ml).pages.folder;
  stop(start(due(Date.now() + 6 * MINUTE)!), "completed");

  // Most of half an hour in one page. The editor tells of a page's saves every two seconds at most (the notes'
  // routes.ts `announce`), so the log has more of them than it gives in one answer.
  write(`${folder}/Chapter 3`, "Forward pass: done.\n");
  write(`${folder}/Chapter 4`, "Attention.\n");
  const saved = (page: string, at: number) => world.tx(() => recordDomainEvent(world, { kind: "note.saved", subject: `note:${folder}/${page}`, actor: "user", payload: { page: `${folder}/${page}` }, now: at }));
  const from = Date.now(), SAVES = 700;
  for (let nth = 0; nth < SAVES; nth++) saved("Chapter 3", from + nth * 2000);
  const last = from + SAVES * 2000;
  saved("Chapter 4", last);

  assert.equal(due(last + MINUTE), null, "they wrote a minute ago: the saves of twenty minutes before do not say they have left");
  const job = due(last + 6 * MINUTE);
  assert.ok(job, "left alone since the last save");
  assert.match(job.goal, new RegExp(`the user wrote in the page “Chapter 3” ${SAVES} times \\[page:`), "every save of the sitting, as one line");
  const lines = job.goal.split("\n").filter((line) => /^\[n\d+\] /.test(line));
  assert.match(lines.at(-1)!, /the user wrote in the page “Chapter 4” \[page:/, "and what came after them all");
});
