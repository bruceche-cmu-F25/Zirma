/** Where each web address and conversation is used in the notes (docs/design/notes-links-chats.md §6): read with each
 * page, by the rule that draws them; kept up as pages are saved, moved and deleted; asked by the address as the Links
 * or Chats page has it. The library is a temporary folder of made-up pages; no model. */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, openWorld, type World } from "@zirma/core";
import type { ModuleServices } from "@zirma/module-kit";
import { createNotesModule } from "../src/index.ts";
import { movePage, pageDetail, savePage, trashPage } from "../src/domain.ts";
import { parsePage } from "../src/markdown/index.ts";
import { refKey, refsOf, usedIn } from "../src/refs.ts";

const runs = (text: string) => parsePage(text).blocks.flatMap(({ block }) => ("content" in block ? block.content : []));

test("a page's addresses: bare, in <>, on words, a conversation's card; each once; never a picture or a page", () => {
  assert.deepEqual(refsOf(runs([
    "https://Example.com/btree#top",
    "",
    "See <https://example.com/hash> and [the guide](https://example.com/guide \"Guide\").",
    "",
    "[Range queries](zirma://chat/N-epZ1vdzu6Q)",
    "",
    "![a picture](https://example.com/p.png) [[Postgres]] https://example.com/btree",
  ].join("\n"))), ["https://example.com/btree", "https://example.com/hash", "https://example.com/guide", "zirma://chat/N-epZ1vdzu6Q"]);
});

test("one form for two ways of writing an address; a conversation keeps its id's case", () => {
  assert.equal(refKey("https://EXAMPLE.com/"), "https://example.com");
  assert.equal(refKey("https://example.com/a/?q=1#x"), "https://example.com/a?q=1");
  assert.equal(refKey(" zirma://chat/AbC_1 "), "zirma://chat/AbC_1");
  assert.equal(refKey("[[Postgres]]"), null);
  assert.equal(refKey("ftp://example.com/file"), null);
});

async function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "zirma-refs-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const module = createNotesModule({ defaultRoot: root });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  t.after(() => world.close());
  const { library, id: libraryId } = module.library(world);
  writeFileSync(join(root, "Kafka.md"), "Logs.\n\nhttps://example.com/log\n\n[Range queries](zirma://chat/c1)\n");
  writeFileSync(join(root, "Distributed systems.md"), "Read [this](https://example.com/log/) first.\n");
  writeFileSync(join(root, "Cooking.md"), "Nothing here.\n");
  const sync = () => module.sync!.run(world, {} as ModuleServices, new AbortController().signal);
  await sync();
  const ask = (address: string) => usedIn(world, [address])[address].map((page) => page.title);
  return { world, root, library, libraryId, sync, ask };
}

test("each address says the pages it is used in, by name; read again when a page is saved, moved or deleted", async (t) => {
  const { world, library, libraryId, ask } = await setup(t);
  assert.deepEqual(ask("https://example.com/log"), ["Distributed systems", "Kafka"], "both ways of writing it");
  assert.deepEqual(ask("zirma://chat/c1"), ["Kafka"]);
  assert.deepEqual(ask("https://example.com/other"), []);
  assert.deepEqual(ask("not an address"), []);

  const cooking = pageDetail(world, library, libraryId, "Cooking");
  savePage(world, library, libraryId, { library: libraryId, id: "Cooking", base: cooking.fp, text: "Nothing here.\n\n[Range queries](zirma://chat/c1)\n" });
  assert.deepEqual(ask("zirma://chat/c1"), ["Cooking", "Kafka"], "a save puts it down at once");

  movePage(world, library, { id: "Kafka", title: "Streams" });
  assert.deepEqual(ask("zirma://chat/c1"), ["Cooking", "Streams"], "a page renamed is named anew");

  trashPage(world, library, "Cooking");
  assert.deepEqual(ask("zirma://chat/c1"), ["Streams"], "a page deleted no longer counts");
});

test("pages written in the folder outside Zirma are read on the next pass", async (t) => {
  const { root, sync, ask } = await setup(t);
  writeFileSync(join(root, "Cooking.md"), "https://example.com/log\n");
  await sync();
  assert.deepEqual(ask("https://example.com/log"), ["Cooking", "Distributed systems", "Kafka"]);
});
