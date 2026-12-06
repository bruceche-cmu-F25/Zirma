import assert from "node:assert/strict";
import { test } from "node:test";
import { crashLine } from "../src/shell/crashLine.ts";

test("a part that failed to draw is logged as one [zirma] line with the stack and the components it went through", () => {
  const error = new TypeError("Cannot convert undefined or null to object");
  const line = crashLine("the panel", error, "\n    at ConversationHead\n    at Conversation\n");
  assert.ok(line.startsWith("[zirma] the panel failed to draw: TypeError: Cannot convert undefined or null to object"));
  assert.ok(line.includes("at ConversationHead"), "the component path is kept");
  assert.ok(line.endsWith("at Conversation"));
  assert.equal(crashLine("the window", "boom"), "[zirma] the window failed to draw: boom");
});
