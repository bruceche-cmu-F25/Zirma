/** A module's words for one conversation it knows as its own (docs/design/desk.md §4.1 2): only that conversation's
 * runs are told them, after every module's guidance; the assistant and its tools stay the same; a module that fails to
 * say is left out, and the run goes on. */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { ZirmaModule } from "@zirma/module-kit";
import { todoModule } from "@zirma/module-todo";
import type { SubmitRunResponse } from "@zirma/protocol";
import { createHttpServer, openHome, type Home } from "../src/index.ts";

async function start(home: Home): Promise<{ server: Server; base: string }> {
  const server = createHttpServer(home, { port: 0, uiDir: "/nonexistent" });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}
const post = (base: string, path: string, body: unknown) =>
  fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("a module's words reach the runs of the one conversation it knows, and no other", async () => {
  const seen: Array<{ instructions: string; tools: string[] }> = [];
  let known: string | null = null;
  const thread: ZirmaModule = {
    id: "thread", title: "Thread", migrations: [], ops: [], tools: [],
    talkGuidance: (_world, conversationId) => (conversationId === known ? "This is the main thread of {assistant}'s plan." : null),
  };
  const broken: ZirmaModule = { id: "broken", title: "Broken", migrations: [], ops: [], tools: [], talkGuidance: () => { throw new Error("cannot read its files"); } };
  const logged: string[] = [];
  const log = console.log;
  console.log = (...args: unknown[]) => { logged.push(args.join(" ")); };
  const home = openHome({
    dataDir: mkdtempSync(join(tmpdir(), "zirma-")),
    engine: { submit: async (request) => { seen.push({ instructions: request.instructions, tools: request.tools.map((tool) => tool.name) }); return { reply: "ok" }; } },
    modules: [todoModule, thread, broken],
  });
  const { server, base } = await start(home);
  try {
    const first = (await (await post(base, "/api/runs", { requestId: "tg-1", goal: "plan it" })).json() as SubmitRunResponse).run;
    await home.idle();
    known = first.conversationId;
    await post(base, "/api/runs", { requestId: "tg-2", goal: "go on", conversationId: first.conversationId });
    await home.idle();
    await post(base, "/api/runs", { requestId: "tg-3", goal: "something else" });
    await home.idle();
    assert.equal(seen.length, 3);
    // Before the module knew it, and in another conversation: nothing of its words.
    assert.ok(!seen[0]!.instructions.includes("main thread"));
    assert.ok(!seen[2]!.instructions.includes("main thread"));
    // Known: its words, the assistant's name put in, after the modules' guidance; the same tools as anywhere.
    assert.match(seen[1]!.instructions, /This is the main thread of Zirma's plan\.$/);
    assert.ok(seen[1]!.instructions.indexOf("Todos:") < seen[1]!.instructions.indexOf("main thread"));
    assert.deepEqual(seen[1]!.tools, seen[2]!.tools);
    // The module that failed was left out, and said why.
    assert.ok(logged.some((line) => line.includes("broken: words for a conversation: cannot read its files")), logged.join("\n"));
  } finally {
    console.log = log;
    server.close();
    home.close();
  }
});
