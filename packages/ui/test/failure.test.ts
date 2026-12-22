/** What a failed request is said as (docs/design/errors.md §4.3): never the home node's own words, and Retry only
 * where trying again could help. */
import assert from "node:assert/strict";
import { test } from "node:test";

// api.ts names this window when it is first read; a test has none (as in client.test.ts).
(globalThis as { window?: unknown }).window ??= {};
const { ApiError } = await import("../src/api.ts");
const { Explained, failureText, failureWhy, refusedCode } = await import("../src/failure.ts");
const { ProposalNotExecuted, requireExecution } = await import("../src/proposalResult.ts");
const { setLocale } = await import("@zirma/words/dict");

test("not reached: said as not connected, in the interface's language, with nothing to try", () => {
  setLocale("zh");
  assert.deepEqual(failureText(new ApiError(0, "连不上 Zirma 主节点")), { kind: "offline", text: "没连上", retryable: false });
  setLocale("en");
  assert.equal(failureText(new ApiError(0, "Can't reach the Zirma home node")).text, "Not connected");
});

test("a refusal is said by its code; a service's prefix does not hide it; an unknown code is only 'didn't work'", () => {
  setLocale("zh");
  assert.equal(failureText(new ApiError(404, "Conversation not found", "missing")).text, "没做成：它已经不在了");
  assert.equal(failureText(new ApiError(409, "Reconnect Google", "google_reconnect")).text, "没做成：要重新连一下 Google");
  const unknown = failureText(new ApiError(400, "The folder needs a full path", "bad_name"));
  assert.equal(unknown.text, "没做成");
  assert.equal(unknown.detail, "The folder needs a full path", "the home node's words only as the detail");
  setLocale("en");
  assert.equal(failureText(new ApiError(409, "Busy", "busy")).text, "Didn’t work: busy, try again shortly");
});

test("every reason a module can refuse with has words, in both languages (refusals.md §6)", async () => {
  const { REFUSAL_CODES } = await import("@zirma/protocol");
  for (const locale of ["zh", "en"] as const) {
    setLocale(locale);
    const unknown = failureWhy(new ApiError(400, "", "no_such_reason"));
    for (const code of REFUSAL_CODES) {
      const why = failureWhy(new ApiError(400, "", code));
      assert.notEqual(why, unknown, `${code} in ${locale}`);
      assert.ok(!why.startsWith("fail."), `${code} in ${locale} is a key, not words`);
    }
  }
});

test("only a service's prefix is looked past: a code is never cut at its first underscore (refusals.md 1.3)", () => {
  setLocale("en");
  assert.equal(failureWhy(new ApiError(409, "", "voice_busy")), "busy, try again shortly", "a service's prefix");
  assert.equal(failureWhy(new ApiError(409, "", "git_changed")), "it has changed since");
  assert.equal(failureWhy(new ApiError(409, "", "archive_busy")), "busy, try again shortly", "the core's own code");
  assert.equal(failureWhy(new ApiError(404, "", "not_found")), "Something went wrong", "not read as `found`");
  assert.equal(failureWhy(new ApiError(400, "", "bad_state")), "Something went wrong", "not read as `state`");
});

test("Retry only where trying again could help: something broke, or the home node was busy or changing", () => {
  assert.equal(failureText(new ApiError(500, "Request failed (500)")).retryable, true);
  assert.equal(failureText(new TypeError("x is undefined")).retryable, true);
  assert.equal(failureText(new ApiError(409, "Busy", "busy")).retryable, true);
  assert.equal(failureText(new ApiError(409, "Changed", "conflict")).retryable, true);
  assert.equal(failureText(new ApiError(404, "Gone", "missing")).retryable, false);
  assert.equal(failureText(new ApiError(400, "Bad", "invalid")).retryable, false);
  assert.equal(failureText(new ApiError(0, "unreachable")).retryable, false);
});

test("our own words are said as they are, and never offer Retry", () => {
  assert.deepEqual(failureText(new Explained("那个日程已经不在了")), { kind: "refused", text: "那个日程已经不在了", retryable: false });
});

test("only the why, for a sentence that already says what did not work", () => {
  setLocale("zh");
  assert.equal(failureWhy(new ApiError(0, "连不上 Zirma 主节点")), "没连上");
  assert.equal(failureWhy(new ApiError(404, "Conversation not found", "missing")), "它已经不在了");
  assert.equal(failureWhy(new ApiError(400, "The folder needs a full path", "bad_name")), "出了点问题");
  assert.equal(failureWhy(new Explained("那个日程已经不在了")), "那个日程已经不在了");
  setLocale("en");
  assert.equal(failureWhy(new TypeError("x is undefined")), "Something went wrong");
});

test("a yes a module refused a step of says why, in the user's language; without a reason, that it could not apply", () => {
  const failed = (outcome: { error: string; code?: string }) => {
    try { requireExecution({ proposal: { state: "failed", outcome } } as never); } catch (error) { return error; }
    return assert.fail("a failed yes is thrown");
  };
  setLocale("zh");
  const refused = failed({ error: "That page changed since", code: "changed" });
  assert.ok(refused instanceof ProposalNotExecuted);
  assert.deepEqual(failureText(refused), { kind: "refused", text: "未能执行这条提议：它已经变了。", retryable: false });
  assert.equal(failureWhy(refused), "未能执行这条提议：它已经变了。");
  setLocale("en");
  assert.equal(failureText(failed({ error: "That page changed since", code: "changed" })).text, "Could not apply this proposal: it has changed since.");
  assert.equal(failureText(failed({ error: "disk full" })).text, "Could not apply this proposal.");
  assert.equal(failureText(failed({ error: "?", code: "not_a_reason" })).text, "Could not apply this proposal.");
});

test("a page that says a refusal in its own words gets its code; anything else goes on to be said as it is", () => {
  assert.equal(refusedCode(new ApiError(409, "The page changed there since", "changed")), "changed");
  assert.equal(refusedCode(new ApiError(404, "gone")), "", "a refusal with no code is still one");
  for (const other of [new ApiError(0, "not reached"), new ApiError(500, "broke"), new TypeError("ours")]) {
    assert.throws(() => refusedCode(other), (thrown) => thrown === other);
  }
});
