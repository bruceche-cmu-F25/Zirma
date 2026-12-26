/** The worker's stream-to-thought reading (docs/design/thinking.md §4.6), on made-up streams shaped like the engine
 * library's: `message_update` events carrying `thinking_start` / `thinking_delta` / `thinking_end`, then `message_end`. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Thought } from "../src/protocol.ts";
import { thoughtReader, type ThoughtEvent } from "../src/thoughts.ts";

type Block = { type: string; thinking?: string; text?: string; redacted?: boolean; name?: string };
const update = (type: string, contentIndex: number, content: Block[], extra: Record<string, unknown> = {}): ThoughtEvent =>
  ({ type: "message_update", message: { role: "assistant", content }, assistantMessageEvent: { type, contentIndex, partial: { content }, ...extra } });
const ended = (content: Block[]): ThoughtEvent => ({ type: "message_end", message: { role: "assistant", content } });

/** A reader on a clock the test moves: `at(ms)` sets the time the next events happen at. */
function reading() {
  const told: Thought[] = [];
  let now = 1_000;
  const reader = thoughtReader((thought) => told.push(thought), () => now);
  return { told, reader, at: (ms: number) => { now = 1_000 + ms; } };
}

test("a thought is told once, when it ends, whole, with how long it took", () => {
  const { told, reader, at } = reading();
  reader.read({ type: "turn_start" });
  reader.read(update("thinking_start", 0, [{ type: "thinking", thinking: "" }]));
  at(400);
  reader.read(update("thinking_delta", 0, [{ type: "thinking", thinking: "Look " }], { delta: "Look " }));
  at(900);
  reader.read(update("thinking_delta", 0, [{ type: "thinking", thinking: "Look first." }], { delta: "first." }));
  assert.deepEqual(told, [], "nothing while it is being written");
  at(1200);
  reader.read(update("thinking_end", 0, [{ type: "thinking", thinking: "Look first." }], { content: "Look first." }));
  assert.deepEqual(told, [{ text: "Look first.", ms: 1200 }]);
  reader.read(update("text_start", 1, [{ type: "thinking", thinking: "Look first." }, { type: "text", text: "" }]));
  reader.read(update("text_delta", 1, [{ type: "thinking", thinking: "Look first." }, { type: "text", text: "Hi" }], { delta: "Hi" }));
  reader.read(ended([{ type: "thinking", thinking: "Look first." }, { type: "text", text: "Hi" }]));
  reader.end();
  assert.equal(told.length, 1, "the answer's end and the turn's end tell nothing twice");
});

test("a turn's thoughts come in order: one per stretch of thinking, across the model's answers", () => {
  const { told, reader, at } = reading();
  // First answer: a thought, then a tool call.
  reader.read(update("thinking_start", 0, [{ type: "thinking", thinking: "" }]));
  at(2000);
  reader.read(update("thinking_end", 0, [{ type: "thinking", thinking: "Read the file." }], { content: "Read the file." }));
  reader.read(update("toolcall_start", 1, [{ type: "thinking", thinking: "Read the file." }, { type: "toolCall", name: "read" }]));
  reader.read(ended([{ type: "thinking", thinking: "Read the file." }, { type: "toolCall", name: "read" }]));
  reader.read({ type: "tool_execution_start" });
  // What a tool returned is a message too, and none of the model's.
  reader.read({ type: "message_end", message: { role: "toolResult", content: [{ type: "text", text: "contents" }] } });
  // Second answer: two thoughts around some words.
  at(5000);
  reader.read(update("thinking_start", 0, [{ type: "thinking", thinking: "" }]));
  at(5300);
  reader.read(update("thinking_end", 0, [{ type: "thinking", thinking: "Now answer." }], { content: "Now answer." }));
  reader.read(update("text_delta", 1, [{ type: "thinking", thinking: "Now answer." }, { type: "text", text: "So" }], { delta: "So" }));
  at(6000);
  reader.read(update("thinking_start", 2, [{ type: "thinking", thinking: "Now answer." }, { type: "text", text: "So" }, { type: "thinking", thinking: "" }]));
  at(6100);
  reader.read(update("thinking_end", 2, [{ type: "thinking", thinking: "Now answer." }, { type: "text", text: "So" }, { type: "thinking", thinking: "Wait." }], { content: "Wait." }));
  assert.deepEqual(told, [{ text: "Read the file.", ms: 2000 }, { text: "Now answer.", ms: 300 }, { text: "Wait.", ms: 100 }]);
});

test("a thought the provider hid is told hidden, without the placeholder the library puts in its place", () => {
  const { told, reader, at } = reading();
  const hidden = [{ type: "thinking", thinking: "[Reasoning redacted]", redacted: true }];
  // Whole at its start, with no deltas.
  reader.read(update("thinking_start", 0, hidden));
  at(15);
  reader.read(update("thinking_end", 0, hidden, { content: "[Reasoning redacted]" }));
  assert.deepEqual(told, [{ text: "", ms: 15, hidden: true }]);

  // Marked only while it streams: still hidden at its end, whatever was written before the mark.
  at(100);
  reader.read(update("thinking_start", 0, [{ type: "thinking", thinking: "" }]));
  reader.read(update("thinking_delta", 0, [{ type: "thinking", thinking: "abc" }], { delta: "abc" }));
  at(180);
  reader.read(update("thinking_end", 0, [{ type: "thinking", thinking: "[Reasoning redacted]", redacted: true }], { content: "[Reasoning redacted]" }));
  assert.deepEqual(told[1], { text: "", ms: 80, hidden: true });
});

test("a model that thinks without handing over words has a thought with none", () => {
  const { told, reader, at } = reading();
  reader.read(update("thinking_start", 0, [{ type: "thinking", thinking: "" }]));
  at(9000);
  reader.read(update("thinking_end", 0, [{ type: "thinking", thinking: "" }], { content: "" }));
  assert.deepEqual(told, [{ text: "", ms: 9000 }]);
});

test("a turn stopped in the middle of a thought tells what there is of it", () => {
  // The answer ends as it stands (stopped, or the provider failed): no `thinking_end` ever comes.
  const stopped = reading();
  stopped.reader.read(update("thinking_start", 0, [{ type: "thinking", thinking: "" }]));
  stopped.reader.read(update("thinking_delta", 0, [{ type: "thinking", thinking: "Half a thou" }], { delta: "Half a thou" }));
  stopped.at(7000);
  stopped.reader.read(ended([{ type: "thinking", thinking: "Half a thou" }]));
  assert.deepEqual(stopped.told, [{ text: "Half a thou", ms: 7000 }]);
  stopped.reader.end();
  assert.equal(stopped.told.length, 1);

  // Not even the answer's end arrives: the turn's end tells it, from the words that streamed.
  const cut = reading();
  cut.reader.read(update("thinking_start", 0, [{ type: "thinking", thinking: "" }]));
  cut.reader.read(update("thinking_delta", 0, [], { delta: "Only " }));
  cut.reader.read(update("thinking_delta", 0, [], { delta: "this" }));
  cut.at(250);
  cut.reader.end();
  assert.deepEqual(cut.told, [{ text: "Only this", ms: 250 }]);
});

test("what is not the model's thinking tells nothing", () => {
  const { told, reader } = reading();
  reader.read({ type: "message_update", message: { role: "user", content: "words" }, assistantMessageEvent: { type: "thinking_start", contentIndex: 0 } });
  reader.read(update("thinking_delta", 0, [{ type: "thinking", thinking: "stray" }], { delta: "stray" }));
  reader.read(update("thinking_end", 0, [{ type: "thinking", thinking: "stray" }], { content: "stray" }));
  reader.read(update("text_delta", 0, [{ type: "text", text: "Hello" }], { delta: "Hello" }));
  reader.read(ended([{ type: "text", text: "Hello" }]));
  reader.end();
  assert.deepEqual(told, [], "an end without a start, and words, are no thought");
});

test("a stream that never closed a thought ends it where the next begins", () => {
  const { told, reader, at } = reading();
  reader.read(update("thinking_start", 0, [{ type: "thinking", thinking: "" }]));
  reader.read(update("thinking_delta", 0, [{ type: "thinking", thinking: "one" }], { delta: "one" }));
  at(50);
  reader.read(update("thinking_start", 1, [{ type: "thinking", thinking: "one" }, { type: "thinking", thinking: "" }]));
  at(80);
  reader.read(update("thinking_end", 1, [{ type: "thinking", thinking: "one" }, { type: "thinking", thinking: "two" }], { content: "two" }));
  assert.deepEqual(told, [{ text: "one", ms: 50 }, { text: "two", ms: 30 }]);
});

test("a thought's words so far are said while it is written, each time more come, and never after it is told", () => {
  const heard: string[] = [];
  const reader = thoughtReader((thought) => heard.push(`told: ${thought.hidden ? "(hidden)" : thought.text}`), () => 0, (text) => heard.push(text));
  reader.read(update("thinking_start", 0, [{ type: "thinking", thinking: "" }]));
  reader.read(update("thinking_delta", 0, [{ type: "thinking", thinking: "Look " }], { delta: "Look " }));
  // The answer's own copy of the thought is what is said; without one, what has streamed.
  reader.read(update("thinking_delta", 0, [], { delta: "first." }));
  // Nothing new, or words for another place in the answer: nothing is said.
  reader.read(update("thinking_delta", 0, [{ type: "thinking", thinking: "Look first." }], { delta: "" }));
  reader.read(update("thinking_delta", 3, [{ type: "thinking", thinking: "stray" }], { delta: "stray" }));
  reader.read(update("text_delta", 1, [{ type: "thinking", thinking: "Look first." }, { type: "text", text: "Hi" }], { delta: "Hi" }));
  reader.read(update("thinking_end", 0, [{ type: "thinking", thinking: "Look first." }], { content: "Look first." }));
  reader.read(update("thinking_delta", 0, [{ type: "thinking", thinking: "Look first. And" }], { delta: " And" }));
  // A thought with no words that can be read says none while it lasts.
  reader.read(update("thinking_start", 1, [{ type: "thinking", thinking: "Look first." }, { type: "thinking", thinking: "[placeholder]", redacted: true }]));
  reader.read(update("thinking_end", 1, [{ type: "thinking", thinking: "Look first." }, { type: "thinking", thinking: "[placeholder]", redacted: true }], { content: "[placeholder]" }));
  // The next thought starts from nothing.
  reader.read(update("thinking_start", 2, []));
  reader.read(update("thinking_delta", 2, [], { delta: "Then" }));
  reader.end();
  assert.deepEqual(heard, ["Look ", "Look first.", "told: Look first.", "told: (hidden)", "Then", "told: Then"]);
});
