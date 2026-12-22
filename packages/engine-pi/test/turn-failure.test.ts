import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { fileStore } from "@zirma/core";
import { createCredentialStore } from "../src/index.ts";
import { failureCode, turnFailure } from "../src/turn-failure.ts";

const answer = (text: string) => ({ role: "assistant", stopReason: "stop", content: [{ type: "text", text }] });
const refused = (errorMessage?: string) => ({ role: "assistant", stopReason: "error", content: [], ...(errorMessage !== undefined ? { errorMessage } : {}) });

test("a turn whose last message is the model's failed answer did not go through, with the provider's words", () => {
  const failure = turnFailure([{ role: "user", content: "hi" }, refused("429 Too Many Requests: rate limit reached")]);
  assert.ok(failure);
  assert.equal(failure.message, "429 Too Many Requests: rate limit reached");
  assert.equal(turnFailure([refused("")])?.message, "The model did not answer");
  assert.equal(turnFailure([refused()])?.message, "The model did not answer");
});

test("a turn that answered, even after a tool call failed along the way, went through", () => {
  assert.equal(turnFailure([answer("Done.")]), null);
  assert.equal(turnFailure([refused("socket hang up"), { role: "user", content: "again" }, answer("Here it is.")]), null);
  assert.equal(turnFailure([{ role: "assistant", stopReason: "aborted", content: [] }]), null, "a stop is told by the abort, not as a failure");
  assert.equal(turnFailure([]), null);
});

test("a failed turn travels to the home node as the core's code", () => {
  assert.equal(failureCode(new Error("429 Too Many Requests")), "rate_limited");
  assert.equal(failureCode(new Error("Rate limit exceeded, retry later")), "rate_limited");
  assert.equal(failureCode(new Error("529 Overloaded")), "rate_limited");
  assert.equal(failureCode(new Error("You exceeded your current quota")), "rate_limited");
  // A 429 that waiting will not cure: the account may not write fast.
  assert.equal(failureCode(new Error('429 {"type":"error","error":{"type":"rate_limit_error","message":"Usage credits are required for fast mode."}}')), "fast_unavailable");
  assert.equal(failureCode(new Error("No API key found for deepseek")), "engine_unavailable");
  assert.equal(failureCode(Object.assign(new Error("took too long"), { name: "TimeoutError" })), "timeout");
  assert.equal(failureCode(Object.assign(new Error("aborted"), { name: "AbortError" })), "timeout");
  assert.equal(failureCode(new Error("500 Internal Server Error")), undefined);
  assert.equal(failureCode("not an error"), undefined);
});

test("a subscription the provider will not renew is told as an ended sign-in; one it could not be asked about is not", async (t) => {
  // Pi's own refresh, so a change in how it words these shows here: only the provider's answer is made up.
  const refresh = async (providerId: string, answer: () => Promise<Response>): Promise<unknown> => {
    const dataDir = mkdtempSync(join(tmpdir(), "zirma-sign-in-"));
    const store = createCredentialStore({ secrets: fileStore(join(dataDir, "secrets.json")), lockDir: dataDir, cacheMs: 0 });
    await store.modify(providerId, async () => ({ type: "oauth", access: "a", refresh: "r", expires: 0 }));
    const runtime = await ModelRuntime.create({ credentials: store, refreshOnCreate: false, modelsPath: null });
    const fetching = t.mock.method(globalThis, "fetch", answer);
    try { await runtime.getAuth(providerId); } catch (error) { return error; } finally { fetching.mock.restore(); }
    assert.fail(`${providerId}: the refresh went through`);
  };
  const said = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });
  const ended = { error: "invalid_grant", error_description: "Refresh token expired" };

  for (const [providerId, status, body] of [
    ["anthropic", 400, ended],
    ["openai-codex", 401, { error: { message: "Your refresh token has already been used.", code: "refresh_token_reused" } }],
    ["kimi-coding", 401, {}],
    ["xai", 400, ended],
    ["github-copilot", 401, { message: "Bad credentials" }],
  ] as const) {
    const error = await refresh(providerId, said(status, body));
    assert.equal(failureCode(error), "sign_in_expired", `${providerId}: ${(error as Error).message}`);
  }

  const offline = await refresh("anthropic", async () => { throw new TypeError("fetch failed"); });
  assert.equal(failureCode(offline), undefined, "signing in again would not help while offline");
  assert.equal(failureCode(await refresh("anthropic", said(500, { error: "server_error" }))), undefined);
  assert.equal(failureCode(await refresh("anthropic", said(429, { error: "slow_down" }))), "rate_limited");
  assert.equal(failureCode(new Error("OAuth refresh failed for anthropic: Error: fetch failed\n    at post (file:///anthropic.js:401:15)")), undefined, "a line number is not a status");
});
