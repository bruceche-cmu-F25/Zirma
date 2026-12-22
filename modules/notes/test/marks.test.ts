/** What Zirma wrote, and from where (docs/design/notes-agent.md §3.6 #2, #4; §3.7; §3.10 #3, #4): every write of
 * Zirma's names the turn it came from; the blocks it added to a user's page are marked by their words, not their
 * place; a block the user changed is theirs; marks follow a renamed page and come back with a change put back. The
 * library is a temporary folder of made-up pages; the model is not involved. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { conversationsAbout, CORE_MIGRATIONS, openWorld, submitRun, updateConversation, withCoreContext, type World } from "@zirma/core";
import { runTools, type ModuleServices } from "@zirma/module-kit";
import { pagePrints } from "../src/marks.ts";
import { pageWrites } from "../src/writes.ts";
import { blockPrint, readBlocks } from "../src/markdown/index.ts";
import { createNotesModule, indexOne, listHistory, recordEdit, savePage } from "../src/index.ts";
import { movePage } from "../src/domain.ts";
import { pageDetail } from "../src/page-index.ts";
import { flipHistory } from "../src/history.ts";

async function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "zirma-marks-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const module = createNotesModule({ defaultRoot: root });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  t.after(() => world.close());
  const { library, id: libraryId } = module.library(world);
  writeFileSync(join(root, "Kafka.md"), "My own line about partitions.\n");
  await module.sync!.run(world, {} as ModuleServices, new AbortController().signal);
  /** A turn of a conversation, running, as the home node leases it. */
  const running = (requestId: string, conversationId?: string) => {
    const run = submitRun(world, { requestId, goal: "x", profile: "assistant", conversationId, context: { view: "note.list", open: { id: "Kafka" } } }).run;
    world.db.prepare("UPDATE core_runs SET state = 'running', lease_owner = 'test', lease_until = ? WHERE id = ?").run(new Date(Date.now() + 60_000).toISOString(), run.id);
    return run;
  };
  const as = <T>(run: string, act: () => T) => withCoreContext({ actor: "alfred", run: { id: run, owner: "test" } }, act);
  const tool = (run: string, name: string, params: Record<string, unknown>) => as(run, async () => String(await runTools(world, [module]).find((one) => one.name === name)!.execute(params, new AbortController().signal)));
  const detail = (id: string) => pageDetail(world, library, libraryId, id);
  /** Zirma's write to a page, as tidying makes one: the file, then the history entry, in the turn `run`. */
  const zirmaEdits = (run: string, id: string, text: string) => as(run, () => {
    const read = library.read(id)!;
    return world.tx(() => {
      pageWrites(world, library).save(id, read.fp, text);
      indexOne(world, library, id);
      return recordEdit(world, id, read.text, text, "alfred", "Tidied")!;
    });
  });
  /** The user's own save of the page. */
  const userSaves = (id: string, text: string) => {
    const answer = savePage(world, library, libraryId, { library: libraryId, id, base: library.read(id)!.fp, text });
    assert.ok(answer.ok, JSON.stringify(answer));
  };
  return { world, library, running, tool, detail, zirmaEdits, userSaves };
}

const marked = (marks: Array<{ fp: string }> | undefined, text: string) => {
  const ours = new Set((marks ?? []).map((mark) => mark.fp));
  return readBlocks(text).filter((block) => { const fp = blockPrint(block); return fp && ours.has(fp); }).map((block) => block.kind);
};

test("a fingerprint is a block's kind and words: white space aside, the same in any place; a rule has none", () => {
  const [a] = readBlocks("A  combiner runs\non the map side.\n"), [b] = readBlocks("A combiner runs on the map side.");
  assert.equal(blockPrint(a), blockPrint(b));
  assert.notEqual(blockPrint(readBlocks("- A combiner")[0]), blockPrint(readBlocks("A combiner")[0]), "an item is not a paragraph");
  assert.equal(blockPrint(readBlocks("---")[0]), null);
  assert.deepEqual(pagePrints("One.\n\nTwo.\n"), pagePrints("Zero.\n\nOne.\n\nTwo.\n").slice(1), "a line added above moves nothing");
});

test("a page Zirma adds in a conversation: every block is its, the history and the conversation say which turn", async (t) => {
  const { world, running, tool, detail } = await setup(t);
  const run = running("ask-1");
  assert.match(await tool(run.id, "note_add", { title: "Combiners", text: "## What\n\nA combiner is a local reducer.\n\n- It runs on the map side\n- It cuts traffic\n" }), /Added the page \[\[Combiners\]\]/);
  const page = detail("Combiners");
  assert.deepEqual(marked(page.marks, page.text), ["heading", "paragraph", "item", "item"]);
  assert.ok(page.marks!.every((mark) => mark.run === run.id && mark.conversation === run.conversationId));
  const [created] = listHistory(world, "Combiners");
  assert.equal(created.conversation, run.conversationId);
  assert.equal(created.run, run.id);
  assert.deepEqual(conversationsAbout(world, "note", "Combiners").map((one) => [one.id, one.how]), [[run.conversationId, "wrote"]]);
});

test("Zirma's change to the user's page marks only what it added; the user's own words stay unmarked", async (t) => {
  const { running, detail, zirmaEdits } = await setup(t);
  const run = running("ask-1");
  zirmaEdits(run.id, "Kafka", "My own line about partitions.\n\nZirma's line about consumer groups.\n");
  const page = detail("Kafka");
  assert.equal(page.marks!.length, 1);
  assert.deepEqual(marked(page.marks, page.text), ["paragraph"]);
  assert.match(page.text.split("\n\n")[1], /consumer groups/);
});

test("a block the user changed by one character is theirs; one they leave stays Zirma's wherever it moves", async (t) => {
  const { running, detail, zirmaEdits, userSaves } = await setup(t);
  zirmaEdits(running("ask-1").id, "Kafka", "My own line about partitions.\n\nFirst of Zirma's.\n\nSecond of Zirma's.\n");
  assert.equal(detail("Kafka").marks!.length, 2);
  userSaves("Kafka", "A new top line.\n\nSecond of Zirma's.\n\nMy own line about partitions.\n\nFirst of Zirma's!\n");
  const page = detail("Kafka");
  assert.equal(page.marks!.length, 1, "the changed one is the user's now");
  assert.equal(page.marks![0].fp, pagePrints("Second of Zirma's.")[0], "the moved one is still Zirma's");
});

test("a write of a job's names its run but no conversation: the job's own is not one the user can open", async (t) => {
  const { world, running, detail, zirmaEdits } = await setup(t);
  const run = running("tidy-1");
  updateConversation(world, run.conversationId, { archived: true });
  zirmaEdits(run.id, "Kafka", "My own line about partitions.\n\nTidied.\n");
  const [mark] = detail("Kafka").marks!;
  assert.equal(mark.run, run.id);
  assert.equal(mark.conversation, null);
  assert.equal(listHistory(world, "Kafka")[0].conversation, null);
});

test("marks follow a renamed page; a change taken back takes its marks, put back brings them", async (t) => {
  const { world, library, running, detail, zirmaEdits } = await setup(t);
  const entry = zirmaEdits(running("ask-1").id, "Kafka", "My own line about partitions.\n\nZirma's line.\n");
  const moved = movePage(world, library, { id: "Kafka", title: "Streams" });
  assert.equal(moved.id, "Streams");
  assert.equal(detail("Streams").marks!.length, 1);
  assert.equal(world.db.prepare("SELECT count(*) AS n FROM note_marks WHERE page = 'Kafka'").get()!.n, 0);

  assert.deepEqual(flipHistory(world, library, entry), { ok: true });
  assert.equal(detail("Streams").marks!.length, 0);
  assert.deepEqual(flipHistory(world, library, entry, true), { ok: true });
  assert.equal(detail("Streams").marks!.length, 1);
});
