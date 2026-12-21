/** One rule for when two ways of writing a thing are one (docs/design/notes-seams.md §3.1, §6): a web address or a
 * conversation's by its one form (protocol `addressKey`), which 「用在」 and the cards go by as the Links page does; a
 * page by any name for it (`pageRef`, `pageIn`), which every tool that takes a page goes by. The library is a temporary
 * folder of made-up pages; no model. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, listOpenProposals, openWorld, type World } from "@zirma/core";
import { assistantTools, type ModuleServices } from "@zirma/module-kit";
import { addressKey, webAddress } from "@zirma/protocol";
import { cardAddress } from "../src/cards.ts";
import { pageIn } from "../src/page-index.ts";
import { createNotesModule } from "../src/index.ts";
import { pageRef } from "../src/markdown/index.ts";
import { usedIn } from "../src/refs.ts";

/** Each row is one thing, written every way it comes. */
const SAME: readonly string[][] = [
  ["https://youtu.be/dQw4w9WgXcQ?si=abc", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://m.youtube.com/watch?v=dQw4w9WgXcQ&feature=share", "https://youtube.com/shorts/dQw4w9WgXcQ"],
  ["https://Example.com/Docs/?utm_source=x#top", "https://example.com/Docs/", "HTTPS://EXAMPLE.COM/Docs/?fbclid=1"],
  ["https://example.com/a", "https://example.com/a#part", "https://example.com/a?utm_campaign=b"],
  // A path's own `/` at the end stays (as the Links page keeps it): another address.
  ["https://example.com/a/", "https://example.com/a/?utm_medium=mail"],
  // A path keeps its case.
  ["https://example.com/A"],
  ["https://EXAMPLE.com/", "https://example.com"],
  ["zirma://chat/AbC_1", " zirma://chat/AbC_1 "],
  // A conversation's id keeps its case.
  ["zirma://chat/abc_1"],
];
const NOT = ["[[Postgres]]", "Travel/Kyoto", "ftp://example.com/file", "example.com/a", "mailto:someone@example.com", "", "zirma://chat/", "https://"];

async function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "zirma-addresses-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const module = createNotesModule({ defaultRoot: root });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  t.after(() => world.close());
  module.library(world);
  const write = (id: string, text: string) => {
    if (id.includes("/")) mkdirSync(join(root, id.slice(0, id.lastIndexOf("/"))), { recursive: true });
    writeFileSync(join(root, `${id}.md`), text);
  };
  const sync = () => module.sync!.run(world, {} as ModuleServices, new AbortController().signal);
  return { world, module, write, sync };
}

test("every way of writing one address is one, and nothing else is an address", () => {
  const keys = SAME.map((row) => {
    const forms = new Set(row.map(addressKey));
    assert.equal(forms.size, 1, `one form for ${row.join(" · ")}: ${[...forms].join(" · ")}`);
    return [...forms][0];
  });
  assert.equal(new Set(keys).size, keys.length, `each row is a thing of its own: ${keys.join(" · ")}`);
  assert.deepEqual(keys.slice(0, 2), ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://example.com/Docs/"]);
  for (const not of NOT) assert.equal(addressKey(not), null, JSON.stringify(not));
  // A web address in its one form is already in it.
  for (const key of keys) if (key && webAddress(key)) assert.equal(webAddress(key), key);
});

test("「用在」 and the cards take every way of writing an address for the one the Links page keeps", async (t) => {
  const { world, write, sync } = await setup(t);
  // The page writes each thing one way; the Links page and the Chats page ask by another.
  write("Uses", SAME.map((row, i) => `[thing ${i}](${row[0].trim()})`).join("\n\n"));
  write("Nothing", "No addresses.\n");
  await sync();
  for (const row of SAME) {
    for (const way of row) {
      assert.deepEqual(usedIn(world, [way])[way].map((page) => page.id), ["Uses"], `「用在」 by ${JSON.stringify(way)}`);
      if (!way.trim().startsWith("zirma:")) assert.equal(cardAddress(way), addressKey(way), `the card of ${way}`);
    }
  }
  assert.deepEqual(world.db.prepare("SELECT address FROM note_refs WHERE page = 'Uses' ORDER BY rowid").all().map((row) => row.address), SAME.map((row) => addressKey(row[0])));
  for (const not of NOT) assert.deepEqual(usedIn(world, [not])[not], [], JSON.stringify(not));
  assert.equal(cardAddress("https://user:secret@example.com/a"), null, "never asked for with a name or password in it");
});

test("after the upgrade, the index puts down every address in its one form", async (t) => {
  const { world, module, write, sync } = await setup(t);
  write("Uses", "https://youtu.be/dQw4w9WgXcQ?si=abc\n\n[the guide](https://example.com/guide/?utm_source=x#top)\n");
  await sync();
  // As an index from before kept them: written as the page writes them.
  world.db.prepare("DELETE FROM note_refs").run();
  for (const old of ["https://youtu.be/dQw4w9WgXcQ?si=abc", "https://example.com/guide?utm_source=x"]) world.db.prepare("INSERT INTO note_refs (page, address) VALUES ('Uses', ?)").run(old);
  const kept = () => world.db.prepare("SELECT address FROM note_refs WHERE page = 'Uses' ORDER BY rowid").all().map((row) => row.address);
  await sync();
  assert.deepEqual(kept(), ["https://youtu.be/dQw4w9WgXcQ?si=abc", "https://example.com/guide?utm_source=x"], "a page that did not change is not read again by itself");
  world.db.exec(module.migrations.find((migration) => migration.id === "note:22")!.sql);
  await sync();
  assert.deepEqual(kept(), ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://example.com/guide/"]);
});

test("a page name taken apart: links, embeds, a file's name, a path with / in front", () => {
  assert.deepEqual(pageRef("[[Travel/Kyoto#Temples|京都]]"), { path: "Travel/Kyoto", heading: "Temples", alias: "京都" });
  assert.deepEqual(pageRef("![[Travel/Kyoto]]"), { path: "Travel/Kyoto" });
  assert.deepEqual(pageRef("Travel/Kyoto.md"), { path: "Travel/Kyoto" });
  assert.deepEqual(pageRef(" /Travel/Kyoto "), { path: "Travel/Kyoto" });
  assert.deepEqual(pageRef("[[计划#目标#本周]]"), { path: "计划", heading: "目标#本周" });
  assert.deepEqual(pageRef("[[计划#^a1b2]]"), { path: "计划", block: "a1b2" });
  assert.deepEqual(pageRef("[[计划^a1b2]]"), { path: "计划", block: "a1b2" });
  for (const not of ["", "  ", "[[#Only a heading]]", "https://example.com/a", "zirma://chat/c1", "see [[Plan]]", "[[Plan]] and more", "two\nlines"]) {
    assert.equal(pageRef(not), null, JSON.stringify(not));
  }
});

test("a page by any name for it: its path in any case, a name only it has, where it was before a rename", async (t) => {
  const { world, write, sync, module } = await setup(t);
  write("Travel/Kyoto", "Temples.\n");
  write("Plan", "Ship Friday.\n");
  write("Work/Plan", "Ship Thursday.\n");
  write("Work/Goals", "Grow.\n");
  await sync();
  for (const name of ["[[Travel/Kyoto#Temples|京都]]", "![[Travel/Kyoto]]", "Travel/Kyoto.md", "/Travel/Kyoto", "travel/kyoto", "Kyoto", "[[kyoto]]"]) {
    assert.equal(pageIn(world, name), "Travel/Kyoto", name);
  }
  assert.equal(pageIn(world, "Plan"), "Plan", "a path that is a page is that page, though another has its name");
  assert.equal(pageIn(world, "[[Work/Plan#Goal|计划]]"), "Work/Plan");
  assert.equal(pageIn(world, "Goals"), "Work/Goals", "the one page with that name");
  for (const name of ["Nowhere", "Work/Nowhere", "https://example.com/a", ""]) assert.equal(pageIn(world, name), null, name);
  // Only among the pages given.
  assert.equal(pageIn(world, "Plan", [{ id: "Work/Plan", title: "Plan" }]), "Work/Plan");
  // Renamed in the notes: the old path still finds it.
  module.ops.find((op) => op.name === "note.move")!.run(world, { id: "Work/Goals", title: "Aims" });
  assert.equal(pageIn(world, "Work/Goals"), "Work/Aims");
});

test("the tools that take a page find it by any name for it", async (t) => {
  const { world, write, sync, module } = await setup(t);
  write("Plan", "# Plan\n\n## Goal\n\nShip Friday.\n");
  write("Work/Notes", "Notes.\n");
  await sync();
  const read = module.tools.find((tool) => tool.name === "note_read")!;
  assert.match(String(await read.execute(world, { page: "[[Plan#Goal]]" })), /^Page Plan /);
  const propose = assistantTools(world, [module]).find((tool) => tool.name === "propose")!;
  const said = await propose.execute({ title: "Tidy up?", summary: "", calls: [
    { tool: "note_edit", params: { page: "[[Plan#Goal]]", find: "Friday", replace: "Monday" } },
    { tool: "note_move", params: { page: "[[Notes|my notes]]", under: "[[plan]]" } },
  ] }, new AbortController().signal);
  assert.match(String(said), /\(2 steps\)/);
  assert.deepEqual(listOpenProposals(world)[0].steps.map((step) => {
    const { mark: _mark, ...input } = step.input as Record<string, unknown>;
    return input;
  }), [{ id: "Plan", find: "Friday", replace: "Monday" }, { id: "Work/Notes", parent: "Plan" }]);
  const missing = await propose.execute({ title: "Move?", summary: "", calls: [{ tool: "note_move", params: { page: "Plan", under: "[[Nowhere]]" } }] }, new AbortController().signal);
  assert.match(String(missing), /Nowhere/);
});
