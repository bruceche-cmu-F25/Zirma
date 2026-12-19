/** Conversations put in a note (docs/design/notes-links-chats.md §4): what a card says (the day it began and what was
 * first asked), how it is read (from the list as it is now, else asked of the home node once, gone when the home node
 * has none), and which conversations 「对话」 offers. Made-up conversations; no home node. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { setLocale } from "@zirma/words/dict";
import type { Conversation } from "@zirma/protocol";
import { chatDay, chatMatches, chatReader, chatSub, pickChats } from "../src/pages/note/chats.ts";

const NOW = new Date(2026, 11, 18, 12);
const conversation = (id: string, more: Partial<Conversation> = {}): Conversation => ({
  id, title: `Talk ${id}`, createdAt: new Date(2026, 11, 3, 9).toISOString(), updatedAt: new Date(2026, 11, 3, 10).toISOString(),
  archivedAt: null, firstGoal: null, ...more,
} as Conversation);

test("a card's line under its title says the day it began and what was first asked, on one line", () => {
  setLocale("zh");
  assert.equal(chatDay(new Date(2026, 11, 3).toISOString(), NOW), "12月3日");
  assert.match(chatDay(new Date(2025, 11, 3).toISOString(), NOW), /2025/, "another year's day says its year");
  const head = { id: "a", title: "年会", at: new Date(2026, 11, 3).toISOString(), asked: "年会去哪\n  好？", archived: false };
  assert.equal(chatSub(head).replace(chatDay(head.at), "<day>"), "<day> · 你问：年会去哪 好？");
  assert.equal(chatSub({ ...head, asked: null }), chatDay(head.at), "nothing asked yet: the day alone");
  setLocale("en");
  assert.match(chatSub(head), /· You asked: 年会去哪 好？$/);
});

test("a card reads its conversation from the list as it is now, and asks the home node only for one not listed, once", async () => {
  let listed = [conversation("a")];
  const asked: string[] = [];
  const read = chatReader(() => listed, async (id) => {
    asked.push(id);
    return id === "old" ? conversation("old", { archivedAt: "2026-12-01T00:00:00Z", firstGoal: "first words" }) : null;
  });
  assert.equal((await read("a"))?.title, "Talk a");
  listed = [conversation("a", { title: "Renamed" })];
  assert.equal((await read("a"))?.title, "Renamed", "follows a rename");
  const old = await read("old");
  assert.deepEqual([old?.archived, old?.asked], [true, "first words"], "an archived one still reads");
  assert.equal(await read("gone"), null, "one the home node does not have is gone");
  await read("old");
  await read("gone");
  assert.deepEqual(asked, ["old", "gone"], "each asked once");
});

test("a request that failed is asked again the next time", async () => {
  let fail = true;
  const read = chatReader(() => [], async (id) => { if (fail) throw new Error("offline"); return conversation(id); });
  await assert.rejects(read("x"));
  fail = false;
  assert.equal((await read("x"))?.id, "x");
});

test("「对话」 offers the everyday conversations, the latest first: no development sessions, automations or archived ones", () => {
  const list = pickChats([
    conversation("old", { updatedAt: "2026-12-01T00:00:00Z" }),
    conversation("new", { updatedAt: "2026-12-17T00:00:00Z" }),
    conversation("dev", { projectId: "p1" }),
    conversation("auto", { automationOnly: true }),
    conversation("put-away", { archivedAt: "2026-12-10T00:00:00Z" }),
  ]);
  assert.deepEqual(list.map((one) => one.id), ["new", "old"]);
  assert.ok(chatMatches({ id: "a", title: "年会去哪", updatedAt: "" }, "年会"));
  assert.ok(!chatMatches({ id: "a", title: "年会去哪", updatedAt: "" }, "预算"));
});
