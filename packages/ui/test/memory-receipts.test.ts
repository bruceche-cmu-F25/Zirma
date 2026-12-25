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
  setLocale("en");
  assert.equal(describeReceipt(event("note.suggested", { page: ABOUT, kind: "remember", id: "s1", fact: "Passport expires in December", from: "from a mail" })), "Note: Passport expires in December");
});

test("a proposal's line says where it waits; what became of an older one while the turn ran is not a line", () => {
  setLocale("zh");
  const opened = event("proposal.opened", { proposalId: "p2", title: "世界观的草稿", quiet: true });
  const withdrawn = event("proposal.expired", { proposalId: "p1", title: "世界观的草稿" });
  const replaced = event("proposal.decided", { proposalId: "p1", title: "世界观的草稿", decision: "revise" });
  assert.deepEqual(listedReceipts([withdrawn, replaced, opened]), [opened]);
  // A quiet one waits where its module shows it, not in the inbox.
  assert.equal(describeReceipt(opened), "提议：「世界观的草稿」");
  assert.equal(describeReceipt(event("proposal.opened", { proposalId: "p3", title: "周五的会" })), "提议：「周五的会」，在「今天」里等你决定");
});

test("a theme's own words kept are one line; the list of goals read again is none", () => {
  setLocale("en");
  const worded = event("goal.worded", { goal: "g1", sentence: "Write it from scratch", was: "", page: "Learning/ML" });
  const records = [event("goal.updated", { id: "g1" }), event("note.edited", { page: "Learning/ML" }), event("goal.indexed", {})];
  const found = event("goal.found", { goal: "g1", items: [{ ref: "page:a", name: "A", at: "" }, { ref: "page:b", name: "B", at: "" }] });
  assert.deepEqual(listedReceipts([...records, worded, found]), [worded, found]);
  for (const one of [worded, found, event("goal.found", { goal: "g1", items: [] })])
    assert.notEqual(describeReceipt(one), one.kind, `${one.kind} is said in words`);
});
