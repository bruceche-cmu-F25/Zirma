/** A proposal that renames a page and changes others is one change too, even if the process goes away in the middle
 * (recover-edits.test.ts has the pages' words alone). These children use a private on-disk world and leave without
 * running any JS rollback or closing the database. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs, { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { type ProposalStep, acceptProposal, CORE_MIGRATIONS, getProposal, listOpenProposals, openProposal, openWorld } from "@zirma/core";
import { applyStep } from "@zirma/module-kit";
import { createNotesModule, indexLibrary, listHistory } from "../src/index.ts";
import { ZIRMA_DIR } from "../src/library.ts";

const START = { Plan: "Friday\n", "Plan/Part": "Friday\n", Reader: "See [[Plan]].\n", Other: "Friday\n" };
type Pages = Record<string, string>;

const move = (id: string, to: { title?: string; parent?: string }): ProposalStep => ({ op: "note.move", preview: id, input: { id, ...to } });
const edit = (id: string): ProposalStep => ({ op: "note.edit", preview: id, input: { id, find: "Friday", replace: "Monday", mark: id } });

/** Each: what one yes does, and the pages after it. */
const PLANS = {
  "a rename, then another page": { steps: [move("Plan", { title: "Launch" }), edit("Other")],
    after: { Launch: "Friday\n", "Launch/Part": "Friday\n", Reader: "See [[Launch]].\n", Other: "Monday\n" } },
  "a page and the page under it, a rename, and the page under it again": { steps: [edit("Plan"), edit("Plan/Part"), move("Plan", { title: "Launch" }), { ...edit("Launch/Part"), input: { id: "Launch/Part", find: "Monday", replace: "Tuesday", mark: "again" } }],
    after: { Launch: "Monday\n", "Launch/Part": "Tuesday\n", Reader: "See [[Launch]].\n", Other: "Friday\n" } },
  "a move under another page": { steps: [edit("Plan/Part"), move("Plan", { parent: "Other" }), edit("Other/Plan")],
    after: { "Other/Plan": "Monday\n", "Other/Plan/Part": "Monday\n", Reader: "See [[Plan]].\n", Other: "Friday\n" } },
  "two renames": { steps: [move("Plan", { title: "Draft" }), edit("Draft/Part"), move("Draft", { title: "Launch" })],
    after: { Launch: "Friday\n", "Launch/Part": "Monday\n", Reader: "See [[Launch]].\n", Other: "Friday\n" } },
  "only the case of a name, then another page": { steps: [move("Plan", { title: "PLAN" }), edit("Other")],
    after: { PLAN: "Friday\n", "PLAN/Part": "Friday\n", Reader: "See [[PLAN]].\n", Other: "Monday\n" } },
} satisfies Record<string, { steps: ProposalStep[]; after: Pages }>;
type Plan = keyof typeof PLANS;

function open(root: string) {
  const notes = createNotesModule({ defaultRoot: join(root, "Notes") });
  const world = openWorld(join(root, "world.sqlite"), [...CORE_MIGRATIONS, ...notes.migrations]);
  const { library } = notes.library(world);
  const accept = (id: string) => acceptProposal(world, id, (step) => applyStep(world, [notes], step));
  return { notes, world, library, accept };
}

/** The pages in the folder by the names the disk has for them, with their words. */
function pages(root: string): Pages {
  const folder = join(root, "Notes");
  const names = readdirSync(folder, { recursive: true }).map(String).filter((name) => name.endsWith(".md") && !name.startsWith(".") && !name.startsWith(ZIRMA_DIR));
  return Object.fromEntries(names.sort().map((name) => [name.slice(0, -3), readFileSync(join(folder, name), "utf8")]));
}
const sorted = (all: Pages): Pages => Object.fromEntries(Object.entries(all).sort(([a], [b]) => (`${a}.md` < `${b}.md` ? -1 : 1)));

function nothingLeft(root: string) {
  const dir = join(root, "world.sqlite.note-writes");
  assert.deepEqual(existsSync(dir) ? readdirSync(dir) : [], []);
  assert.deepEqual(readdirSync(join(root, "Notes"), { recursive: true }).filter((name) => String(name).includes(".zirma-")), []);
}

function start(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "zirma-recover-moves-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [id, words] of Object.entries(START)) {
    const file = join(root, "Notes", `${id}.md`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, words);
  }
  return root;
}

if (process.argv[2] === "--interrupt") {
  const [root, plan, when] = process.argv.slice(3);
  const { notes, world, library } = open(root);
  indexLibrary(world, library);
  const steps = PLANS[plan as Plan].steps;
  const proposal = openProposal(world, { title: "One yes", summary: "", steps });
  writeFileSync(join(root, "proposal"), proposal.id);
  if (when === "before the rename" || when === "between its file and its folder") {
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      const ours = from === library.file("Plan");
      if (ours && when === "before the rename") process.exit(42);
      rename(from, to);
      if (ours) process.exit(42);
    };
    syncBuiltinESMExports();
  }
  if (when === "committed") world.onCommit(() => process.exit(42));
  let count = 0;
  acceptProposal(world, proposal.id, (step) => {
    applyStep(world, [notes], step);
    if (when === `step ${++count}`) process.exit(42);
  });
  throw new Error("Did not reach the requested interruption");
}

function interrupt(t: TestContext, plan: Plan, when: string) {
  const root = start(t);
  const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--interrupt", root, plan, when], { encoding: "utf8", timeout: 15_000 });
  assert.equal(child.status, 42, child.stderr + child.stdout);
  return { root, folder: join(root, "Notes"), id: readFileSync(join(root, "proposal"), "utf8") };
}

for (const plan of Object.keys(PLANS) as Plan[]) {
  const { steps, after } = PLANS[plan];
  test(`${plan}: carried out, nothing is left beside the pages`, (t) => {
    const root = start(t);
    const { world, library, accept } = open(root);
    t.after(() => world.close());
    indexLibrary(world, library);
    const done = accept(openProposal(world, { title: "One yes", summary: "", steps: [...steps] }).id);
    assert.equal(done.state, "executed", JSON.stringify(done.outcome));
    assert.deepEqual(pages(root), sorted(after));
    nothingLeft(root);
  });

  test(`${plan}: failed in the same process, every page is back at once`, (t) => {
    const root = start(t);
    const { world, library, accept } = open(root);
    t.after(() => world.close());
    indexLibrary(world, library);
    const { id } = openProposal(world, { title: "One yes", summary: "", steps: [...steps] });
    assert.throws(() => world.tx(() => { assert.equal(accept(id).state, "executed"); throw new Error("outer failure"); }), /outer failure/);
    assert.deepEqual(pages(root), sorted(START));
    nothingLeft(root);
  });

  for (const when of [...steps.map((_, n) => `step ${n + 1}`), ...(steps[0].op === "note.move" ? ["before the rename", "between its file and its folder"] : [])]) {
    test(`${plan}: stopped at "${when}", a restart puts every page back and it can be accepted once`, (t) => {
      const { root, id } = interrupt(t, plan, when);
      const { world, library, accept } = open(root);
      t.after(() => world.close());
      assert.deepEqual(pages(root), sorted(START));
      nothingLeft(root);
      indexLibrary(world, library);
      assert.deepEqual(world.db.prepare("SELECT id FROM note_pages WHERE file = 1 AND id NOT LIKE ? ORDER BY id").all(`${ZIRMA_DIR}/%`).map((row) => row.id), Object.keys(START).sort());
      assert.deepEqual(Object.keys(START).flatMap((page) => listHistory(world, page)), []);
      assert.deepEqual(listOpenProposals(world).map((one) => one.id), [id]);
      assert.equal(accept(id).state, "executed");
      assert.deepEqual(pages(root), sorted(after));
      nothingLeft(root);
    });
  }

  test(`${plan}: stopped after the commit, a restart only cleans up, and so does the next`, (t) => {
    const { root, id } = interrupt(t, plan, "committed");
    for (let i = 0; i < 2; i++) {
      const { world } = open(root);
      try {
        assert.equal(getProposal(world, id).state, "executed");
        assert.deepEqual(pages(root), sorted(after));
        nothingLeft(root);
      } finally { world.close(); }
    }
  });
}

test("a page that took the old name since stays, and so does the renamed one", (t) => {
  const { root, folder } = interrupt(t, "a rename, then another page", "step 2");
  writeFileSync(join(folder, "Plan.md"), "Another page\n");
  const { world } = open(root);
  t.after(() => world.close());
  assert.deepEqual(pages(root), sorted({ Plan: "Another page\n", Launch: "Friday\n", "Launch/Part": "Friday\n", Reader: "See [[Plan]].\n", Other: "Friday\n" }));
  nothingLeft(root);
});

test("a renamed page changed since stays under its new name, and the words changed before the rename come back there", (t) => {
  const { root, folder } = interrupt(t, "a page and the page under it, a rename, and the page under it again", "step 4");
  writeFileSync(join(folder, "Launch.md"), "Changed elsewhere\n");
  const { world } = open(root);
  t.after(() => world.close());
  assert.deepEqual(pages(root), sorted({ Launch: "Changed elsewhere\n", "Launch/Part": "Friday\n", Reader: "See [[Plan]].\n", Other: "Friday\n" }));
  // What the page said before is kept, as for any page changed since.
  assert.deepEqual(readdirSync(folder).filter((name) => name.endsWith(".zirma-original")).map((name) => readFileSync(join(folder, name), "utf8")), ["Friday\n"]);
});

test("a rename that cannot be put back now is put back at the next start, with what came before it", (t) => {
  const { root, folder } = interrupt(t, "a page and the page under it, a rename, and the page under it again", "step 4");
  chmodSync(folder, 0o500);
  try { open(root).world.close(); } finally { chmodSync(folder, 0o700); }
  const { world } = open(root);
  t.after(() => world.close());
  assert.deepEqual(pages(root), sorted(START));
  nothingLeft(root);
});

test("a rename whose proposal the database does not have stays, and the notes open", (t) => {
  const { root } = interrupt(t, "a rename, then another page", "step 1");
  const dir = join(root, "world.sqlite.note-writes");
  for (const name of readdirSync(dir)) writeFileSync(join(dir, name), JSON.stringify({ ...JSON.parse(readFileSync(join(dir, name), "utf8")), proposal: "gone" }));
  for (let i = 0; i < 2; i++) {
    const { world } = open(root);
    try {
      assert.deepEqual(pages(root), sorted({ Launch: "Friday\n", "Launch/Part": "Friday\n", Reader: "See [[Launch]].\n", Other: "Friday\n" }));
      assert.ok(readdirSync(dir).every((name) => name.endsWith(".json.kept")));
    } finally { world.close(); }
  }
});
