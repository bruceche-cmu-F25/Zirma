/** Zirma brings things to a page (docs/design/notes-links-chats.md §5): what it found is laid out as a quiet proposal
 * of `note.bring` steps for the user to tick; what they keep goes in after their cursor, in the order found, marked as
 * Zirma's and able to be taken back; what they untick, or turn down as a whole, is never laid out on that page again;
 * things already on the page, said twice or not what they claim to be are left out by code; a thing named goes
 * straight in after the cursor with note_put. The yes is one change: one save of the file and one entry in its
 * history, or neither, whatever fails and when; each test of it reads the file, the history and the proposal
 * together. The library is a temporary folder of made-up pages; no model. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acceptProposal, addProject, claimNextRun, CORE_MIGRATIONS, declineProposal, finishRun, getProposal, listOpenProposals, openProposal, openWorld, startSession, submitRun, trustProject, withCoreContext, type ProposalStep, type World } from "@zirma/core";
import { applyStep, runTools, type ModuleServices } from "@zirma/module-kit";
import { chatOfLine } from "@zirma/protocol";
import { createNotesModule, Library } from "../src/index.ts";
import { pageDetail } from "../src/page-index.ts";
import { appliedEntries, flipHistory } from "../src/history.ts";
import { addressOfLine, offerKey, type BringInput } from "../src/offer.ts";
import { blockPrint, readBlocks } from "../src/markdown/index.ts";

const PAGE = "# Indexes\n\nB-trees keep keys in order.\n\nHash indexes do not.\n";

/** A conversation the user had before: its one turn taken up and ended, as the executor does it. */
function talked(world: World, requestId: string, goal: string) {
  const run = submitRun(world, { requestId, goal, profile: "assistant" }).run;
  assert.equal(claimNextRun(world, "test")?.id, run.id, "the executor takes up this run");
  finishRun(world, run.id, "test", { status: "completed" });
  return run;
}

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
  const earlier = talked(world, "old", "Which index for range queries?");
  /** A turn asked on the page `open` with the cursor in the block `at`, running, as the home node leases it. */
  const running = (requestId: string, open: string | null = "Indexes", at?: string) => {
    const run = submitRun(world, { requestId, goal: "x", profile: "assistant", context: { view: "note.list", ...(open ? { open: { id: open, ...(at ? { at } : {}) } } : {}) } }).run;
    assert.equal(claimNextRun(world, "test")?.id, run.id, "the executor takes up this run");
    return run;
  };
  const tool = (name: string, run: string, params: Record<string, unknown>) =>
    withCoreContext({ actor: "alfred", run: { id: run, owner: "test" } }, async () => String(await runTools(world, [module]).find((one) => one.name === name)!.execute(params, new AbortController().signal)));
  const accept = (id: string, drop?: number[]) => withCoreContext({ actor: "user" }, () => acceptProposal(world, id, (step) => { applyStep(world, [module], step); }, { drop }));
  const text = (id: string) => library.read(id)!.text;
  const print = (line: string) => blockPrint(readBlocks(line)[0])!;
  /** The page's history, oldest first: what each entry wrote, and the proposal steps it carried out. */
  const history = (id: string) => world.db.prepare("SELECT id, actor, before, after, extra, undone FROM note_history WHERE page = ? ORDER BY rowid").all(id)
    .map((row) => ({ id: row.id as string, actor: row.actor as string, before: row.before as string, after: row.after as string, undone: row.undone === 1, marks: (JSON.parse((row.extra as string | null) ?? "{}") as { proposals?: string[] }).proposals ?? [] }));
  const marksOf = (steps: readonly ProposalStep[]) => steps.map((step) => (step.input as BringInput).mark);
  /** Two links laid out for [[Indexes]], the cursor on its first line: the offer still waiting. */
  let asks = 0;
  const offered = async (addresses: readonly string[] = [A, B]) => {
    const run = running(`offered-${++asks}`, "Indexes", print("B-trees keep keys in order."));
    await tool("note_offer", run.id, { items: addresses.map((address) => ({ address, why: "related" })) });
    return listOpenProposals(world).at(-1)!;
  };
  return { world, library, libraryId, module, root, running, tool, accept, text, print, history, marksOf, offered, chat: `zirma://chat/${earlier.conversationId}` };
}

const A = "https://example.org/a", B = "https://example.org/b";
/** The page with these lines after its first, where the cursor was. */
const withLines = (...lines: string[]) => `# Indexes\n\nB-trees keep keys in order.\n\n${lines.map((line) => `${line}\n\n`).join("")}Hash indexes do not.\n`;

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
  const { world, library, libraryId, running, tool, accept, text, print, history, marksOf, chat } = await setup(t);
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
  assert.equal(done.outcome?.receipts?.length, 1, "one change to the page, whatever the number of lines");
  assert.equal(text("Indexes"), "# Indexes\n\nB-trees keep keys in order.\n\nhttps://example.com/btree\n\n[[Postgres]]\n\nHash indexes do not.\n");
  const marks = pageDetail(world, library, libraryId, "Indexes").marks!;
  assert.equal(marks.length, 2, "both lines are marked as Zirma's");
  assert.equal(marks[0].run, run.id, "and say which turn found them");
  // One entry in the page's history, under the marks of the two steps that ran; the one left out has none.
  const [kept1, dropped, kept2] = marksOf(done.steps);
  const written = history("Indexes");
  assert.equal(written.length, 1);
  assert.deepEqual(written[0].marks, [kept1, kept2]);
  assert.equal(written[0].before, PAGE);
  // The page takes it back by the steps' marks, as it does a suggestion said yes to: both give that one entry.
  assert.deepEqual(appliedEntries(world, [kept1, dropped, kept2]), { [kept1]: written[0].id, [dropped]: null, [kept2]: written[0].id });
  // Taken back, the page is as it was, and nothing on it is marked as Zirma's.
  assert.deepEqual(flipHistory(world, library, written[0].id), { ok: true });
  assert.equal(text("Indexes"), PAGE);
  assert.equal(pageDetail(world, library, libraryId, "Indexes").marks?.length ?? 0, 0);
  assert.equal(history("Indexes")[0].undone, true);
});

test("a thing the page came to name while the offer waited is left out of the write, not a failure", async (t) => {
  const { library, accept, text, history, marksOf, offered } = await setup(t);
  const offer = await offered();
  // Before the yes, another writer puts B on the page, where it would have gone.
  const meanwhile = withLines(B);
  writeFileSync(library.file("Indexes"), meanwhile);
  const done = accept(offer.id);
  assert.equal(done.state, "executed");
  assert.equal(done.outcome?.error, undefined);
  assert.equal(text("Indexes"), withLines(A, B), "A goes in after the cursor's line; B is there once");
  const written = history("Indexes");
  assert.equal(written.length, 1);
  assert.deepEqual([written[0].before, written[0].after], [meanwhile, withLines(A, B)]);
  assert.deepEqual(written[0].marks, [marksOf(done.steps)[0]], "the entry is A's alone: B was not this yes's doing");
});

test("when every thing is already on the page, the yes writes nothing and is carried out all the same", async (t) => {
  const { world, library, accept, text, history, marksOf, offered } = await setup(t);
  const offer = await offered();
  const meanwhile = `${PAGE}\nSee ${A} and ${B}.\n`;
  writeFileSync(library.file("Indexes"), meanwhile);
  const done = accept(offer.id);
  assert.equal(done.state, "executed");
  assert.deepEqual(done.outcome?.receipts, [], "nothing was written, and the receipts say so");
  assert.equal(text("Indexes"), meanwhile);
  assert.deepEqual(history("Indexes"), []);
  assert.deepEqual(Object.values(appliedEntries(world, marksOf(done.steps))), [null, null]);
});

test("a line that cannot go in fails the yes as a whole: the file keeps none of the lines before it", async (t) => {
  const { world, running, accept, text, print, history } = await setup(t);
  const run = running("ask-1", "Indexes", print("B-trees keep keys in order."));
  const from = { conversation: run.conversationId, run: run.id };
  // The second line says again what the page says next: put after the first, it would stand there twice in a row.
  const offer = openProposal(world, { title: "Zirma found", summary: "Indexes", notice: false, steps: [
    { op: "note.bring", input: { id: "Indexes", text: "A line of Zirma's.", after: [print("B-trees keep keys in order.")], from, mark: "m1" } satisfies BringInput, preview: "one" },
    { op: "note.bring", input: { id: "Indexes", text: "Hash indexes do not.", after: [print("A line of Zirma's."), print("B-trees keep keys in order.")], from, mark: "m2" } satisfies BringInput, preview: "two" },
  ] });
  const done = accept(offer.id);
  assert.equal(done.state, "failed");
  assert.equal(done.outcome?.error, "Not brought: repeated");
  assert.equal(text("Indexes"), PAGE, "the first line did not go in either");
  assert.deepEqual(history("Indexes"), []);
});

test("another app writes the page in the instant of the save: its version stays, nothing of the offer is written", async (t) => {
  const { root, accept, text, history, offered } = await setup(t);
  const offer = await offered();
  const theirs = `${PAGE}\nTyped in another app.\n`;
  Library.prototype.beforeSwap = () => writeFileSync(join(root, "Indexes.md"), theirs);
  let done: ReturnType<typeof accept>;
  try { done = accept(offer.id); } finally { delete Library.prototype.beforeSwap; }
  // The page changed under it: stale, as if seen before anything ran (refusals.md R5).
  assert.equal(done.state, "stale");
  assert.deepEqual(done.outcome, { error: "Not brought: changed", code: "changed" });
  assert.equal(text("Indexes"), theirs, "the other app's words are on the page, none of the offer's");
  assert.deepEqual(history("Indexes"), []);
  // Asked again, the same things can be laid out and go in: a yes that went stale was not a no.
  const again = await offered();
  assert.equal(accept(again.id).state, "executed");
  assert.equal(text("Indexes"), `${withLines(A, B)}\nTyped in another app.\n`);
  assert.equal(history("Indexes").length, 1);
});

test("lines brought and changes made in one yes go in together: one write per page and kind, all or nothing", async (t) => {
  const { world, accept, text, history, marksOf, offered } = await setup(t);
  const offer = await offered();
  const edit = (id: string, find: string, replace: string, mark: string): ProposalStep => ({ op: "note.edit", preview: id, input: { id, find, replace, mark } });
  const writes: string[] = [];
  const yes = (steps: ProposalStep[]) => {
    Library.prototype.beforeSwap = (page) => writes.push(page);
    try { return accept(openProposal(world, { title: "Bring and change", summary: "", steps }).id); } finally { delete Library.prototype.beforeSwap; }
  };
  // A change that no longer fits fails the yes: the lines already brought to Indexes go back with it.
  assert.equal(yes([...offer.steps, edit("Postgres", "Not on the page.", "x", "e0")]).state, "failed");
  assert.equal(text("Indexes"), PAGE);
  assert.equal(text("Postgres"), "Uses B-trees.\n");
  assert.deepEqual(history("Indexes"), []);

  writes.length = 0;
  const done = yes([...offer.steps, edit("Postgres", "Uses B-trees.", "Uses B-trees and GIN.", "e1"), edit("Indexes", "Hash indexes do not.", "Hash indexes keep no order.", "e2")]);
  assert.equal(done.state, "executed");
  assert.deepEqual(writes, ["Indexes", "Postgres", "Indexes"], "the lines in one write, then each page's changes in one");
  assert.equal(text("Indexes"), withLines(A, B).replace("Hash indexes do not.", "Hash indexes keep no order."));
  assert.equal(text("Postgres"), "Uses B-trees and GIN.\n");
  const [brought, changed] = history("Indexes");
  assert.deepEqual(brought.marks, marksOf(offer.steps), "the lines are one entry, under every step they carried out");
  assert.equal(changed.after, text("Indexes"));
  assert.equal(history("Postgres").length, 1);
});

test("the file is written but its history cannot be kept: the file goes back to what it was", async (t) => {
  const { world, module, accept, text, history, offered } = await setup(t);
  const apply = (step: ProposalStep) => { applyStep(world, [module], step); };

  // The history itself refuses the entry.
  world.db.exec("CREATE TRIGGER history_full BEFORE INSERT ON note_history BEGIN SELECT RAISE(ABORT, 'history is full'); END");
  const first = await offered();
  const refused = accept(first.id);
  assert.equal(refused.state, "failed");
  assert.match(refused.outcome?.error ?? "", /history is full/);
  assert.equal(text("Indexes"), PAGE);
  world.db.exec("DROP TRIGGER history_full");
  assert.deepEqual(history("Indexes"), []);

  // A later step of the same yes fails, after both lines were written and recorded.
  const second = await offered();
  const last = second.steps.at(-1)!.input as BringInput;
  const failed = withCoreContext({ actor: "user" }, () => acceptProposal(world, second.id, (step) => {
    apply(step);
    if ((step.input as BringInput).mark === last.mark) throw new Error("a later step failed");
  }));
  assert.equal(failed.state, "failed");
  assert.equal(text("Indexes"), PAGE);
  assert.deepEqual(history("Indexes"), []);

  // The whole yes is rolled back from outside, after it was carried out: the proposal waits again, the page is as it was.
  const third = await offered();
  assert.throws(() => world.tx(() => {
    assert.equal(accept(third.id).state, "executed");
    assert.equal(text("Indexes"), withLines(A, B), "written while the transaction is open");
    throw new Error("the transaction around the yes failed");
  }), /around the yes failed/);
  assert.equal(getProposal(world, third.id).state, "open");
  assert.equal(text("Indexes"), PAGE);
  assert.deepEqual(history("Indexes"), []);
  // And said yes to again, it goes in.
  assert.equal(accept(third.id).state, "executed");
  assert.equal(text("Indexes"), withLines(A, B));
  assert.equal(history("Indexes").length, 1);
});

test("a file changed again before a failed write could be taken out is never written over", async (t) => {
  const { world, library, accept, text, history, offered } = await setup(t);
  const offer = await offered();
  const newer = `${withLines(A, B)}\nTyped right after.\n`;
  assert.throws(() => world.tx(() => {
    accept(offer.id);
    // Another app saves the page, with the lines just brought in it, before the transaction fails.
    writeFileSync(library.file("Indexes"), newer);
    throw new Error("failed after the other app's save");
  }), /other app/);
  assert.equal(text("Indexes"), newer, "left as the other app saved it");
  assert.deepEqual(history("Indexes"), []);
  assert.equal(getProposal(world, offer.id).state, "open");
});

test("a conversation's line is written the way its readers read it, whatever its title holds", async (t) => {
  const { world, running, tool, accept, text, history } = await setup(t);
  const titles = ["C:\\", "a ] b [ c", "two\nlines \\] here"];
  const chats = titles.map((goal, index) => talked(world, `titled-${index}`, goal).conversationId);
  const run = running("ask-1");
  await tool("note_offer", run.id, { items: chats.map((id) => ({ address: `zirma://chat/${id}`, why: "related" })) });
  const [offer] = listOpenProposals(world);
  const lines = offer.steps.map((step) => (step.input as BringInput).text);
  assert.deepEqual(lines.map((line) => chatOfLine(line)), [
    { id: chats[0], title: "C:\\" }, { id: chats[1], title: "a ] b [ c" }, { id: chats[2], title: "two lines \\] here" },
  ], "every line reads back as its conversation and title");
  assert.deepEqual(lines.map(addressOfLine), chats.map((id) => `zirma://chat/${id}`));
  assert.equal(accept(offer.id).state, "executed");
  assert.equal(text("Indexes"), `${PAGE}\n${lines.join("\n\n")}\n`);
  assert.equal(history("Indexes").length, 1);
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
  assert.match(await tool("note_offer", free.id, { page: "[[Nowhere#Plan]]", items: [{ address: "https://example.com/c", why: "c" }] }), /there is no page \[\[Nowhere\]\]\./);
});

test("left out by code: already on the page, said twice, the page itself, no such page or conversation, not an address", async (t) => {
  const { world, running, tool, chat } = await setup(t);
  const run = running("ask-1");
  // A development session: found by the search, but not a thing a page holds.
  const folder = mkdtempSync(join(tmpdir(), "zirma-offer-project-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const session = startSession(world, { projectId: trustProject(world, addProject(world, { path: folder }).id).id, title: "Compare indexes" });
  // A link the page already has.
  await tool("note_put", run.id, { text: "See https://example.com/have." });
  const said = await tool("note_offer", run.id, { items: [
    { address: "https://EXAMPLE.com/have?utm_source=feed#top", why: "on the page already" },
    { address: chat, why: "first" },
    { address: chat, why: "twice" },
    { address: "[[Indexes]]", why: "itself" },
    { address: "[[Nowhere]]", why: "missing" },
    { address: "zirma://chat/nope", why: "missing" },
    { address: `zirma://chat/${session.id}`, why: "a session" },
    { address: "mailto:someone@example.com", why: "not a thing" },
  ] });
  assert.match(said, /^Laid out 1 /);
  assert.match(said, /https:\/\/EXAMPLE\.com\/have\?utm_source=feed#top \(already on the page\)/);
  assert.match(said, /\(said twice\)/);
  assert.match(said, /\[\[Indexes\]\] \(the page itself\)/);
  assert.match(said, /\[\[Nowhere\]\] \(no such page\)/);
  assert.match(said, /zirma:\/\/chat\/nope \(no such everyday conversation of the user's\)/);
  assert.ok(said.includes(`zirma://chat/${session.id} (no such everyday conversation of the user's)`));
  assert.match(said, /mailto:someone@example\.com \(not a web address, a conversation or a page\)/);
  assert.equal(listOpenProposals(world).length, 1);

  // Nothing left: no card, and the model is told to say it found nothing.
  const none = await tool("note_offer", run.id, { items: [{ address: "[[Nowhere]]", why: "x" }] });
  assert.match(none, /^Nothing to lay out\./);
  assert.match(none, /没找到合适的/);
});

test("a thing is on the page however the page writes it: a page by the page its link names, an address by the key its uses are counted by", async (t) => {
  const { world, module, root, running, tool } = await setup(t);
  mkdirSync(join(root, "Travel"));
  writeFileSync(join(root, "Travel", "Kyoto.md"), "Temples.\n");
  writeFileSync(join(root, "Indexes.md"), "# Indexes\n\nSee [[Kyoto]] and https://en.wikipedia.org/wiki/B_(tree).\n\nhttps://youtu.be/dQw4w9WgXcQ?si=shared\n");
  await module.sync!.run(world, {} as ModuleServices, new AbortController().signal);
  const said = await tool("note_offer", running("ask-1").id, { items: [
    { address: "[[Travel/Kyoto]]", why: "linked by its name alone" },
    { address: "https://en.wikipedia.org/wiki/B_(tree)", why: "a bracket in its address" },
    { address: "https://example.org/Docs", why: "one page" },
    { address: "https://example.org/docs", why: "another: a path keeps its case" },
    { address: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", why: "the video the page has by its short address" },
    { address: "Kyoto", why: "a page by its name alone" },
  ] });
  assert.match(said, /^Laid out 2 /);
  assert.match(said, /watch\?v=dQw4w9WgXcQ \(already on the page\)/);
  assert.match(said, /Kyoto \(already on the page\)/);
  assert.match(said, /\[\[Travel\/Kyoto\]\] \(already on the page\)/);
  assert.match(said, /B_\(tree\) \(already on the page\)/);
  assert.doesNotMatch(said, /said twice/);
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
