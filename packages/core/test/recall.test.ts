import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  addProject, againRun, claimNextRun, conversationWords, CORE_MIGRATIONS, finishRun, firstTurn, openRequest, openWorld, readChat, readTurn, recallTerms, recentSessions, removeProject, searchChats,
  startSession, submitRun, trustProject, updateConversation, type World,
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

test("a version of a turn that was set aside is neither found nor read: only the one in use was said", (t) => {
  const { world, say } = open(t);
  const first = say("推荐一家餐厅", "云顶食府不错。");
  const { run } = againRun(world, first.turn, { requestId: "again-1" });
  claimNextRun(world, "home");
  finishRun(world, run.id, "home", { status: "completed", reply: "松间小馆不错。" });

  assert.deepEqual(searchChats(world, { query: "云顶食府", profiles: PROFILES }).hits, []);
  assert.deepEqual(searchChats(world, { query: "松间小馆", profiles: PROFILES }).hits.map((hit) => hit.turn), [run.id]);
  assert.equal(readChat(world, { turn: first.turn, profiles: PROFILES }), null);
  assert.deepEqual(readChat(world, { turn: run.id, profiles: PROFILES })?.turns.map((turn) => turn.reply), ["松间小馆不错。"]);
  // Nor is it among the words a note is made of.
  assert.deepEqual(conversationWords(world, first.conversation), { title: "推荐一家餐厅", session: false, turns: [{ said: "推荐一家餐厅", reply: "松间小馆不错。" }], cut: 0 });
});

test("one conversation gives three turns at most, or as many as the caller says", (t) => {
  const { world, say } = open(t);
  const talk = say("大阪 1", "好。");
  for (let index = 2; index <= 5; index += 1) say(`大阪 ${index}`, "好。", { in: talk.conversation });
  assert.equal(searchChats(world, { query: "大阪", profiles: PROFILES }).hits.length, 3);
  assert.deepEqual(searchChats(world, { query: "大阪", profiles: PROFILES, each: 1 }).hits.map((hit) => hit.lines[0]?.text), ["大阪 5"], "the newest");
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
  assert.deepEqual(around.turns[around.turns.length - 1], { turn: failed, at: around.turns[around.turns.length - 1].at, automationId: null, said: "七", reply: null, state: "failed", saidRest: null, replyRest: null });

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

/** A trusted project of this name, in a folder of its own. */
function projectNamed(t: TestContext, world: World, name: string): string {
  const dir = mkdtempSync(join(tmpdir(), "zirma-recall-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return trustProject(world, addProject(world, { path: dir, name }).id).id;
}

test("a turn of a development session or of a module's background work cannot be read by a caller that did not ask for sessions", (t) => {
  const { world, say } = open(t);
  const session = startSession(world, { projectId: projectNamed(t, world, "Shop"), title: "fix the build" });
  const coded = say("fix the build", "Fixed.", { in: session.id, profile: "assistant" });
  const job = say("Compile", "Compiled.", { profile: "notes-compile" });
  assert.equal(readChat(world, { turn: coded.turn, profiles: PROFILES }), null);
  assert.equal(readChat(world, { turn: job.turn, profiles: PROFILES }), null);
  assert.equal(firstTurn(world, session.id, { profiles: PROFILES }), null);
});

test("a caller that asks for development sessions finds and reads them, with their project; neither kind of profile reaches into the other", (t) => {
  const { world, say } = open(t);
  const session = startSession(world, { projectId: projectNamed(t, world, "Shop"), title: "compare the rivals" });
  const everyday = say("对手是谁", "你没说过。");
  const first = say("调查对手", "最像的是甲。", { in: session.id, profile: "developer" });
  const second = say("还有呢", "对手还有乙。", { in: session.id, profile: "developer" });
  const job = say("对手", "整理好了。", { profile: "notes-compile" });
  const SESSIONS = { profiles: [], sessions: ["developer"] };

  assert.deepEqual(searchChats(world, { query: "对手", profiles: PROFILES }).hits.map((hit) => [hit.turn, hit.project]), [[everyday.turn, null]]);
  assert.deepEqual(searchChats(world, { query: "对手", ...SESSIONS }).hits.map((hit) => [hit.turn, hit.project]), [[second.turn, "Shop"], [first.turn, "Shop"]]);
  assert.deepEqual(searchChats(world, { query: "对手", profiles: ["developer"], sessions: ["assistant"] }).hits, [], "a profile counts only on its own side");

  assert.equal(firstTurn(world, session.id, SESSIONS), first.turn);
  const part = readChat(world, { turn: second.turn, ...SESSIONS })!;
  assert.deepEqual([part.project, part.turns.map((turn) => turn.reply)], ["Shop", ["最像的是甲。", "对手还有乙。"]]);
  assert.equal(readChat(world, { turn: everyday.turn, ...SESSIONS }), null);
  assert.equal(readChat(world, { turn: job.turn, profiles: PROFILES, sessions: ["developer"] }), null);
});

test("the development sessions are listed by where they stand: the latest asked first, one not begun left out, by project when named", (t) => {
  const { world, say } = open(t);
  const shop = projectNamed(t, world, "Shop"), site = projectNamed(t, world, "my_site");
  const done = startSession(world, { projectId: shop, title: "rivals" });
  const failed = startSession(world, { projectId: site, title: "header" });
  startSession(world, { projectId: site, title: "never asked anything" });
  say("牙医", "好。");
  say("调查对手", "先列一张表。", { in: done.id, profile: "developer" });
  const last = say("写结论", `结论：${"很像。".repeat(200)}`, { in: done.id, profile: "developer" });
  const broke = say("改页头", null, { in: failed.id, profile: "developer" });
  const list = (project?: string) => recentSessions(world, { sessions: ["developer"], project });

  assert.deepEqual(list().map((one) => [one.title, one.project, one.turn, one.state]), [["header", "my_site", broke.turn, "failed"], ["rivals", "Shop", last.turn, "completed"]]);
  assert.equal(list()[0].reply, null);
  assert.deepEqual([list()[1].said, list()[1].reply!.length, list()[1].question], ["写结论", 301, null]);
  assert.deepEqual(list("shop").map((one) => one.title), ["rivals"], "case does not matter");
  assert.deepEqual(list("y_s").map((one) => one.title), ["header"]);
  assert.deepEqual(list("p_s"), [], "an underscore is only itself");
  assert.deepEqual(recentSessions(world, { sessions: [] }), []);

  // Archived, or its project taken off the list: it was still said.
  updateConversation(world, done.id, { archived: true });
  removeProject(world, shop);
  assert.deepEqual(list("Shop").map((one) => [one.title, one.archived]), [["rivals", true]]);
});

test("a session stands at the turn being worked on, not at one queued behind it, and says what it waits for the user to answer", (t) => {
  const world = openWorld(":memory:", CORE_MIGRATIONS);
  t.after(() => world.close());
  const session = startSession(world, { projectId: projectNamed(t, world, "Shop"), title: "deploy" });
  const ask = (requestId: string) => submitRun(world, { requestId, goal: requestId, profile: "developer", conversationId: session.id }).run.id;
  const stand = () => recentSessions(world, { sessions: ["developer"] }).map((one) => [one.turn, one.state, one.question])[0];
  const first = ask("first");
  assert.deepEqual(stand(), [first, "queued", null]);
  claimNextRun(world, "home");
  ask("second");
  assert.deepEqual(stand(), [first, "running", null]);
  openRequest(world, first, "home", { kind: "input", question: "Deploy to\nwhich region?", options: ["east", "west"] });
  assert.deepEqual(stand(), [first, "waiting_input", "Deploy to which region?"]);
});

test("the answer of the turn asked for may take the whole reading, a turn beside it only its share; both say where the rest is", (t) => {
  const { world, say } = open(t);
  const first = say("讲讲这本书", "字".repeat(5000));
  const second = say("再讲一本", "书".repeat(9000), { in: first.conversation });
  const whole = readChat(world, { turn: first.turn, profiles: PROFILES })!;
  assert.deepEqual(whole.turns.map((turn) => [turn.reply!.length, turn.saidRest, turn.replyRest]), [[5000, null, null]], "what fits is not cut");
  assert.equal(whole.later, true, "the next turn no longer fits, and is said to be there");
  const long = readChat(world, { turn: second.turn, profiles: PROFILES })!;
  assert.deepEqual(long.turns.map((turn) => [turn.reply!.length, turn.replyRest]), [[7996, 8000]]);
  const beside = readChat(world, { turn: second.turn, profiles: PROFILES, show: "earlier" })!;
  assert.deepEqual(beside.turns.map((turn) => [turn.reply!.length, turn.replyRest]), [[3000, 3005]]);
});

test("a long turn is read to its end, stretch by stretch, with nothing lost or said twice", (t) => {
  const { world, say } = open(t);
  // An emoji is two characters: at an odd place every even cut would go through the middle of one.
  const asked = `一${"😀".repeat(2500)}`, answered = `二${"🙂".repeat(9000)}结论`;
  const { turn } = say(asked, answered);
  const start = readChat(world, { turn, profiles: PROFILES })!.turns[0];
  assert.deepEqual([asked.slice(0, start.saidRest!), answered.slice(0, start.replyRest! - asked.length)], [start.said, start.reply]);

  const read = (from: number) => readTurn(world, { turn, from, profiles: PROFILES })!;
  let said = "", reply = "", from = 0, stretches = 0;
  for (let piece = read(0); piece.to > from; piece = read(from)) {
    assert.ok(`${piece.said ?? ""}${piece.reply ?? ""}`.isWellFormed() && piece.to - piece.from <= 8000);
    said += piece.said ?? ""; reply += piece.reply ?? "";
    from = piece.to; stretches += 1;
  }
  assert.deepEqual([said === asked, reply === answered, from, stretches], [true, true, asked.length + answered.length, 3]);
  assert.ok(read(start.replyRest!).reply!.startsWith("🙂"), "from where the answer was cut, only the answer");
  assert.equal(read(start.replyRest!).said, null);
  assert.deepEqual([read(99_999).said, read(99_999).reply], [null, null]);

  assert.equal(readTurn(world, { turn, from: 0, profiles: ["automation"] }), null, "only a turn that may be recalled");
  const brief = say("Write the morning brief", "Today: nothing.", { profile: "automation", automationId: "brief-1" });
  assert.deepEqual([readTurn(world, { turn: brief.turn, from: 0, profiles: PROFILES })!.said, readTurn(world, { turn: brief.turn, from: 7, profiles: PROFILES })!.reply], [null, "nothing."], "an automation's instruction is not something said");
});
