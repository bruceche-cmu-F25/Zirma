import assert from "node:assert/strict";
import { test } from "node:test";
import { doingOf, doingSender } from "../src/doing.ts";
import type { Doing } from "../src/protocol.ts";

const update = (type: string, extra: Record<string, unknown> = {}) =>
  ({ type: "message_update", message: { role: "assistant" }, assistantMessageEvent: { type, ...extra } });

test("the stream says what the model is doing before anything shows", () => {
  assert.deepEqual(doingOf({ type: "turn_start" }), { kind: "waiting" }, "a model call begins: its answer is not back yet");
  assert.deepEqual(doingOf(update("thinking_start")), { kind: "thinking" });
  const call = update("toolcall_start", { contentIndex: 1, partial: { content: [{ type: "thinking" }, { type: "toolCall", name: "note_remember" }] } });
  assert.deepEqual(doingOf(call), { kind: "tool", name: "note_remember" }, "the core gives its own tools' labels");
  assert.deepEqual(doingOf(call, () => "Remember"), { kind: "tool", name: "note_remember", label: "Remember" });
  assert.equal(doingOf(update("toolcall_start", { contentIndex: 0, partial: { content: [{ type: "toolCall" }] } })), null, "no name yet");
  assert.equal(doingOf(update("text_delta")), null, "words show themselves");
  assert.equal(doingOf(update("thinking_delta")), null);
  assert.equal(doingOf({ type: "message_update", message: { role: "user" }, assistantMessageEvent: { type: "thinking_start" } }), null);
  assert.equal(doingOf({ type: "tool_execution_start" }), null, "a running tool is its step");
});

test("only a change is sent", () => {
  const sent: Doing[] = [];
  const tell = doingSender((doing) => sent.push(doing));
  for (const doing of [{ kind: "waiting" }, null, { kind: "thinking" }, { kind: "thinking" }, { kind: "tool", name: "a" }, { kind: "tool", name: "b" }, { kind: "waiting" }] as const) tell(doing);
  assert.deepEqual(sent.map((doing) => doing.kind === "tool" ? doing.name : doing.kind), ["waiting", "thinking", "a", "b", "waiting"]);
});
