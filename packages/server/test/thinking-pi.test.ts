/** What the model thought, through the real Pi engine (docs/design/thinking.md T1): a stand-in model streams its
 * reasoning before its answer, the way a provider does, and the run records each thought, apart from the reply. The
 * engine library's own stream events are what is read here, so a change in them shows up as a failure. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { getRun, requestCancel, type LiveUpdate } from "@zirma/core";
import { createPiEngine } from "@zirma/engine-pi";
import type { ConversationDetail, SubmitRunResponse } from "@zirma/protocol";
import { createHttpServer, openHome } from "../src/index.ts";

const post = (base: string, path: string, body: unknown) =>
  fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("a thought the model streams is recorded under its run, whole and apart from the reply; one cut short by a stop is kept as far as it got", { timeout: 60_000 }, async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), "zirma-thinking-pi-"));
  const agentDir = join(dataDir, "agent");
  mkdirSync(agentDir);
  const provider: Server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const { messages, model } = JSON.parse(body) as { model: string; messages: Array<{ role: string; content: unknown }> };
    const words = (content: unknown) => typeof content === "string" ? content
      : Array.isArray(content) ? content.map((part) => (part as { text?: string }).text ?? "").join("") : "";
    const part = (delta: Record<string, unknown>, finish: string | null = null) =>
      `data: ${JSON.stringify({ id: "fixture", object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    // Naming a new chat (titles.ts) is its own small call: answered, but not a turn of the conversation.
    if (messages.some((message) => message.role === "system" && /You name conversations/.test(words(message.content)))) {
      res.end(`${part({ role: "assistant", content: "A title" }, "stop")}data: [DONE]\n\n`);
      return;
    }
    const asked = words(messages.filter((message) => message.role === "user").at(-1)?.content);
    res.write(part({ role: "assistant", reasoning_content: asked.includes("Stop me") ? "Half a thou" : "Let me think. " }));
    // A thought that never ends: the answer stays open until the turn is stopped.
    if (asked.includes("Stop me")) return;
    // Long enough in the middle of the thought for its words so far to be said (the worker says them every 80 ms).
    await new Promise((resolve) => setTimeout(resolve, 300));
    res.write(part({ reasoning_content: "Two parts." }));
    res.write(part({ content: "The answer." }));
    res.end(`${part({}, "stop")}data: [DONE]\n\n`);
  });
  await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
  t.after(() => { provider.close(); provider.closeAllConnections(); });
  const baseUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1`;
  writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { fixture: { baseUrl, api: "openai-completions", apiKey: "fixture", models: [{ id: "deep", input: ["text"], reasoning: true }] } } }));
  writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "fixture", defaultModel: "deep" }));
  const secrets = process.env.ZIRMA_SECRETS;
  process.env.ZIRMA_SECRETS = "file";
  const engine = createPiEngine({ cwd: join(dataDir, "engine"), agentDir, config: dataDir });
  const home = openHome({ dataDir, engine, modules: [] });
  const server = createHttpServer(home, { port: 0, uiDir: "/nonexistent" });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  t.after(async () => {
    server.close(); server.closeAllConnections(); home.close();
    await engine.close();
    if (secrets === undefined) delete process.env.ZIRMA_SECRETS; else process.env.ZIRMA_SECRETS = secrets;
  });
  const submit = async (body: unknown) => {
    const response = await post(base, "/api/runs", body);
    assert.equal(response.status, 202, await response.clone().text());
    return ((await response.json()) as SubmitRunResponse).run;
  };
  /** What the home node says of thoughts as they are written, by run. */
  const written = new Map<string, Array<{ thought: number; text: string }>>();
  home.live.on("update", (update: LiveUpdate) => { if ("thinking" in update) written.set(update.runId, [...(written.get(update.runId) ?? []), update.thinking]); });
  const thoughtsOf = (runId: string) => getRun(home.world, runId).events.filter((event) => event.kind === "run.thought").map((event) => event.payload);

  // A whole turn: the thought, then the answer.
  const first = await submit({ requestId: "a", goal: "Think, then answer" });
  await home.idle();
  const done = getRun(home.world, first.id);
  assert.equal(done.run.state, "completed");
  assert.equal(done.run.outcome?.reply, "The answer.", "the reply holds none of the thought");
  const [thought, ...more] = thoughtsOf(first.id);
  assert.deepEqual(more, [], "one stretch of thinking is one thought");
  assert.deepEqual({ ...thought, ms: 0 }, { thought: 1, ms: 0, text: "Let me think. Two parts." });
  assert.ok(Number.isInteger(thought.ms) && Number(thought.ms) >= 0 && Number(thought.ms) < 30_000, "it took some real time");
  assert.ok(done.events.findIndex((event) => event.kind === "run.thought") < done.events.findIndex((event) => event.kind === "run.completed"), "told before the run's end");
  // While it was written its words so far went out, under the number it was then recorded with, and are in no event.
  const said = written.get(first.id) ?? [];
  assert.deepEqual(said[0], { thought: 1, text: "Let me think. " });
  assert.ok(said.every((one) => one.thought === 1 && "Let me think. Two parts.".startsWith(one.text)), JSON.stringify(said));
  // A device reading the conversation gets it with how the run went.
  const detail = await (await fetch(`${base}/api/conversations/${first.conversationId}`)).json() as ConversationDetail;
  assert.deepEqual(detail.activity[first.id].filter((event) => event.kind === "run.thought").map((event) => event.payload.text), ["Let me think. Two parts."]);

  // Stopped in the middle of a thought: what the model had written of it is kept, and the run ends as stopped.
  const thinking = new Promise<void>((resolve) => {
    const heard = (update: LiveUpdate) => { if ("thinking" in update) { home.live.off("update", heard); resolve(); } };
    home.live.on("update", heard);
  });
  const second = await submit({ requestId: "b", goal: "Stop me" });
  await thinking;
  assert.deepEqual(written.get(second.id), [{ thought: 1, text: "Half a thou" }]);
  requestCancel(home.world, second.id);
  await home.idle();
  assert.equal(getRun(home.world, second.id).run.state, "cancelled");
  assert.deepEqual(thoughtsOf(second.id).map((payload) => [payload.thought, payload.text]), [[1, "Half a thou"]]);
});
