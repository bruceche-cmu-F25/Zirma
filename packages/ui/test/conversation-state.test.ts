import assert from "node:assert/strict";
import { test } from "node:test";
import { conversationState, mostPressing, type StatusOf } from "../src/shell/conversationState.ts";

const quiet: StatusOf = { attention: 0, busy: 0, unreadReplyId: null, lastState: "completed" };

test("a conversation's dot says the most pressing thing about it", () => {
  assert.equal(conversationState(quiet), "quiet");
  assert.equal(conversationState({ ...quiet, unreadReplyId: "r1" }), "unread");
  assert.equal(conversationState({ ...quiet, lastState: "failed", unreadReplyId: "r1" }), "failed", "the newest turn failed after an earlier reply");
  assert.equal(conversationState({ ...quiet, busy: 1, lastState: "running", unreadReplyId: "r1" }), "running");
  assert.equal(conversationState({ ...quiet, busy: 1, attention: 1, lastState: "waiting_input" }), "waiting");
  assert.equal(conversationState({ ...quiet, attention: 1, lastState: "interrupted" }), "waiting", "a run cut short waits on the user too");
  assert.equal(conversationState({ ...quiet, lastState: "cancelled" }), "quiet", "the user stopped it");
  assert.equal(conversationState({ attention: 0, busy: 0 }), "quiet", "an older home node sends neither field");
});

test("a folded project shows its most pressing session", () => {
  assert.equal(mostPressing([]), "quiet");
  assert.equal(mostPressing([quiet, { ...quiet, unreadReplyId: "r1" }, { ...quiet, lastState: "failed" }]), "failed");
  assert.equal(mostPressing([{ ...quiet, unreadReplyId: "r1" }, { ...quiet, busy: 1 }]), "running");
  assert.equal(mostPressing([{ ...quiet, busy: 1 }, { ...quiet, attention: 1 }, quiet]), "waiting");
});
