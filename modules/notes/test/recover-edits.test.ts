/** An accepted proposal is one change, even if the process goes away between two page writes. These children
 * use a private on-disk world and leave without running any JS rollback or closing the database. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs, { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { type ProposalStep, acceptProposal, CORE_MIGRATIONS, getProposal, listOpenProposals, openProposal, openWorld, submitRun } from "@zirma/core";
import { applyStep } from "@zirma/module-kit";
import { createNotesModule, indexLibrary, listHistory } from "../src/index.ts";
import { searchPages } from "../src/search.ts";

const pages = ["A", "B"];
const steps = pages.map((id) => ({ op: "note.edit", preview: id, input: { id, find: "Friday", replace: "Monday", mark: id } }));

function open(root: string) {
  const notes = createNotesModule({ defaultRoot: join(root, "Notes") });
  const world = openWorld(join(root, "world.sqlite"), [...CORE_MIGRATIONS, ...notes.migrations]);
  const { library } = notes.library(world);
  const accept = (id: string) => acceptProposal(world, id, (step) => applyStep(world, [notes], step));
  const files = () => pages.map((id) => library.read(id)?.text);
  const hits = (word: string) => searchPages(world, word).map((hit) => hit.id).sort();
  const history = () => pages.map((id) => listHistory(world, id).length);
  return { notes, world, library, accept, files, hits, history };
}

if (process.argv[2] === "--interrupt") {
  const [root, when] = process.argv.slice(3);
  const { notes, world, library } = open(root);
  indexLibrary(world, library);
  const plan: ProposalStep[] = [...steps];
  if (when === "mixed") {
    const conversation = submitRun(world, { requestId: "source", profile: "assistant", goal: "Bring a line" }).run.conversationId;
    plan.unshift({ op: "note.bring", preview: "More", input: { id: "A", text: "More", after: [], mark: "extra", from: { conversation } } });
  }
  const proposal = openProposal(world, { title: "Reschedule both", summary: "", steps: plan });
  writeFileSync(join(root, "proposal"), proposal.id);
  if (when === "swap") {
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      rename(from, to);
      if (from === library.file("A")) process.exit(42);
    };
    syncBuiltinESMExports();
  }
  if (when === "committed") world.onCommit(() => process.exit(42));
  let count = 0;
  acceptProposal(world, proposal.id, (step) => {
    applyStep(world, [notes], step);
    count++;
    if (when === "first" && count === 1) process.exit(42);
    if ((when === "both" || when === "mixed") && count === plan.length) process.exit(42);
  });
  throw new Error("Did not reach the requested interruption");
}

function interrupt(t: TestContext, when: string) {
  const root = mkdtempSync(join(tmpdir(), "zirma-recover-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const folder = join(root, "Notes");
  mkdirSync(folder);
  for (const page of pages) writeFileSync(join(folder, page + ".md"), "Friday\n");
  const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--interrupt", root, when], { encoding: "utf8", timeout: 15_000 });
  assert.equal(child.status, 42, child.stderr + child.stdout);
  return { root, folder, id: fs.readFileSync(join(root, "proposal"), "utf8") };
}

function noPending(root: string) {
  const pending = join(root, "world.sqlite.note-writes");
  assert.deepEqual(fs.existsSync(pending) ? readdirSync(pending) : [], []);
  assert.deepEqual(readdirSync(join(root, "Notes"), { recursive: true }).filter((name) => String(name).includes(".zirma-")), []);
}

const originals = (folder: string) => readdirSync(folder).filter((name) => name.endsWith(".zirma-original"))
  .map((name) => fs.readFileSync(join(folder, name), "utf8"));

/** The records the interrupted process left, in the order it wrote them. */
const records = (root: string) => {
  const dir = join(root, "world.sqlite.note-writes");
  return readdirSync(dir).sort().map((name) => join(dir, name));
};

/** As if the database was put back from a copy older than the proposal. */
function forget(root: string) {
  for (const path of records(root)) writeFileSync(path, JSON.stringify({ ...JSON.parse(fs.readFileSync(path, "utf8")), proposal: "gone" }));
}

for (const when of ["swap", "first", "both"]) {
  test("an uncommitted proposal rolls back on reopen and can be accepted once: " + when, (t) => {
    const { root, id } = interrupt(t, when);
    const { world, files, history, hits, accept } = open(root);
    t.after(() => world.close());
    assert.deepEqual(files(), ["Friday\n", "Friday\n"]);
    assert.deepEqual(history(), [0, 0]);
    assert.deepEqual(hits("Friday"), pages);
    assert.deepEqual(hits("Monday"), []);
    assert.equal(listOpenProposals(world)[0]?.id, id);
    assert.equal(accept(id).state, "executed");
    assert.deepEqual(files(), ["Monday\n", "Monday\n"]);
    assert.deepEqual(history(), [1, 1]);
    assert.deepEqual(hits("Monday"), pages);
    noPending(root);
  });
}

test("after the database commit a restart only cleans up, including on a second restart", (t) => {
  const { root, id } = interrupt(t, "committed");
  for (let i = 0; i < 2; i++) {
    const { world, files, history, hits } = open(root);
    try {
      assert.equal(getProposal(world, id).state, "executed");
      assert.deepEqual(files(), ["Monday\n", "Monday\n"]);
      assert.deepEqual(history(), [1, 1]);
      assert.deepEqual(hits("Monday"), pages);
      noPending(root);
    } finally { world.close(); }
  }
});

test("recovery keeps an edit from another app, restores the other page and refreshes search", (t) => {
  const { root, folder } = interrupt(t, "both");
  writeFileSync(join(folder, "A.md"), "Wednesday\n");
  const { world, files, hits, history } = open(root);
  t.after(() => world.close());
  assert.deepEqual(files(), ["Wednesday\n", "Friday\n"]);
  const backups = readdirSync(folder).filter((name) => name.endsWith(".zirma-original"));
  assert.equal(backups.length, 1);
  assert.equal(fs.readFileSync(join(folder, backups[0]), "utf8"), "Friday\n");
  assert.deepEqual(hits("Wednesday"), ["A"]);
  assert.deepEqual(hits("Friday"), ["B"]);
  assert.deepEqual(history(), [0, 0]);
});

test("a line brought to a page and an edit to that page are undone in reverse order", (t) => {
  const { root, folder } = interrupt(t, "mixed");
  assert.match(fs.readFileSync(join(folder, "A.md"), "utf8"), /More/);
  const { world, files, history } = open(root);
  t.after(() => world.close());
  assert.deepEqual(files(), ["Friday\n", "Friday\n"]);
  assert.deepEqual(history(), [0, 0]);
  noPending(root);
});

test("recovery respects a deletion made after the write", (t) => {
  const { root, folder } = interrupt(t, "both");
  fs.unlinkSync(join(folder, "A.md"));
  const { world, files, hits } = open(root);
  t.after(() => world.close());
  assert.deepEqual(files(), [undefined, "Friday\n"]);
  assert.deepEqual(hits("Friday"), ["B"]);
});

test("a later error in the outer transaction restores both pages immediately", (t) => {
  const { root, id } = interrupt(t, "first");
  const { world, files, accept, hits, history } = open(root);
  t.after(() => world.close());
  assert.throws(() => world.tx(() => {
    assert.equal(accept(id).state, "executed");
    assert.deepEqual(files(), ["Monday\n", "Monday\n"]);
    throw new Error("outer failure");
  }), /outer failure/);
  assert.deepEqual(files(), ["Friday\n", "Friday\n"]);
  assert.deepEqual(hits("Friday"), pages);
  assert.deepEqual(history(), [0, 0]);
  noPending(root);
});

test("a record whose proposal the database does not have leaves the pages and their earlier versions, and the notes open", (t) => {
  const { root, folder } = interrupt(t, "both");
  forget(root);
  for (let i = 0; i < 2; i++) {
    const { world, files, hits } = open(root);
    try {
      assert.deepEqual(files(), ["Monday\n", "Monday\n"]);
      assert.deepEqual(hits("Monday"), pages);
      assert.deepEqual(originals(folder), ["Friday\n", "Friday\n"]);
      // Set aside, so a later start does not take them for its own.
      assert.deepEqual(records(root).map((path) => path.endsWith(".json.kept")), [true, true]);
    } finally { world.close(); }
  }
});

test("a page caught between its two renames comes back, whatever the database says", (t) => {
  const { root } = interrupt(t, "swap");
  forget(root);
  const { world, files } = open(root);
  t.after(() => world.close());
  assert.deepEqual(files(), ["Friday\n", "Friday\n"]);
  noPending(root);
});

for (const what of ["cut short", "missing its page"]) {
  test("a record that cannot be read does not keep the notes or the other pages from coming back: " + what, (t) => {
    const { root, folder } = interrupt(t, "both");
    writeFileSync(records(root)[1], what === "cut short" ? "{" : JSON.stringify({ root: fs.realpathSync(folder), proposal: "x" }));
    for (let i = 0; i < 2; i++) {
      const { world, files } = open(root);
      try {
        assert.deepEqual(files(), ["Friday\n", "Monday\n"]);
        assert.deepEqual(originals(folder), ["Friday\n"]);
        assert.equal(records(root).length, 1);
      } finally { world.close(); }
    }
  });
}

test("pages that cannot be put back now are put back at the next start, the last write first", (t) => {
  const { root, folder } = interrupt(t, "mixed");
  const left = pages.map((id) => fs.readFileSync(join(folder, id + ".md"), "utf8"));
  chmodSync(folder, 0o500);
  try {
    const { world, files } = open(root);
    try { assert.deepEqual(files(), left); } finally { world.close(); }
  } finally { chmodSync(folder, 0o700); }
  const { world, files } = open(root);
  t.after(() => world.close());
  assert.deepEqual(files(), ["Friday\n", "Friday\n"]);
  noPending(root);
});
