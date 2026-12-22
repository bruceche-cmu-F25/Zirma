/** Zirma's words put into a page the user already has (docs/design/notes-agent.md §3.4, §3.6): at the end, after
 * the block the cursor was in, under a heading, or merged into the page's parts; the user's words never change,
 * nothing is said twice in a row, only the page open can be written, each write is one step that can be taken back
 * and is marked as Zirma's, and the answer says what happened. The library is a temporary folder of made-up pages;
 * the model is not involved. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, openWorld, submitRun, withCoreContext, type World } from "@zirma/core";
import { runTools, type ModuleServices } from "@zirma/module-kit";
import { createNotesModule, listHistory } from "../src/index.ts";
import { pageDetail } from "../src/page-index.ts";
import { flipHistory } from "../src/history.ts";
import { appendToPage, putIntoPage } from "../src/put.ts";
import { blockPrint, readBlocks } from "../src/markdown/index.ts";

const KAFKA = "# Kafka\n\nMy own line about partitions.\n\n## Consumers\n\n- one group per app\n- offsets per partition\n\n## Brokers\n\nThree of them.\n";

async function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "zirma-put-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const module = createNotesModule({ defaultRoot: root });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  t.after(() => world.close());
  const { library, id: libraryId } = module.library(world);
  writeFileSync(join(root, "Kafka.md"), KAFKA);
  writeFileSync(join(root, "Other.md"), "Something else.\n");
  await module.sync!.run(world, {} as ModuleServices, new AbortController().signal);
  /** A turn asked on the page `open`, running, as the home node leases it. */
  const running = (requestId: string, open: string | null = "Kafka") => {
    const run = submitRun(world, { requestId, goal: "x", profile: "assistant", context: { view: "note.list", ...(open ? { open: { id: open } } : {}) } }).run;
    world.db.prepare("UPDATE core_runs SET state = 'running', lease_owner = 'test', lease_until = ? WHERE id = ?").run(new Date(Date.now() + 60_000).toISOString(), run.id);
    return run;
  };
  const as = <T>(run: string, act: () => T) => withCoreContext({ actor: "alfred", run: { id: run, owner: "test" } }, act);
  const tool = (run: string, params: Record<string, unknown>) => as(run, async () => String(await runTools(world, [module]).find((one) => one.name === "note_put")!.execute(params, new AbortController().signal)));
  const op = (input: Record<string, unknown>) => module.ops!.find((one) => one.name === "note.put")!.run(world, input as never);
  const text = (id: string) => library.read(id)!.text;
  const detail = (id: string) => pageDetail(world, library, libraryId, id);
  const append = (input: Record<string, unknown>) => module.ops!.find((one) => one.name === "note.append")!.run(world, input as never) as ReturnType<typeof appendToPage>;
  return { world, library, running, tool, op, append, text, detail, as };
}

test("added at the end by default: the user's words stay as they were, the new ones are marked as Zirma's, one step", async (t) => {
  const { world, running, tool, text, detail } = await setup(t);
  const run = running("ask-1");
  assert.match(await tool(run.id, { text: "Partitions keep order only within themselves." }), /Put into \[\[Kafka\]\]: 1 block/);
  assert.equal(text("Kafka"), `${KAFKA}\nPartitions keep order only within themselves.\n`);
  const page = detail("Kafka");
  assert.equal(page.marks!.length, 1);
  assert.equal(page.marks![0].run, run.id);
  const [entry] = listHistory(world, "Kafka");
  assert.equal(entry.actor, "alfred");
  assert.equal(entry.run, run.id);
});

test("under a heading it goes at the end of that part; after the cursor's block, after its whole list", async (t) => {
  const { running, tool, text, library, world } = await setup(t);
  const run = running("ask-1");
  assert.match(await tool(run.id, { text: "- lag is per partition", under: "Consumers" }), /under "Consumers"/);
  assert.match(text("Kafka"), /- offsets per partition\n\n- lag is per partition\n\n## Brokers/);
  // The button under an answer, with the cursor in the first list item: after the list, before the next heading.
  const item = readBlocks(text("Kafka")).find((block) => block.kind === "item")!;
  const answer = putIntoPage(world, library, { page: "Kafka", text: "Rebalancing moves partitions.", how: "append", after: blockPrint(item), from: { conversation: run.conversationId, run: run.id } });
  assert.ok(answer.ok);
  assert.match(text("Kafka"), /- lag is per partition\n\nRebalancing moves partitions.\n\n## Brokers/);
});

test("merged into the page's parts: the user's lines may move but never change; one dropped or changed is refused", async (t) => {
  const { running, tool, text } = await setup(t);
  const run = running("ask-1");
  const merged = KAFKA.replace("- offsets per partition\n", "- offsets per partition\n- a rebalance pauses the group\n");
  assert.match(await tool(run.id, { how: "merge", text: merged }), /Put into/);
  assert.equal(text("Kafka"), merged);
  const before = text("Kafka");
  // Their line reworded: refused, nothing written, and the answer names the line.
  const reworded = await tool(run.id, { how: "merge", text: before.replace("Three of them.", "Three brokers.") });
  assert.match(reworded, /^Not written: it would drop or change the user's own words \("Three of them\."\)/);
  assert.equal(text("Kafka"), before);
  // Zirma's own line from before may be rewritten in a later write.
  assert.match(await tool(run.id, { how: "merge", text: before.replace("a rebalance pauses the group", "a rebalance pauses the whole group") }), /Put into/);
});

test("the same block twice in a row is refused; only the page open can be written; Zirma's own pages never", async (t) => {
  const { running, tool, text } = await setup(t);
  const run = running("ask-1");
  assert.match(await tool(run.id, { text: "Three of them.\n\nThree of them." }), /^Not written: it puts the same thing twice in a row/);
  assert.match(await tool(run.id, { page: "Other", text: "More." }), /^Not written: only the page the user has open/);
  assert.equal(text("Other"), "Something else.\n");
  assert.match(await tool(run.id, { page: "zirma_notes/About", text: "More." }), /^Not written: that is one of your own pages/);
  // Asked with no page open: it has to be named, and then that page can be written.
  const elsewhere = running("ask-2", null);
  assert.match(await tool(elsewhere.id, { text: "More." }), /No page is open/);
  assert.match(await tool(elsewhere.id, { page: "[[Other]]", text: "More." }), /Put into \[\[Other\]\]/);
});

test("the button's write names the answer it came from, and taking it back leaves the page as it was", async (t) => {
  const { world, library, running, op, text, detail } = await setup(t);
  const run = running("ask-1");
  const answer = op({ id: "Kafka", text: "From the answer.", from: { conversation: run.conversationId, run: run.id } }) as { ok: true; entry: string };
  assert.ok(answer.ok);
  assert.equal(detail("Kafka").marks![0].conversation, run.conversationId);
  assert.ok(flipHistory(world, library, answer.entry, false).ok);
  assert.equal(text("Kafka"), KAFKA);
});

test("with no cursor, an answer goes under the part its question named, else at the end", async (t) => {
  const { running, op, text } = await setup(t);
  const run = running("ask-1");
  const from = { conversation: run.conversationId, run: run.id };
  assert.ok((op({ id: "Kafka", text: "Followers copy the leader.", near: "How do brokers stay in sync?", from }) as { ok: boolean }).ok);
  assert.match(text("Kafka"), /Three of them\.\n\nFollowers copy the leader\.\n$/);
  assert.ok((op({ id: "Kafka", text: "A group shares the work.", near: "What do consumers do?", from }) as { ok: boolean }).ok);
  assert.match(text("Kafka"), /- offsets per partition\n\nA group shares the work\.\n\n## Brokers/);
  assert.ok((op({ id: "Kafka", text: "Unrelated.", near: "Something else entirely", from }) as { ok: boolean }).ok);
  assert.match(text("Kafka"), /Followers copy the leader\.\n\nUnrelated\.\n$/);
});

test("a conversation put in a note from the Chats page goes at the end as the user's own line, with no mark of Zirma's", async (t) => {
  const { world, append, text, detail } = await setup(t);
  const line = "[年会去哪](zirma://chat/c_123)";
  const answer = append({ id: "Kafka", text: line });
  assert.ok(answer.ok && answer.added === 1);
  assert.equal(text("Kafka"), `${KAFKA}\n${line}\n`);
  assert.deepEqual(detail("Kafka")?.marks ?? [], [], "not marked as Zirma's");
  const [last] = listHistory(world, "Kafka");
  assert.equal(last.actor, "user");
  assert.equal(last.summary, "chat.put");
  assert.deepEqual(append({ id: "Missing", text: line }), { ok: false, reason: "not_found" });
});
