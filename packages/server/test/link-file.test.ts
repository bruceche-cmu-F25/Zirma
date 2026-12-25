/** Zirma's passes that file links, on the home node (docs/design/links-autofile.md §3): a pass is a run under the
 * links' own profile, in a conversation archived from the start, with two tools; the next tick finishes it. The engine
 * here is a stand-in that files every link of the batch under one category. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getConversation, getRun, listConversations, listEvents, type EnginePort, type EngineRequest } from "@zirma/core";
import { createLinksModule, currentPass, FILE_EVERY_MS, listClips, recordPage, saveClip, setAutoFile, waitingCount } from "@zirma/module-links";
import { openHome } from "../src/index.ts";
import { tickModuleJobs } from "../src/module-host.ts";

const tickLinkFile = (home: Parameters<typeof tickModuleJobs>[0], now: number) => tickModuleJobs(home, now)[0]?.runId ?? null;

test("a pass files the batch under the links' own profile, out of the user's chats, and the next tick finishes it", async () => {
  const links = createLinksModule({ fetcher: async (url) => ({ url, title: "A page" }), icons: async () => null, covers: async () => null });
  const seen: EngineRequest[] = [];
  const engine: EnginePort = {
    async submit(request) {
      seen.push(request);
      const file = request.tools.find((tool) => tool.name === "link_file")!;
      const ids = [...request.goal.matchAll(/^id: (\S+)/gm)].map((match) => match[1]);
      const said: string[] = [];
      for (const [i, id] of ids.entries()) said.push(String(await file.execute(i === 0 ? { id, category: "Reading", area: "learn" } : { id, category: "Reading" }, new AbortController().signal)));
      return { reply: said.join("\n") };
    },
  };
  const home = openHome({ dataDir: mkdtempSync(join(tmpdir(), "zirma-link-file-")), engine, modules: [links] });
  try {
    const world = home.world;
    const save = (path: string) => { const clip = saveClip(world, { url: `https://example.com/${path}` }); assert.ok(!("error" in clip)); recordPage(world, clip.clip.id, { title: path }); return clip.clip.id; };
    world.db.exec("UPDATE link_items SET file_queue = 0"); // the sample sites
    assert.equal(tickLinkFile(home, Date.now() + FILE_EVERY_MS), null, "off until the user turns it on");
    setAutoFile(world, true);
    const ids = [save("a"), save("b")];
    assert.equal(tickLinkFile(home, Date.now() - FILE_EVERY_MS), null, "kept since the hour struck: the next round's");
    const runId = tickLinkFile(home, Date.now() + FILE_EVERY_MS);
    assert.ok(runId);
    await home.idle();
    for (let i = 0; i < 50 && getRun(world, runId).run.state !== "completed"; i++) { await new Promise((resolve) => setTimeout(resolve, 20)); await home.idle(); }
    const { run } = getRun(world, runId);
    assert.equal(run.state, "completed");
    assert.equal(run.profile, "link-file");
    assert.ok(getConversation(world, run.conversationId).archivedAt);
    assert.ok(!listConversations(world).some((one) => one.id === run.conversationId));
    assert.deepEqual(seen[0].tools.map((tool) => tool.name), ["link_file", "link_area"], "only its two tools");
    assert.match(seen[0].goal, /<links>/);

    const clips = listClips(world);
    for (const id of ids) assert.equal(clips.find((clip) => clip.id === id)?.filedByZirma, true);

    // The next tick finishes the pass; nothing is left to start another.
    assert.ok(currentPass(world));
    assert.equal(tickLinkFile(home, Date.now() + FILE_EVERY_MS), null);
    assert.equal(currentPass(world), undefined);
    assert.deepEqual(listEvents(world).events.filter((event) => event.kind === "link.auto_filed").map((event) => event.payload), [{ kind: "auto", filed: 2, made: 1, tried: 2 }]);
  } finally {
    home.close();
  }
});

test("a pass whose run fails keeps its links waiting, and the page says so", async () => {
  const links = createLinksModule({ fetcher: async (url) => ({ url, title: "A page" }), icons: async () => null, covers: async () => null });
  const engine: EnginePort = { async submit() { throw new Error("No API key for the model"); } };
  const home = openHome({ dataDir: mkdtempSync(join(tmpdir(), "zirma-link-file-")), engine, modules: [links] });
  try {
    const world = home.world;
    world.db.exec("UPDATE link_items SET file_queue = 0"); // the sample sites
    setAutoFile(world, true);
    const clip = saveClip(world, { url: "https://example.com/waits" });
    assert.ok(!("error" in clip));
    recordPage(world, clip.clip.id, { title: "waits" });
    const runId = tickLinkFile(home, Date.now() + FILE_EVERY_MS);
    assert.ok(runId);
    await home.idle();
    for (let i = 0; i < 50 && getRun(world, runId).run.state !== "failed"; i++) { await new Promise((resolve) => setTimeout(resolve, 20)); await home.idle(); }
    assert.equal(getRun(world, runId).run.state, "failed");
    assert.equal(tickLinkFile(home, Date.now()), null, "finished, and no new pass straight away");
    assert.equal(currentPass(world), undefined);
    const state = links.snapshot!(world) as { autoFile?: { failed?: { retryAt: string } } };
    assert.ok(state.autoFile?.failed, "the page is told");
    assert.ok(Date.parse(state.autoFile!.failed!.retryAt) > Date.now());
    assert.equal(waitingCount(world), 1, "the link still waits");
  } finally {
    home.close();
  }
});
