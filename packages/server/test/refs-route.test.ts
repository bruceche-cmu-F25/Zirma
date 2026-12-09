/** GET /api/refs: the conversations about one of a module's things, as a page asks for them (notes-agent.md §3.1). */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { submitRun } from "@zirma/core";
import type { RefsResponse } from "@zirma/protocol";
import { createHttpServer } from "../src/http.ts";
import { openHome } from "../src/home.ts";

test("a page's conversations are the ones begun on it, the newest first; a malformed ref is refused", async (t) => {
  const home = openHome({ dataDir: mkdtempSync(join(tmpdir(), "refs-route-")), modules: [], engine: { submit: async () => ({ reply: "ok" }) } });
  const server = createHttpServer(home, { port: 0, uiDir: "/nonexistent" });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { await home.idle(); server.closeAllConnections(); server.close(); home.close(); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const now = Date.UTC(2026, 11, 3, 9, 0, 0);
  const ask = (requestId: string, context: object, at: number) => submitRun(home.world, { requestId, goal: "What is a combiner?", profile: "assistant", context, now: at }).run.conversationId;
  const asked = ask("a", { view: "note.list", open: { id: "课程/第 17 讲" } }, now);
  // Only brought the page in: it is about the page, but not one of the page's own (notes-agent.md §3.10 #1).
  ask("b", { view: "note.list", scope: { title: "两讲", pages: ["课程/第 17 讲"] } }, now + 60_000);
  const later = ask("c", { view: "note.list", open: { id: "课程/第 17 讲" } }, now + 120_000);

  const answer = await fetch(`${base}/api/refs?${new URLSearchParams({ module: "note", id: "课程/第 17 讲" })}`);
  assert.equal(answer.status, 200);
  const { conversations } = await answer.json() as RefsResponse;
  assert.deepEqual(conversations.map((one) => [one.id, one.how]), [[later, "asked"], [asked, "asked"]]);
  assert.ok(conversations.every((one) => one.title && one.updatedAt));

  for (const query of ["module=Note&id=x", "module=note", `module=note&id=${"x".repeat(1001)}`]) {
    assert.equal((await fetch(`${base}/api/refs?${query}`)).status, 400, query);
  }
});
