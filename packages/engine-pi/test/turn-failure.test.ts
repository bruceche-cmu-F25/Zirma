import assert from "node:assert/strict";
import { test } from "node:test";
import { failureName, turnFailure } from "../src/turn-failure.ts";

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

test("a failed turn travels under the name the home node turns into its short code", () => {
  assert.equal(failureName(new Error("429 Too Many Requests")), "RateLimitedError");
  assert.equal(failureName(new Error("Rate limit exceeded, retry later")), "RateLimitedError");
  assert.equal(failureName(new Error("529 Overloaded")), "RateLimitedError");
  assert.equal(failureName(new Error("You exceeded your current quota")), "RateLimitedError");
  // A 429 that waiting will not cure: the account may not write fast.
  assert.equal(failureName(new Error('429 {"type":"error","error":{"type":"rate_limit_error","message":"Usage credits are required for fast mode."}}')), "FastUnavailableError");
  assert.equal(failureName(new Error("No API key found for deepseek")), "EngineUnavailableError");
  assert.equal(failureName(Object.assign(new Error("took too long"), { name: "TimeoutError" })), "TimeoutError");
  assert.equal(failureName(Object.assign(new Error("aborted"), { name: "AbortError" })), "AbortError");
  assert.equal(failureName(new Error("500 Internal Server Error")), undefined);
  assert.equal(failureName("not an error"), undefined);
});
