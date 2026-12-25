import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  conversationsAbout, CORE_MIGRATIONS, followRefs, openWorld, recordRef, submitRun, updateConversation, type World,
} from "../src/index.ts";

const MINUTE = 60_000;
let count = 0;

function open(t: TestContext): World {
  const world = openWorld(":memory:", CORE_MIGRATIONS);
  t.after(() => world.close());
  return world;
}
/** One message, from a page of the notes with `open` on it, and the pages it brought in. */
function ask(world: World, input: { open?: string; pages?: string[]; in?: string; view?: string; things?: string; now: number }) {
  const context = { view: input.view ?? "note.list", ...(input.open ? { open: { id: input.open } } : {}), ...(input.things ? { things: input.things } : {}), ...(input.pages ? { scope: { title: "Two lectures", pages: input.pages } } : {}) };
  return submitRun(world, { requestId: `ask-${++count}`, goal: "What is a combiner?", profile: "assistant", conversationId: input.in, context, now: input.now }).run.conversationId;
}
const ids = (list: Array<{ id: string }>) => list.map((one) => one.id);

test("a page's conversations: asked with it open, or bringing it in; the newest first, each once", (t) => {
  const world = open(t);
  const start = Date.UTC(2026, 11, 3, 9, 0, 0);
  const first = ask(world, { open: "Course/L17", now: start });
  const second = ask(world, { open: "Course/L17", now: start + 5 * MINUTE });
  const review = ask(world, { open: "Course", pages: ["Course/L16", "Course/L17"], now: start + 10 * MINUTE });
  ask(world, { open: "Course/L17", in: first, now: start + 20 * MINUTE });

  const l17 = conversationsAbout(world, "note", "Course/L17");
  assert.deepEqual(ids(l17), [first, review, second], "the one asked in last comes first");
  assert.deepEqual(l17.map((one) => one.how), ["asked", "cited", "asked"]);
  assert.deepEqual(ids(conversationsAbout(world, "note", "Course/L16")), [review]);
  assert.deepEqual(ids(conversationsAbout(world, "note", "Course")), [review]);
  assert.deepEqual(conversationsAbout(world, "mail", "Course/L17"), [], "another module's thing of the same id is another thing");
});

test("a thing open on another module's page is filed under its own module, with the pages brought in there", (t) => {
  const world = open(t);
  const now = Date.UTC(2026, 11, 12, 9, 0, 0);
  // A goal's page is a page of the notes: asked on the goals page, it is that note's conversation.
  const onDesk = ask(world, { view: "goal.home", things: "note", open: "Goals/Interviews/LRU", now });
  const inNotes = ask(world, { open: "Goals/Interviews/LRU", now: now + MINUTE });
  const brought = ask(world, { view: "goal.home", things: "note", pages: ["Goals/Interviews/Plan"], now: now + 2 * MINUTE });
  assert.deepEqual(ids(conversationsAbout(world, "note", "Goals/Interviews/LRU")), [inNotes, onDesk], "one list, wherever the page was open");
  assert.deepEqual(conversationsAbout(world, "goal", "Goals/Interviews/LRU"), [], "not the page it was shown on");
  assert.deepEqual(ids(conversationsAbout(world, "note", "Goals/Interviews/Plan")), [brought]);
  // Without it, the view's own module, as before.
  const own = ask(world, { view: "goal.home", open: "g1", now: now + 3 * MINUTE });
  assert.deepEqual(ids(conversationsAbout(world, "goal", "g1")), [own]);
});

test("a scope carried on from the first message is not filed again under the page the next one comes from", (t) => {
  const world = open(t);
  const now = Date.UTC(2026, 11, 3, 9, 0, 0);
  const review = ask(world, { pages: ["Course/L16"], now });
  ask(world, { view: "core.today", in: review, now: now + MINUTE });
  assert.deepEqual(ids(conversationsAbout(world, "note", "Course/L16")), [review]);
  assert.deepEqual(conversationsAbout(world, "core", "Course/L16"), []);
});

test("a conversation is about the pages its last message brought; a message with none is about those", (t) => {
  const world = open(t);
  const now = Date.UTC(2026, 11, 3, 9, 0, 0);
  const pagesOf = (conversation: string) => world.db.prepare("SELECT json_extract(context, '$.scope.pages') AS pages FROM core_runs WHERE conversation_id = ? ORDER BY created_at")
    .all(conversation).map((row) => JSON.parse(row.pages as string) as string[]);
  const review = ask(world, { pages: ["Course/L16"], now });
  ask(world, { open: "Course/L17", in: review, now: now + MINUTE });
  ask(world, { pages: ["Course/L16", "Course/L17"], in: review, now: now + 2 * MINUTE });
  ask(world, { view: "core.today", in: review, now: now + 3 * MINUTE });
  assert.deepEqual(pagesOf(review), [["Course/L16"], ["Course/L16"], ["Course/L16", "Course/L17"], ["Course/L16", "Course/L17"]]);
  assert.deepEqual(ids(conversationsAbout(world, "note", "Course/L17")), [review], "asked with it open, then brought in: once");
});

test("a conversation is asked about the page it began on only: gone on with on another page, it is not that page's", (t) => {
  const world = open(t);
  const now = Date.UTC(2026, 11, 9, 9, 0, 0);
  const began = ask(world, { open: "Course/L16", now });
  ask(world, { open: "Course/L17", in: began, now: now + MINUTE });
  ask(world, { open: "Course/L16", in: began, now: now + 2 * MINUTE });
  assert.deepEqual(ids(conversationsAbout(world, "note", "Course/L16")), [began]);
  assert.deepEqual(conversationsAbout(world, "note", "Course/L17"), []);
  const at = world.db.prepare("SELECT at FROM core_conversation_refs WHERE conversation_id = ? AND how = 'asked'").all(began).map((row) => row.at);
  assert.deepEqual(at, [new Date(now + 2 * MINUTE).toISOString()], "asked on its own page again: the time moves on");
  // Begun where nothing was open: the first page it is asked on is its page.
  const today = ask(world, { view: "core.today", now: now + 3 * MINUTE });
  ask(world, { open: "Kafka", in: today, now: now + 4 * MINUTE });
  assert.deepEqual(ids(conversationsAbout(world, "note", "Kafka")), [today]);
});

test("a page's own list is the conversations begun on it; one that only brought it in or wrote it is not", (t) => {
  const world = open(t);
  const now = Date.UTC(2026, 11, 9, 9, 0, 0);
  const own = ask(world, { open: "Course/L17", now });
  const review = ask(world, { open: "Course", pages: ["Course/L17"], now: now + MINUTE });
  recordRef(world, { conversationId: review, module: "note", id: "Course/L17", how: "wrote", now: now + 2 * MINUTE });
  assert.deepEqual(ids(conversationsAbout(world, "note", "Course/L17")), [review, own], "every way, for whoever asks");
  assert.deepEqual(ids(conversationsAbout(world, "note", "Course/L17", { hows: ["asked"] })), [own]);
  assert.deepEqual(conversationsAbout(world, "note", "Course/L17", { hows: [] }), []);
});

test("a world whose conversations were asked about every page they went to keeps only the first (core:41)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "zirma-refs-41-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "world.db");
  const before = openWorld(path, CORE_MIGRATIONS.filter((migration) => migration.id !== "core:41"));
  const now = Date.UTC(2026, 11, 8, 9, 0, 0);
  // As the code before wrote them: asked about each page a message came from.
  const walked = ask(before, { open: "Course/L16", now });
  ask(before, { open: "Course/L17", in: walked, now: now + MINUTE });
  const renamed = ask(before, { open: "Old name", now: now + 2 * MINUTE });
  ask(before, { open: "Course/L17", in: renamed, now: now + 3 * MINUTE });
  const put = before.db.prepare("INSERT OR IGNORE INTO core_conversation_refs (conversation_id, ref, how, at) VALUES (?, ?, 'asked', ?)");
  put.run(walked, "note:Course/L17", new Date(now + MINUTE).toISOString());
  put.run(renamed, "note:Course/L17", new Date(now + 3 * MINUTE).toISOString());
  // The page it began on was renamed since: its ref follows, the run's JSON keeps the old name.
  followRefs(before, "note", { from: "Old name", to: "New name", under: false });
  before.close();

  const world = openWorld(path, CORE_MIGRATIONS);
  t.after(() => world.close());
  assert.deepEqual(ids(conversationsAbout(world, "note", "Course/L16")), [walked]);
  assert.deepEqual(ids(conversationsAbout(world, "note", "Course/L17")), [renamed], "the walked one is L16's; the renamed one cannot be told, so it stays");
  assert.deepEqual(ids(conversationsAbout(world, "note", "New name")), [renamed]);
});

test("what a conversation wrote counts first; archived conversations are left out", (t) => {
  const world = open(t);
  const now = Date.UTC(2026, 11, 3, 9, 0, 0);
  const asked = ask(world, { open: "Kafka", now });
  recordRef(world, { conversationId: asked, module: "note", id: "Kafka", how: "wrote", now: now + MINUTE });
  assert.equal(conversationsAbout(world, "note", "Kafka")[0].how, "wrote");
  updateConversation(world, asked, { archived: true });
  assert.deepEqual(conversationsAbout(world, "note", "Kafka"), []);
  assert.throws(() => recordRef(world, { conversationId: asked, module: "Note!", id: "Kafka", how: "wrote" }), /Invalid ref/);
});

test("a renamed page keeps its conversations, the pages under it too when they moved with it; twice changes nothing", (t) => {
  const world = open(t);
  const now = Date.UTC(2026, 11, 3, 9, 0, 0);
  const top = ask(world, { open: "Course", now });
  const below = ask(world, { open: "Course/L17", now: now + MINUTE });
  const both = ask(world, { open: "Big data", now: now + 2 * MINUTE });
  ask(world, { pages: ["Course"], in: both, now: now + 3 * MINUTE });
  const elsewhere = ask(world, { open: "Coursework", now: now + 4 * MINUTE });

  const move = { from: "Course", to: "Big data", under: true };
  followRefs(world, "note", move);
  followRefs(world, "note", move);
  assert.deepEqual(ids(conversationsAbout(world, "note", "Big data")), [both, top], "one row for a conversation about both names");
  assert.deepEqual(ids(conversationsAbout(world, "note", "Big data/L17")), [below]);
  assert.deepEqual(conversationsAbout(world, "note", "Course"), []);
  assert.deepEqual(ids(conversationsAbout(world, "note", "Coursework")), [elsewhere], "a page whose name only starts the same stays");

  followRefs(world, "note", { from: "Big data", to: "Lectures", under: false });
  assert.deepEqual(ids(conversationsAbout(world, "note", "Lectures")), [both, top]);
  assert.deepEqual(ids(conversationsAbout(world, "note", "Big data/L17")), [below], "without `under`, the pages below stay");
});

test("a page with an emoji in its name takes the conversations of the pages under it along, whether the name keeps it or not", (t) => {
  const world = open(t);
  const now = Date.UTC(2026, 11, 3, 9, 0, 0);
  const top = ask(world, { open: "🚀 Trip", now });
  const below = ask(world, { open: "🚀 Trip/Day 🌧", now: now + MINUTE });
  const elsewhere = ask(world, { open: "🚀 Trips", now: now + 2 * MINUTE });
  let from = "🚀 Trip";
  for (const to of ["Trip", "🏝️🚀 Trip", "𠮷/👩‍💻"]) {
    followRefs(world, "note", { from, to, under: true });
    assert.deepEqual(ids(conversationsAbout(world, "note", to)), [top], to);
    assert.deepEqual(ids(conversationsAbout(world, "note", `${to}/Day 🌧`)), [below], to);
    assert.deepEqual(conversationsAbout(world, "note", `${from}/Day 🌧`), []);
    from = to;
  }
  assert.deepEqual(ids(conversationsAbout(world, "note", "🚀 Trips")), [elsewhere], "a page whose name only starts the same stays");
});

test("a world that had runs before the table finds them: asked from a page, and the pages brought in", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "zirma-refs-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "world.db");
  // core:41 tidies the table core:38 makes, so it waits for it too.
  const before = openWorld(path, CORE_MIGRATIONS.filter((migration) => migration.id !== "core:38" && migration.id !== "core:41"));
  // Runs as the code of the time wrote them: the page they were asked from only in their JSON.
  const old = (id: string, minute: number, context: object) => {
    const at = new Date(Date.UTC(2026, 11, 1, 9, minute)).toISOString();
    before.db.prepare("INSERT INTO core_conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)").run(id, id, at, at);
    before.db.prepare(`INSERT INTO core_runs (id, request_id, request_hash, conversation_id, goal, profile, state, created_at, updated_at, context)
      VALUES (?, ?, 'h', ?, 'Asked', 'assistant', 'completed', ?, ?, ?)`).run(`run-${id}`, `request-${id}`, id, at, at, JSON.stringify(context));
    return id;
  };
  const asked = old("asked", 0, { view: "note.list", open: { id: "Course/L16" } });
  const review = old("review", 1, { view: "note.list", scope: { title: "Two", pages: ["Course/L16", "Course/L17"] } });
  old("today", 2, { view: "core.today" });
  old("odd", 3, { view: "noview", open: { id: "Course/L16" } });
  before.close();

  const world = openWorld(path, CORE_MIGRATIONS);
  t.after(() => world.close());
  assert.deepEqual(ids(conversationsAbout(world, "note", "Course/L16")), [review, asked]);
  assert.deepEqual(conversationsAbout(world, "note", "Course/L16").map((one) => one.how), ["cited", "asked"]);
  assert.deepEqual(ids(conversationsAbout(world, "note", "Course/L17")), [review]);
});
