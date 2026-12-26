/** The receipts about facts (docs/design/memory.md 4.3): which recorded events are drawn as a line that can be
 * answered, and which records of the same write are left out of the list. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { CoreEvent } from "@zirma/protocol";
import { setLocale } from "@zirma/words/dict";
import { describeReceipt, listedReceipts, memoryReceipt } from "../src/conversation/receipts.ts";

let seq = 0;
const event = (kind: string, payload: Record<string, unknown>): CoreEvent => ({ seq: ++seq, id: `e${seq}`, at: "2026-11-28T09:00:00Z", kind, subject: null, runId: "run-1", actor: "alfred", payload });
const ABOUT = "zirma_notes/关于你";

test("a fact written, asked or forgotten is a line of its own; other notes events are not", () => {
  assert.deepEqual(memoryReceipt(event("note.remembered", { page: ABOUT, entry: "h1", fact: "12 月 3 日飞大阪" })), { how: "noted", fact: "12 月 3 日飞大阪", page: ABOUT, entry: "h1" });
  assert.deepEqual(memoryReceipt(event("note.forgotten", { page: ABOUT, entry: "h2", fact: "吃素" })), { how: "forgot", fact: "吃素", page: ABOUT, entry: "h2" });
  assert.deepEqual(
    memoryReceipt(event("note.suggested", { page: ABOUT, kind: "remember", id: "s1", fact: "护照 12 月到期", from: "来自一封邮件：机票确认" })),
    { how: "asked", fact: "护照 12 月到期", page: ABOUT, suggestion: "s1", from: "来自一封邮件：机票确认" },
  );
  // A fact that took another's place, or would: with the one it was.
  assert.deepEqual(memoryReceipt(event("note.remembered", { page: ABOUT, entry: "h3", fact: "住在北京", was: "住在上海" })), { how: "noted", fact: "住在北京", was: "住在上海", page: ABOUT, entry: "h3" });
  assert.deepEqual(
    memoryReceipt(event("note.suggested", { page: ABOUT, kind: "remember", id: "s4", fact: "例会在四点", was: "例会在三点", from: "来自一封邮件" })),
    { how: "asked", fact: "例会在四点", was: "例会在三点", page: ABOUT, suggestion: "s4", from: "来自一封邮件" },
  );
  // A suggestion to change a page, and one recorded before the fact was part of the event, stay plain.
  assert.equal(memoryReceipt(event("note.suggested", { page: "手冲", kind: "edit", id: "s2" })), null);
  assert.equal(memoryReceipt(event("note.suggested", { page: ABOUT, kind: "remember", id: "s3" })), null);
  assert.equal(memoryReceipt(event("todo.added", { title: "买机票" })), null);
});

test("one write is one line: the page's own records of it are not listed beside the fact", () => {
  const added = event("todo.added", { title: "订酒店" });
  const made = event("note.created", { page: ABOUT, id: ABOUT });
  const kept = event("note.kept", { page: ABOUT, entry: "h0", created: true });
  const edited = event("note.edited", { page: ABOUT });
  const noted = event("note.remembered", { page: ABOUT, entry: "h1", fact: "12 月 3 日飞大阪" });
  const other = event("note.created", { page: "旅行/大阪", id: "旅行/大阪" });
  assert.deepEqual(listedReceipts([added, made, kept, edited, noted, other]), [added, noted, other]);
  // Without a fact, nothing is left out.
  assert.deepEqual(listedReceipts([added, edited, other]), [added, edited, other]);
});

test("where a line cannot be drawn, the receipt still reads as what happened, in the user's language", () => {
  setLocale("zh");
  assert.equal(describeReceipt(event("note.remembered", { page: ABOUT, entry: "h1", fact: "12 月 3 日飞大阪" })), "记下了：12 月 3 日飞大阪");
  assert.equal(describeReceipt(event("note.forgotten", { page: ABOUT, entry: "h2", fact: "吃素" })), "忘掉了：吃素");
  assert.equal(describeReceipt(event("note.remembered", { page: ABOUT, entry: "h3", fact: "住在北京", was: "住在上海" })), "改成了：住在北京（原来：住在上海）");
  setLocale("en");
  assert.equal(describeReceipt(event("note.remembered", { page: ABOUT, entry: "h3", fact: "Lives in Berlin", was: "Lives in Rome" })), "Changed to: Lives in Berlin (was: Lives in Rome)");
  assert.equal(describeReceipt(event("note.suggested", { page: ABOUT, kind: "remember", id: "s1", fact: "Passport expires in December", from: "from a mail" })), "Note: Passport expires in December");
});
