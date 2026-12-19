/** Zirma brings things to a page (docs/design/notes-links-chats.md §5): what it found is laid out as a quiet proposal
 * of `note.bring` steps for the user to tick; what they keep goes in after their cursor, in the order found, marked as
 * Zirma's and able to be taken back; what they untick, or turn down as a whole, is never laid out on that page again;
 * things already on the page, said twice or not what they claim to be are left out by code; a thing named goes
 * straight in after the cursor with note_put. The library is a temporary folder of made-up pages; no model. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acceptProposal, CORE_MIGRATIONS, declineProposal, listOpenProposals, openWorld, submitRun, withCoreContext, type World } from "@zirma/core";
import { applyStep, runTools, type ModuleServices } from "@zirma/module-kit";
import { createNotesModule } from "../src/index.ts";
import { appliedEntries, pageDetail } from "../src/domain.ts";
import { addressOfLine, offerKey } from "../src/offer.ts";
import { blockPrint, readBlocks } from "../src/markdown/index.ts";

const PAGE = "# Indexes\n\nB-trees keep keys in order.\n\nHash indexes do not.\n";

async function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "zirma-offer-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const module = createNotesModule({ defaultRoot: root });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  t.after(() => world.close());
  const { library, id: libraryId } = module.library(world);
  writeFileSync(join(root, "Indexes.md"), PAGE);
  writeFileSync(join(root, "Postgres.md"), "Uses B-trees.\n");
  writeFileSync(join(root, "Already.md"), "Here.\n");
  await module.sync!.run(world, {} as ModuleServices, new AbortController().signal);
  // An earlier conversation of the user's, to be brought as a card.
  const earlier = submitRun(world, { requestId: "old", goal: "Which index for range queries?", profile: "assistant" }).run;
  /** A turn asked on the page `open` with the cursor in the block `at`, running, as the home node leases it. */
  const running = (requestId: string, open: string | null = "Indexes", at?: string) => {
    const run = submitRun(world, { requestId, goal: "x", profile: "assistant", context: { view: "note.list", ...(open ? { open: { id: open, ...(at ? { at } : {}) } } : {}) } }).run;
    world.db.prepare("UPDATE core_runs SET state = 'running', lease_owner = 'test', lease_until = ? WHERE id = ?").run(new Date(Date.now() + 60_000).toISOString(), run.id);
    return run;
  };
  const tool = (name: string, run: string, params: Record<string, unknown>) =>
    withCoreContext({ actor: "alfred", run: { id: run, owner: "test" } }, async () => String(await runTools(world, [module]).find((one) => one.name === name)!.execute(params, new AbortController().signal)));
  const accept = (id: string, drop?: number[]) => withCoreContext({ actor: "user" }, () => acceptProposal(world, id, (step) => { applyStep(world, [module], step); }, { drop }));
  const text = (id: string) => library.read(id)!.text;
  const print = (line: string) => blockPrint(readBlocks(line)[0])!;
  return { world, library, libraryId, running, tool, accept, text, print, chat: `zirma://chat/${earlier.conversationId}` };
}

test("a broad ask lays things out for the user to tick: the page is not written until they say yes", async (t) => {
  const { world, running, tool, text, print, chat } = await setup(t);
  const run = running("ask-1", "Indexes", print("B-trees keep keys in order."));
  const said = await tool("note_offer", run.id, { items: [
    { address: "https://example.com/btree", title: "B-tree visualised", why: "同一个结构" },
    { address: chat, title: "whatever the model said", why: "你问过范围查询" },
    { address: "[[Postgres]]", why: "用的就是 B 树" },
  ] });
  assert.match(said, /^Laid out 3 for the user on \[\[Indexes\]\], each ticked: link "B-tree visualised", chat "Which index for range queries\?", note "Postgres"/);
  assert.equal(text("Indexes"), PAGE, "nothing is written yet");

  const [offer] = listOpenProposals(world);
  assert.equal(offer.quiet, true, "it waits on the page, not among what waits for the user");
  assert.equal(offer.title, "Zirma found");
  assert.deepEqual(offer.steps.map((step) => step.op), ["note.bring", "note.bring", "note.bring"]);
  assert.deepEqual(offer.steps.map((step) => step.preview), ["B-tree visualised", "Which index for range queries?", "Postgres"]);
  assert.deepEqual(offer.steps.map((step) => step.detail), ["同一个结构", "你问过范围查询", "用的就是 B 树"]);
  // Each line names its thing as it goes in: an address alone, a conversation's card, a page.
  const lines = offer.steps.map((step) => (step.input as { text: string }).text);
  assert.deepEqual(lines, ["https://example.com/btree", `[Which index for range queries?](${chat})`, "[[Postgres]]"]);
  assert.deepEqual(lines.map(addressOfLine), ["https://example.com/btree", chat, "[[Postgres]]"]);
});

test("what is kept goes in after the cursor, in the order found, marked as Zirma's, and can be taken back", async (t) => {
  const { world, library, libraryId, running, tool, accept, text, print, chat } = await setup(t);
  const run = running("ask-1", "Indexes", print("B-trees keep keys in order."));
  await tool("note_offer", run.id, { items: [
    { address: "https://example.com/btree", why: "a" },
    { address: chat, why: "b" },
    { address: "[[Postgres]]", why: "c" },
  ] });
  const [offer] = listOpenProposals(world);
  // The middle one unticked: the third still goes after the first.
  const done = accept(offer.id, [1]);
  assert.equal(done.state, "executed");
  assert.equal(text("Indexes"), "# Indexes\n\nB-trees keep keys in order.\n\nhttps://example.com/btree\n\n[[Postgres]]\n\nHash indexes do not.\n");
  const marks = pageDetail(world, library, libraryId, "Indexes").marks!;
  assert.equal(marks.length, 2, "both lines are marked as Zirma's");
  assert.equal(marks[0].run, run.id, "and say which turn found them");
  // The page takes it back by the steps' marks, as it does a suggestion said yes to.
  const entries = appliedEntries(world, done.steps.filter((step) => !step.dropped).map((step) => (step.input as { mark: string }).mark));
  assert.equal(Object.values(entries).filter(Boolean).length, 2);
});

test("with no cursor they go at the end; a page not open, Zirma's own or missing is not brought anything", async (t) => {
  const { world, running, tool, accept, text } = await setup(t);
  const run = running("ask-1");
  await tool("note_offer", run.id, { items: [{ address: "https://example.com/a", why: "a" }, { address: "https://example.com/b", why: "b" }] });
  accept(listOpenProposals(world)[0].id);
  assert.equal(text("Indexes"), `${PAGE}\nhttps://example.com/a\n\nhttps://example.com/b\n`);

  assert.match(await tool("note_offer", run.id, { page: "Postgres", items: [{ address: "https://example.com/c", why: "c" }] }), /only the page the user has open/);
  const free = running("ask-2", null);
  assert.match(await tool("note_offer", free.id, { items: [{ address: "https://example.com/c", why: "c" }] }), /No page is open/);
  assert.match(await tool("note_offer", free.id, { page: "Nowhere", items: [{ address: "https://example.com/c", why: "c" }] }), /there is no page \[\[Nowhere\]\]/);
});

test("left out by code: already on the page, said twice, the page itself, no such page or conversation, not an address", async (t) => {
  const { world, running, tool, chat } = await setup(t);
  const run = running("ask-1");
  // A link the page already has.
  await tool("note_put", run.id, { text: "See https://example.com/have." });
  const said = await tool("note_offer", run.id, { items: [
    { address: "https://EXAMPLE.com/have/", why: "on the page already" },
    { address: chat, why: "first" },
    { address: chat, why: "twice" },
    { address: "[[Indexes]]", why: "itself" },
    { address: "[[Nowhere]]", why: "missing" },
    { address: "zirma://chat/nope", why: "missing" },
    { address: "mailto:someone@example.com", why: "not a thing" },
  ] });
  assert.match(said, /^Laid out 1 /);
  assert.match(said, /https:\/\/EXAMPLE\.com\/have\/ \(already on the page\)/);
  assert.match(said, /\(said twice\)/);
  assert.match(said, /\[\[Indexes\]\] \(the page itself\)/);
  assert.match(said, /\[\[Nowhere\]\] \(no such page\)/);
  assert.match(said, /zirma:\/\/chat\/nope \(no such conversation of the user's\)/);
  assert.match(said, /mailto:someone@example\.com \(not a web address, a conversation or a page\)/);
  assert.equal(listOpenProposals(world).length, 1);

  // Nothing left: no card, and the model is told to say it found nothing.
  const none = await tool("note_offer", run.id, { items: [{ address: "[[Nowhere]]", why: "x" }] });
  assert.match(none, /^Nothing to lay out\./);
  assert.match(none, /没找到合适的/);
});

test("what the user unticked, or turned down as a whole, is never laid out on that page again; a newer offer replaces a waiting one", async (t) => {
  const { world, running, tool, accept } = await setup(t);
  const run = running("ask-1");
  await tool("note_offer", run.id, { items: [{ address: "https://example.com/keep", why: "a" }, { address: "https://example.com/no", why: "b" }] });
  accept(listOpenProposals(world)[0].id, [1]);
  await tool("note_offer", run.id, { items: [{ address: "https://example.com/declined", why: "c" }] });
  declineProposal(world, listOpenProposals(world)[0].id);

  const again = await tool("note_offer", run.id, { items: [
    { address: "https://example.com/no", why: "again" },
    { address: "https://example.com/declined", why: "again" },
    { address: "https://example.com/new", why: "new" },
  ] });
  assert.match(again, /^Laid out 1 /);
  assert.match(again, /https:\/\/example\.com\/no \(the user turned it down for this page before\)/);
  assert.match(again, /https:\/\/example\.com\/declined \(the user turned it down for this page before\)/);

  // Asked again before deciding: the newer offer takes the waiting one's place.
  await tool("note_offer", run.id, { items: [{ address: "https://example.com/newer", why: "newer" }] });
  const open = listOpenProposals(world);
  assert.equal(open.length, 1);
  assert.equal((open[0].steps[0].input as { text: string }).text, "https://example.com/newer");

  // Another page keeps its own: what was turned down here may still be offered there.
  const there = running("ask-2", "Postgres");
  assert.match(await tool("note_offer", there.id, { items: [{ address: "https://example.com/no", why: "fits here" }] }), /^Laid out 1 /);
  assert.notEqual(offerKey("Indexes"), offerKey("Postgres"));
});

test("a thing named goes straight in after the cursor with note_put", async (t) => {
  const { running, tool, text, print } = await setup(t);
  const run = running("ask-1", "Indexes", print("B-trees keep keys in order."));
  assert.match(await tool("note_put", run.id, { text: "https://example.com/btree" }), /Put into \[\[Indexes\]\] after the line their cursor is on: 1 block/);
  assert.equal(text("Indexes"), "# Indexes\n\nB-trees keep keys in order.\n\nhttps://example.com/btree\n\nHash indexes do not.\n");
  // Under a heading named, the heading wins over the cursor.
  const other = running("ask-2", "Indexes", print("B-trees keep keys in order."));
  await tool("note_put", other.id, { text: "Under the title.", under: "Indexes" });
  assert.ok(text("Indexes").endsWith("Hash indexes do not.\n\nUnder the title.\n"));
});
