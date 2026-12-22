/** A calendar refusal said in the calendar's own words, by its shared reason and what it carries (refusals.md R2). */
import assert from "node:assert/strict";
import { test } from "node:test";

// api.ts names this window when it is first read; a test has none (as in client.test.ts).
(globalThis as { window?: unknown }).window ??= {};
const { ApiError } = await import("../src/api.ts");
const { failureText } = await import("../src/failure.ts");
const { alreadyGone, calendarRefusal } = await import("../src/shell/calendarRefusal.ts");
const { setLocale } = await import("@zirma/words/dict");

test("each calendar refusal in the calendar's words; anything else as it is", () => {
  setLocale("en");
  const said = (code: string, detail?: Record<string, unknown>) => failureText(calendarRefusal(new ApiError(409, "", code, detail ? { detail } : {}))).text;
  assert.equal(said("missing"), "That event is gone");
  assert.equal(said("no_permission"), "This calendar can’t be changed");
  assert.equal(said("no_permission", { organizer: false }), "Someone else organizes this");
  assert.equal(said("invalid", { field: "when" }), "End after start, two weeks at most");
  assert.equal(said("invalid", { field: "title" }), "Didn’t work: that isn’t valid", "an empty title is said like any refusal, not left without words");
  const broken = new TypeError("x");
  assert.equal(calendarRefusal(broken), broken);
  assert.equal(alreadyGone(new ApiError(404, "", "missing")), true);
  assert.equal(alreadyGone(new ApiError(409, "", "no_permission")), false);
});
