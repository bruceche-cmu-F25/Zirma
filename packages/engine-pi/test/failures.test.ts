/** Why a run failed, end to end (docs/design/engine-seam.md §3.3 and §7, G3): the real Pi worker, a stand-in model
 * provider that refuses in each way a real one does, and the core's executor. The worker names the failure with one
 * of the core's codes, the pool throws it as an `EngineError`, and the run records the code; the provider's own
 * words never reach the run. A crash has its own test with the stand-in worker (pool.test.ts). */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { CORE_MIGRATIONS, createRunDrain, getRun, openWorld, submitRun, updateConversation, type World } from "@zirma/core";
import { createPiEngine, type WorkerEngine } from "../src/index.ts";

let provider: Server;
let engine: WorkerEngine;
let world: World;
let secrets: string | undefined;
/** What the stand-in provider answers next: a status and the message of its error. */
let refusal = { status: 429, message: "Rate limit exceeded" };
let counter = 0;

before(async () => {
  const base = mkdtempSync(join(tmpdir(), "zirma-failures-"));
  const agentDir = join(base, "agent");
  mkdirSync(agentDir);
  provider = createServer(async (req, res) => {
    for await (const _ of req) { /* the request itself does not matter */ }
    res.writeHead(refusal.status, { "Content-Type": "application/json" }).end(JSON.stringify({ error: { message: refusal.message, type: "error" } }));
  });
  await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1`;
  writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { fixture: { baseUrl, api: "openai-completions", apiKey: "fixture", models: [{ id: "fast", input: ["text"] }] } } }));
  // Pi's own retries would only wait longer for the same answer.
  writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "fixture", defaultModel: "fast", retry: { enabled: false } }));
  secrets = process.env.ZIRMA_SECRETS;
  process.env.ZIRMA_SECRETS = "file";
  engine = createPiEngine({ cwd: join(base, "engine"), agentDir, config: base });
  world = openWorld(":memory:", CORE_MIGRATIONS);
});

after(async () => {
  await engine.close();
  provider.close();
  provider.closeAllConnections();
  if (secrets === undefined) delete process.env.ZIRMA_SECRETS; else process.env.ZIRMA_SECRETS = secrets;
});

/** One run through the core; what it ended as. `model`: the conversation's own, when it has one. */
async function run(model?: string) {
  const drain = createRunDrain(world, engine, { owner: "failures-test", profiles: { assistant: { instructions: "", tools: [] } } });
  const { run: queued } = submitRun(world, { requestId: `r${++counter}`, goal: "Hello.", profile: "assistant" });
  if (model) updateConversation(world, queued.conversationId, { model });
  await drain.kick();
  return getRun(world, queued.id).run;
}

test("each way a provider refuses is recorded on the run as the core's code, not the provider's words", async () => {
  const cases = [
    { status: 429, message: "Rate limit exceeded", code: "rate_limited" },
    { status: 529, message: "Overloaded", code: "rate_limited" },
    // A 429 that waiting will not cure: this account may not write fast.
    { status: 429, message: "Usage credits are required for fast mode.", code: "fast_unavailable" },
    { status: 401, message: "No API key found for fixture", code: "engine_unavailable" },
    { status: 500, message: "Something broke on our side", code: "engine_failed" },
  ];
  for (const { status, message, code } of cases) {
    refusal = { status, message };
    const ended = await run();
    assert.equal(ended.state, "failed", message);
    assert.equal(ended.outcome?.error, code, message);
    assert.equal(ended.outcome?.reply, undefined, "the provider's words are never kept on the run");
  }
});

test("a model that is not there is a model to connect, not a breakdown", async () => {
  const ended = await run("fixture/missing");
  assert.equal(ended.state, "failed");
  assert.equal(ended.outcome?.error, "engine_unavailable");
});
