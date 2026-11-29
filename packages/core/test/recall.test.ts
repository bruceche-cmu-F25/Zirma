import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  addProject, claimNextRun, CORE_MIGRATIONS, finishRun, openWorld, readChat, recallTerms, searchChats, startSession, submitRun,
  trustProject, updateConversation, type World,
} from "../src/index.ts";

const PROFILES = ["assistant", "automation"];
const DAY = 24 * 60 * 60 * 1000;

function open(t: TestContext): { world: World; say: (goal: string, reply: string | null, options?: { in?: string; profile?: string; automationId?: string }) => { turn: string; conversation: string } } {
  const world = openWorld(":memory:", CORE_MIGRATIONS);
  t.after(() => world.close());
  let now = Date.UTC(2026, 10, 1, 9, 0, 0);
  let count = 0;
  return {
    world,
    // One finished exchange, a day after the one before.
    say(goal, reply, options = {}) {
      now += DAY;
      const { run } = submitRun(world, { requestId: `turn-${++count}`, goal, profile: options.profile ?? "assistant", conversationId: options.in, automationId: options.automationId, now });
      claimNextRun(world, "home", { now });
      finishRun(world, run.id, "home", reply === null ? { status: "failed", error: "engine_failed" } : { status: "completed", reply }, { now });
      return { turn: run.id, conversation: run.conversationId };
    },
  };
}

test("an earlier turn is found by a word of two Chinese characters, in what the user wrote or in the answer, newest first", (t) => {
  const { world, say } = open(t);
  const trip = say("我 12 月 3 日飞大阪，帮我记一下要带的东西", "好，护照、充电器、日元现金。");
  const food = say("推荐一家餐厅", "上次你说想去大阪，那里的「鮨 さえ㐂」可以提前订。");
  say("今天天气怎么样", "晴，12 度。");

  const found = searchChats(world, { query: "大阪", profiles: PROFILES });
  assert.equal(found.partial, false);
  assert.deepEqual(found.hits.map((hit) => hit.turn), [food.turn, trip.turn]);
  assert.deepEqual(found.hits[1].lines, [{ by: "user", text: "我 12 月 3 日飞大阪，帮我记一下要带的东西" }]);
  assert.deepEqual(found.hits[0].lines.map((line) => line.by), ["assistant"]);
  assert.equal(found.hits[1].conversationId, trip.conversation);
  assert.equal(found.hits[1].title, "我 12 月 3 日飞大阪，帮我记一下要带的东西");
  assert.equal(found.hits[1].automationId, null);

  assert.deepEqual(searchChats(world, { query: "京都", profiles: PROFILES }), { hits: [], partial: false });
  assert.deepEqual(searchChats(world, { query: "  ", profiles: PROFILES }).hits, []);
});

test("the conversation being held is left out, an archived one is still found", (t) => {
  const { world, say } = open(t);
  const old = say("牙医约在周四下午", "记下了。");
  const now = say("牙医是哪天来着", "我找找。");
  updateConversation(world, old.conversation, { archived: true });

  const found = searchChats(world, { query: "牙医", profiles: PROFILES, except: now.conversation });
  assert.deepEqual(found.hits.map((hit) => hit.turn), [old.turn]);
  assert.equal(found.hits[0].archived, true);
  assert.equal(searchChats(world, { query: "牙医", profiles: PROFILES }).hits.length, 2, "with no conversation to leave out, both");
});

test("every word must be in the same turn; when no turn has all, the ones with the most are given as partial", (t) => {
  const { world, say } = open(t);
  const both = say("Book the Osaka flight for December", "Done: KIX, December 3.");
  const one = say("What is the weather in Osaka", "Mild.");
  say("Remind me about the dentist", "Thursday.");

  assert.deepEqual(searchChats(world, { query: "osaka december", profiles: PROFILES }).hits.map((hit) => hit.turn), [both.turn], "case does not matter for Latin letters");
  const partial = searchChats(world, { query: "Osaka hotel", profiles: PROFILES });
  assert.equal(partial.partial, true);
  assert.deepEqual(partial.hits.map((hit) => hit.turn), [one.turn, both.turn]);
  assert.deepEqual(recallTerms("大阪，机票 “Osaka” osaka"), ["大阪", "机票", "osaka"]);
});

test("a word is taken literally: % and _ match themselves", (t) => {
  const { world, say } = open(t);
  const percent = say("打了 100% 的折", "不可能。");
  say("打了 1000 的折", "也不可能。");
  assert.deepEqual(searchChats(world, { query: "100%", profiles: PROFILES }).hits.map((hit) => hit.turn), [percent.turn]);
  assert.deepEqual(searchChats(world, { query: "_", profiles: PROFILES }).hits, []);
});

test("a development session, a module's background work and an automation's own instruction are never found; an automation's result is", (t) => {
  const { world, say } = open(t);
  const dir = mkdtempSync(join(tmpdir(), "zirma-recall-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const project = addProject(world, { path: dir });
  trustProject(world, project.id);
  const session = startSession(world, { projectId: project.id, title: "refactor the parser" });
  // Whatever a session's turn ran under, it is the project's.
  say("refactor the parser for quarterly numbers", "Done.", { in: session.id, profile: "developer" });
  say("quarterly numbers again", "Done.", { in: session.id, profile: "assistant" });
  say("Compile the notes about quarterly numbers", "Compiled.", { profile: "notes-compile" });
  const brief = say("Write the morning brief with quarterly numbers", "Today: the board meets at 10.", { profile: "automation", automationId: "brief-1" });
  const again = say("Write the morning brief with quarterly numbers", "Today: quarterly numbers are due.", { in: brief.conversation, profile: "automation", automationId: "brief-1" });

  const found = searchChats(world, { query: "quarterly", profiles: PROFILES });
  assert.deepEqual(found.hits.map((hit) => hit.turn), [again.turn], "only the result that says it, not the instruction repeated at every firing");
  assert.equal(found.hits[0].automationId, "brief-1");
  assert.deepEqual(found.hits[0].lines, [{ by: "assistant", text: "Today: quarterly numbers are due." }]);
  assert.deepEqual(searchChats(world, { query: "quarterly", profiles: [] }).hits, []);
});

test("a long answer is searched past its preview, and the line that matched is cut around the word", (t) => {
  const { world, say } = open(t);
  const long = say("讲讲这本书", `${"前言。".repeat(1500)}作者的结论是慢慢来比较快。${"后记。".repeat(200)}`);
  const found = searchChats(world, { query: "慢慢来", profiles: PROFILES });
  assert.deepEqual(found.hits.map((hit) => hit.turn), [long.turn]);
  const line = found.hits[0].lines[0].text;
  assert.match(line, /^….*慢慢来比较快.*…$/);
  assert.ok(line.length <= 202, `one line, not the whole answer (${line.length})`);
});

test("one conversation gives at most three turns, so others are not crowded out", (t) => {
  const { world, say } = open(t);
  const other = say("猫粮买哪种", "看成分表。");
  const first = say("猫粮 1", "好。");
  for (let index = 2; index <= 6; index += 1) say(`猫粮 ${index}`, "好。", { in: first.conversation });
  const found = searchChats(world, { query: "猫粮", profiles: PROFILES });
  assert.equal(found.hits.filter((hit) => hit.conversationId === first.conversation).length, 3);
  assert.equal(found.hits[found.hits.length - 1].turn, other.turn);
});

test("a conversation is read around a turn, and on from it in either direction, in one unbroken piece", (t) => {
  const { world, say } = open(t);
  const first = say("一", "回一");
  const ids = [first.turn, ...["二", "三", "四", "五", "六"].map((word) => say(word, `回${word}`, { in: first.conversation }).turn)];
  const failed = say("七", null, { in: first.conversation }).turn;

  const around = readChat(world, { turn: ids[3], profiles: PROFILES })!;
  assert.equal(around.conversationId, first.conversation);
  assert.deepEqual(around.turns.map((turn) => turn.said), ["二", "三", "四", "五", "六", "七"]);
  assert.deepEqual([around.earlier, around.later], [true, false]);
  assert.deepEqual(around.turns[around.turns.length - 1], { turn: failed, at: around.turns[around.turns.length - 1].at, automationId: null, said: "七", reply: null, state: "failed" });

  const earlier = readChat(world, { turn: ids[1], profiles: PROFILES, show: "earlier" })!;
  assert.deepEqual(earlier.turns.map((turn) => turn.reply), ["回一"]);
  assert.deepEqual([earlier.earlier, earlier.later], [false, true]);
  assert.deepEqual(readChat(world, { turn: ids[0], profiles: PROFILES, show: "earlier" })!.turns, []);
  assert.deepEqual(readChat(world, { turn: ids[4], profiles: PROFILES, show: "later" })!.turns.map((turn) => turn.said), ["六", "七"]);

  // A bound: the turn itself always, then the nearest that fit, never a gap.
  const tight = readChat(world, { turn: ids[3], profiles: PROFILES, chars: 9 })!;
  assert.deepEqual(tight.turns.map((turn) => turn.said), ["二", "三", "四"]);
  assert.deepEqual([tight.earlier, tight.later], [true, true]);
  assert.deepEqual(readChat(world, { turn: ids[3], profiles: PROFILES, chars: 1 })!.turns.map((turn) => turn.said), ["四"]);
  assert.deepEqual(readChat(world, { turn: ids[3], profiles: PROFILES, show: "later", chars: 6 })!.turns.map((turn) => turn.said), ["五", "六"]);

  assert.equal(readChat(world, { turn: "nope", profiles: PROFILES }), null);
});

test("a turn of a development session or of a module's background work cannot be read", (t) => {
  const { world, say } = open(t);
  const dir = mkdtempSync(join(tmpdir(), "zirma-recall-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const project = addProject(world, { path: dir });
  trustProject(world, project.id);
  const session = startSession(world, { projectId: project.id, title: "fix the build" });
  const coded = say("fix the build", "Fixed.", { in: session.id, profile: "assistant" });
  const job = say("Compile", "Compiled.", { profile: "notes-compile" });
  assert.equal(readChat(world, { turn: coded.turn, profiles: PROFILES }), null);
  assert.equal(readChat(world, { turn: job.turn, profiles: PROFILES }), null);
});

test("an answer longer than one turn's share is cut, and said to be", (t) => {
  const { world, say } = open(t);
  const long = say("讲讲这本书", "字".repeat(5000));
  const part = readChat(world, { turn: long.turn, profiles: PROFILES })!;
  assert.equal(part.turns[0].reply, `${"字".repeat(3000)}… (cut)`);
});
