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
function ask(world: World, input: { open?: string; pages?: string[]; in?: string; view?: string; now: number }) {
  const context = { view: input.view ?? "note.list", ...(input.open ? { open: { id: input.open } } : {}), ...(input.pages ? { scope: { title: "Two lectures", pages: input.pages } } : {}) };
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
  ask(world, { open: "Course", in: both, now: now + 3 * MINUTE });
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

test("a world that had runs before the table finds them: asked from a page, and the pages brought in", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "zirma-refs-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "world.db");
  const before = openWorld(path, CORE_MIGRATIONS.filter((migration) => migration.id !== "core:38"));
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
