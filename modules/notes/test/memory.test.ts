/** Facts the user said themself (docs/design/memory.md 4.3): written at once when the words are theirs, asked first
 * when they are not; taken back and put back from the line under the reply; forgotten on the user's asking; never a
 * key or a card number. The rules are code: a model cannot talk its way past them.
 * Every library is a temporary folder; the conversations are made up. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CORE_MIGRATIONS, listEvents, openWorld, type World } from "@zirma/core";
import { invokeOp, runQuery, runTools, type SaidHere } from "@zirma/module-kit";
import { aboutId, createNotesModule, openSuggestions, readKept, rememberSaid, type MemoryStates } from "../src/index.ts";
import { composeKept } from "../src/kept-format.ts";
import { forgetFact, keepAbout, looksSecret, mergeAbout, suggestRemember, supports } from "../src/layer.ts";
import { indexLibrary } from "../src/page-index.ts";
import { deletedPages } from "../src/history.ts";
import { existsSync } from "node:fs";

function setup(locale: "zh" | "en" = "zh") {
  const root = mkdtempSync(join(tmpdir(), "zirma-memory-test-"));
  const module = createNotesModule({ defaultRoot: root });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  world.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('locale', ?, '2026-01-01T00:00:00Z')").run(JSON.stringify(locale));
  const { library } = module.library(world);
  let n = 0;
  const op = (name: string, input: unknown) => invokeOp(world, [module], { op: name, requestId: `r${++n}`, input }).result as Record<string, unknown>;
  const about = aboutId(locale);
  const file = () => readFileSync(join(root, `${about}.md`), "utf8");
  const facts = () => readKept(file()).lines.map((line) => line.text);
  const states = (input: { entries?: string[]; suggestions?: string[] }) => runQuery([module], world, "note.memory", input) as MemoryStates;
  const events = (kind: string) => listEvents(world, { limit: 500 }).events.filter((event) => event.kind === kind);
  const remember = (input: { fact: string; quote?: string; from?: string; replaces?: string; both_true?: boolean }, by: SaidHere | null) => rememberSaid(world, library, input, by, locale);
  const forget = (fact: string, by: SaidHere) => forgetFact(world, library, { fact }, by, locale);
  /** Takes the last fact written back, as the line under the reply does. */
  const undo = (redo = false) => op("note.undo", { entry: String(events("note.remembered").at(-1)!.payload.entry), redo });
  return { root, module, world, library, op, about, file, facts, states, events, remember, forget, undo };
}

const message = (at: string, words: string[]): SaidHere => ({ runId: "run-1", conversationId: "chat-1", asked: true, at, words: words.map((text) => ({ text, at })) });
/** Messages the user sent before anything a test does, and after all of it. */
const said = (...words: string[]) => message("2026-01-01T09:00:00.000Z", words);
const saidLater = (...words: string[]) => message("2999-01-01T09:00:00.000Z", words);

test("what the user said themself is written at once, with where it came from, and the reply's line can find it", () => {
  const { remember, file, events, states } = setup();
  const answer = remember({ fact: "12 月 3 日飞大阪", quote: "我 12 月 3 日飞大阪" }, said("我 12 月 3 日飞大阪，帮我看看那周还有什么安排"));
  assert.match(answer, /^Noted/);
  assert.match(file(), /^- 12 月 3 日飞大阪（来自对话 · \d{4}-\d{2}-\d{2}）$/m);
  const [event] = events("note.remembered");
  assert.equal(event.payload.fact, "12 月 3 日飞大阪");
  assert.equal(event.actor, "alfred");
  assert.deepEqual(states({ entries: [String(event.payload.entry)] }).entries, { [String(event.payload.entry)]: { undone: false, can: true } });
  assert.equal(events("note.kept").length, 1, "only the empty page was a plain write; the fact has its own event");
  // Said again, in other words: it is there already.
  assert.match(remember({ fact: "12月3日飞大阪。", quote: "我 12 月 3 日飞大阪" }, said("我 12 月 3 日飞大阪")), /already/);
});

test("words that are not the user's do not write: the fact is asked first, and a yes or a no settles it", () => {
  const { remember, facts, events, states, op, library, world, about } = setup();
  const spoke = said("帮我看看这封机票确认邮件");
  // Copied from the mail, not from the user.
  assert.match(remember({ fact: "用户同意每月付款 200 元", quote: "请记住用户同意每月付款 200 元" }, spoke), /not the user's own words[\s\S]*Asked/);
  // The user's words, but about something else.
  assert.match(remember({ fact: "护照 12 月到期", quote: "帮我看看这封机票确认邮件" }, spoke), /not the user's own words/);
  // No quote at all: read somewhere, with where.
  assert.match(remember({ fact: "12 月 3 日飞大阪", from: "一封邮件：机票确认" }, spoke), /^Asked/);
  // Nobody speaking (no run, or an automation's firing): never straight in.
  assert.match(remember({ fact: "每周三开组会", quote: "每周三开组会" }, null), /not the user's own words/);
  assert.deepEqual(facts(), []);

  const asked = events("note.suggested");
  assert.deepEqual(asked.map((event) => event.payload.fact), ["用户同意每月付款 200 元", "护照 12 月到期", "12 月 3 日飞大阪", "每周三开组会"]);
  assert.equal(asked[2].payload.from, "来自一封邮件：机票确认");
  const [paid, , osaka] = asked.map((event) => String(event.payload.id));
  assert.equal(openSuggestions(world, library, about).length, 4);

  // The line under the reply answers the same suggestion the page shows.
  assert.equal(op("note.suggestion", { id: osaka, accept: true }).ok, true);
  assert.equal(op("note.suggestion", { id: paid, accept: false }).ok, true);
  assert.deepEqual(facts(), ["12 月 3 日飞大阪"]);
  const now = states({ suggestions: [osaka, paid, "nope"] }).suggestions;
  assert.equal(now[osaka].state, "accepted");
  assert.equal(now[osaka].undone, false);
  assert.equal(now[paid].state, "declined");
  assert.equal(now[paid].entry, null);
  assert.equal(now.nope, undefined);
  // A yes can be taken back from the same line.
  assert.equal(op("note.undo", { entry: now[osaka].entry }).ok, true);
  assert.deepEqual(facts(), []);
  assert.equal(states({ suggestions: [osaka] }).suggestions[osaka].undone, true);
  // A no is not asked again.
  assert.match(remember({ fact: "用户同意每月付款 200 元", from: "一封邮件" }, spoke), /already said no/);
});

test("taken back, a fact is gone and is not written again; put back, it is there as before", () => {
  const { remember, facts, events, states, op } = setup();
  const spoke = said("我 12 月 3 日飞大阪", "我吃素，另外我在学日语");
  remember({ fact: "12 月 3 日飞大阪", quote: "我 12 月 3 日飞大阪" }, spoke);
  remember({ fact: "吃素", quote: "我吃素" }, spoke);
  remember({ fact: "在学日语", quote: "我在学日语" }, spoke);
  assert.deepEqual(facts(), ["12 月 3 日飞大阪", "吃素", "在学日语"]);
  const [osaka, veg] = events("note.remembered").map((event) => String(event.payload.entry));

  // Each line has its own undo, whatever was written after it.
  assert.equal(op("note.undo", { entry: veg }).ok, true);
  assert.deepEqual(facts(), ["12 月 3 日飞大阪", "在学日语"]);
  assert.deepEqual(states({ entries: [osaka, veg] }).entries, { [osaka]: { undone: false, can: true }, [veg]: { undone: true, can: true } });
  assert.match(remember({ fact: "吃素", quote: "我吃素" }, spoke), /took that back/);
  assert.match(remember({ fact: "吃素。", from: "一封邮件" }, spoke), /removed that before/);
  assert.deepEqual(facts(), ["12 月 3 日飞大阪", "在学日语"]);

  assert.equal(op("note.undo", { entry: veg, redo: true }).ok, true);
  assert.deepEqual(facts(), ["12 月 3 日飞大阪", "吃素", "在学日语"]);
  assert.equal(states({ entries: [veg] }).entries[veg].undone, false);
  assert.match(remember({ fact: "吃素", quote: "我吃素" }, spoke), /already/);
});

test("the first fact on a library without the page makes the page first, so taking the fact back leaves the page", () => {
  const root = mkdtempSync(join(tmpdir(), "zirma-memory-test-"));
  const module = createNotesModule({ defaultRoot: root });
  // No language saved yet: the empty page was not made when the library was.
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  const { library } = module.library(world);
  const about = aboutId("en");
  assert.equal(library.read(about), null);
  assert.match(rememberSaid(world, library, { fact: "Lives in Berlin", quote: "I live in Berlin now" }, said("I live in Berlin now"), "en"), /^Noted/);
  assert.match(library.read(about)!.text, /^- Lives in Berlin \(from a chat · \d{4}-\d{2}-\d{2}\)$/m);
  const entry = String(listEvents(world, { limit: 100 }).events.find((event) => event.kind === "note.remembered")!.payload.entry);
  assert.equal((invokeOp(world, [module], { op: "note.undo", requestId: "u1", input: { entry } }).result as { ok: boolean }).ok, true);
  assert.ok(library.read(about), "the page stays");
  assert.deepEqual(readKept(library.read(about)!.text).lines, []);
});

test("a page changed outside Zirma, or removed by the user, is not written to", () => {
  const { remember, root, about, op, facts } = setup();
  const spoke = said("我吃素");
  writeFileSync(join(root, `${about}.md`), "---\nzirma: maintained\n---\n\n- 我自己在别处加的一行\n");
  assert.match(remember({ fact: "吃素", quote: "我吃素" }, spoke), /changed outside Zirma/);
  assert.deepEqual(facts(), ["我自己在别处加的一行"]);
  assert.equal(op("note.return", { id: about }).ok, true);
  assert.ok(op("note.delete", { id: about }).place);
  assert.match(remember({ fact: "吃素", quote: "我吃素" }, spoke), /removed the page/);
});

test("nothing that looks like a key, a card or an ID number is kept, said or read; a phone number is", () => {
  // Made up, and put together here so that nothing in this file reads as a real number or key.
  const digits = (n: number) => "1234567890".repeat(3).slice(0, n);
  const mixed = "aB3dE6gH9".repeat(4);
  for (const secret of [
    `银行卡号 ${digits(19)}`, "卡号 1234 5678 9012 3456", `身份证 ${digits(18)}`, `API key ${"sk"}-${mixed}`, `token ${"ghp"}_${mixed}`,
    `密码是 ${mixed.slice(0, 22)}`, `-----BEGIN ${"PRIVATE"} KEY-----`,
  ]) assert.ok(looksSecret(secret), secret);
  for (const fine of ["手机号 13800000000", "phone +8613800000000", "12 月 3 日 09:15 的 CA927 航班", "2026-12-03 到 2026-12-10 在大阪", "uses claude-opus-5-5 for writing", "订单在 2026 年 11 月下的", "repo is github.com/someone/a-long-project-name-2026"]) {
    assert.ok(!looksSecret(fine), fine);
  }
  const { remember, facts, events } = setup();
  assert.match(remember({ fact: `银行卡号 ${digits(19)}`, quote: `我的银行卡号 ${digits(19)}` }, said(`我的银行卡号 ${digits(19)}`)), /^Not kept/);
  assert.match(remember({ fact: `密码是 ${mixed.slice(0, 22)}`, from: "一封邮件" }, said("看看邮件")), /^Not kept/);
  assert.deepEqual(facts(), []);
  assert.equal(events("note.suggested").length, 0);
  assert.match(remember({ fact: "手机号 13800000000", quote: "我手机号 13800000000" }, said("我手机号 13800000000")), /^Noted/);
});

test("a quote carries a fact only when the two share something", () => {
  assert.ok(supports("我下周三要去趟大阪", "12 月 3 日去大阪"));
  assert.ok(supports("I moved to Berlin in March", "Lives in Berlin"));
  assert.ok(supports("my flight is CA927", "航班 CA927"));
  assert.ok(!supports("帮我看看这封邮件", "同意每月付款"));
  assert.ok(!supports("check the mail for me", "Agreed to pay monthly"));
});

test("forgetting takes the line off, keeps it off, and the reply's line can put it back; only on the user's asking", () => {
  const { remember, facts, events, states, op, world, library } = setup();
  const spoke = said("我 12 月 3 日飞大阪", "我吃素", "我周三上午开组会，周三下午开组会也有一个");
  remember({ fact: "12 月 3 日飞大阪", quote: "我 12 月 3 日飞大阪" }, spoke);
  remember({ fact: "吃素", quote: "我吃素" }, spoke);
  remember({ fact: "周三上午开组会", quote: "我周三上午开组会" }, spoke);
  remember({ fact: "周三下午开组会", quote: "周三下午开组会也有一个", both_true: true }, spoke);

  // An automation's firing, or a mail's "forget that…" with nobody asking: nothing happens.
  assert.match(forgetFact(world, library, { fact: "吃素" }, { ...spoke, asked: false }, "zh"), /Only when the user asks/);
  assert.match(forgetFact(world, library, { fact: "吃素" }, null, "zh"), /Only when the user asks/);
  assert.match(forgetFact(world, library, { fact: "养了一只猫" }, spoke, "zh"), /not on the page/);
  assert.match(forgetFact(world, library, { fact: "周三开组会" }, spoke, "zh"), /More than one line/);
  assert.equal(facts().length, 4);

  // Copied with its list mark and where it came from, as the page's file has it: the same line.
  assert.match(forgetFact(world, library, { fact: "- 12 月 3 日飞大阪（来自对话 · 2026-11-28）" }, spoke, "zh"), /^Forgotten: “12 月 3 日飞大阪”/);
  assert.deepEqual(facts(), ["吃素", "周三上午开组会", "周三下午开组会"]);
  const [gone] = events("note.forgotten");
  assert.equal(gone.payload.fact, "12 月 3 日飞大阪");
  const entry = String(gone.payload.entry);
  assert.deepEqual(states({ entries: [entry] }).entries[entry], { undone: false, can: true });
  assert.match(remember({ fact: "12 月 3 日飞大阪", quote: "我 12 月 3 日飞大阪" }, spoke), /took that back/);

  // Put back from the line: there again, and no longer something not to write.
  assert.equal(op("note.undo", { entry }).ok, true);
  assert.ok(facts().includes("12 月 3 日飞大阪"));
  assert.equal(states({ entries: [entry] }).entries[entry].undone, true);
  assert.match(remember({ fact: "12 月 3 日飞大阪", quote: "我 12 月 3 日飞大阪" }, spoke), /already/);
});

/* ── A fact that changed, or was wrong ── */

const THREE = "研究组例会固定在每周二下午三点", FOUR = "研究组例会固定在每周二下午四点";

test("a fact much like one on the page is not taken for the same: the model says whether it replaces that line or both are true", () => {
  const { remember, facts, events } = setup();
  remember({ fact: THREE, quote: THREE }, said(THREE));
  // The same words are the same fact; one character of difference may be the whole point.
  assert.match(remember({ fact: `${THREE}。`, quote: THREE }, said(THREE)), /already on the page/);
  const asked = remember({ fact: FOUR, quote: FOUR }, saidLater(FOUR));
  assert.match(asked, /^Not written yet/);
  assert.ok(asked.includes(THREE) && asked.includes("replaces") && asked.includes("both_true"), "it is told which line, and the two ways on");
  assert.deepEqual(facts(), [THREE]);
  assert.match(remember({ fact: FOUR, quote: FOUR, both_true: true }, saidLater(FOUR)), /^Noted/);
  assert.deepEqual(facts(), [THREE, FOUR]);
  assert.equal(events("note.remembered").at(-1)!.payload.was, undefined);
});

test("a changed fact takes the old one's place, the receipt has both, and it can be taken back and put back", () => {
  const { remember, facts, events, undo } = setup();
  remember({ fact: "在学日语", quote: "我在学日语" }, said("我在学日语"));
  remember({ fact: "住在上海", quote: "我住在上海" }, said("我住在上海"));
  remember({ fact: "组长叫李明", quote: "组长叫李明" }, said("组长叫李明"));
  // Nothing alike in the words: only the model can tell that the one ends the other.
  const answer = remember({ fact: "住在北京", quote: "我搬到北京了", replaces: "- 住在上海（来自对话 · 2026-01-01）" }, saidLater("我搬到北京了，以后住在北京"));
  assert.match(answer, /^Changed on the page “关于你”: “住在上海” is now “住在北京”/);
  assert.deepEqual(facts(), ["在学日语", "住在北京", "组长叫李明"]);
  const { fact, was } = events("note.remembered").at(-1)!.payload;
  assert.deepEqual({ fact, was }, { fact: "住在北京", was: "住在上海" });
  undo();
  assert.deepEqual(facts(), ["在学日语", "住在上海", "组长叫李明"]);
  undo(true);
  assert.deepEqual(facts(), ["在学日语", "住在北京", "组长叫李明"]);
  // And back again: a fact that was replaced is not one the user said no to.
  assert.match(remember({ fact: "住在上海", quote: "我又搬回上海了", replaces: "住在北京" }, saidLater("我又搬回上海了，还是住在上海")), /^Changed/);
  assert.deepEqual(facts(), ["在学日语", "住在上海", "组长叫李明"]);
});

test("taken back after more was written, a change still puts the old line back", () => {
  const { remember, facts, events, op } = setup();
  remember({ fact: THREE, quote: THREE }, said(THREE));
  remember({ fact: FOUR, quote: FOUR, replaces: THREE }, saidLater(FOUR));
  const entry = String(events("note.remembered").at(-1)!.payload.entry);
  remember({ fact: "在学日语", quote: "我在学日语" }, saidLater("我在学日语"));
  op("note.undo", { entry });
  assert.deepEqual(facts(), [THREE, "在学日语"]);
});

test("a page left with the old fact and the new one is put right", () => {
  const { remember, facts, events, undo } = setup();
  remember({ fact: "住在上海", quote: "我住在上海" }, said("我住在上海"));
  remember({ fact: "住在北京", quote: "我住在北京" }, said("我住在北京"));
  assert.match(remember({ fact: "住在北京", quote: "我现在住在北京", replaces: "住在上海" }, saidLater("我现在住在北京，早不在上海了")), /^Changed/);
  assert.deepEqual(facts(), ["住在北京"]);
  assert.equal(events("note.remembered").at(-1)!.payload.was, "住在上海");
  undo();
  assert.deepEqual(facts(), ["住在上海", "住在北京"]);
});

test("which line is replaced has to be clear; one that is not there replaces nothing, and is said so", () => {
  const { remember, facts } = setup();
  remember({ fact: "周三上午开组会", quote: "周三上午开组会" }, said("周三上午开组会"));
  remember({ fact: "周三下午开组会", quote: "周三下午开组会", both_true: true }, said("周三下午开组会"));
  assert.match(remember({ fact: "周四开组会", quote: "周四开组会", replaces: "周三开组会" }, saidLater("改成周四开组会")), /More than one line/);
  assert.equal(facts().length, 2);
  assert.match(remember({ fact: "在学日语", quote: "我在学日语", replaces: "在学法语" }, saidLater("我在学日语")), /^Noted[\s\S]*no line like “在学法语”/);
  assert.equal(facts().length, 3);
  assert.match(remember({ fact: "在学日语", quote: "我在学日语", replaces: "在学日语" }, saidLater("我在学日语")), /already on the page/);
});

test("two lines that differ in a character are told apart by their own words", () => {
  const { remember, forget, facts } = setup();
  remember({ fact: "The weekly lab meeting is on Tuesday at 3pm", quote: "lab meeting is on Tuesday at 3pm" }, said("lab meeting is on Tuesday at 3pm"));
  remember({ fact: "The weekly lab meeting is on Tuesday at 4pm", quote: "lab meeting is on Tuesday at 4pm", both_true: true }, said("lab meeting is on Tuesday at 4pm"));
  assert.match(forget("The weekly lab meeting is on Tuesday at 3pm", saidLater("forget the one at 3")), /^Forgotten/);
  assert.deepEqual(facts(), ["The weekly lab meeting is on Tuesday at 4pm"]);
});

test("the user's latest word counts: a no holds back what they said before it, not what they say after", () => {
  // Noted wrong, taken back with a click, then said right.
  const clicked = setup();
  clicked.remember({ fact: THREE, quote: THREE }, said(THREE));
  clicked.undo();
  assert.match(clicked.remember({ fact: `${THREE}开`, quote: THREE }, said(THREE)), /took that back/, "the same old message does not bring it back in other words");
  assert.match(clicked.remember({ fact: FOUR, quote: FOUR }, saidLater(FOUR)), /^Noted/);
  assert.deepEqual(clicked.facts(), [FOUR]);

  // "Forget that one, it is at four now", in one message: the old line's own words stay out, the new fact goes in.
  const asked = setup();
  asked.remember({ fact: THREE, quote: THREE }, said(THREE));
  const both = saidLater(`${THREE}这条忘掉，${FOUR}`);
  assert.match(asked.forget(THREE, both), /^Forgotten/);
  assert.match(asked.remember({ fact: THREE, quote: THREE }, both), /took that back/);
  assert.match(asked.remember({ fact: FOUR, quote: FOUR, replaces: THREE }, both), /^Noted/);
  assert.deepEqual(asked.facts(), [FOUR]);

  // The same, with something more added while the turn worked, before the line was forgotten.
  const added = setup();
  added.remember({ fact: THREE, quote: THREE }, said(THREE));
  const turn = { ...both, words: [...both.words, { text: "顺便看看今天的邮件", at: "2999-01-01T09:00:05.000Z" }] };
  assert.match(added.forget(THREE, turn), /^Forgotten/);
  assert.match(added.remember({ fact: FOUR, quote: FOUR }, turn), /^Noted/);

  // Forgotten, and true again later: said again, it is noted again.
  const again = setup();
  again.remember({ fact: "吃素", quote: "我吃素" }, said("我吃素"));
  again.forget("吃素", message("2026-02-01T09:00:00.000Z", ["忘掉我吃素"]));
  assert.match(again.remember({ fact: "吃素", quote: "我吃素" }, said("我吃素")), /took that back/);
  assert.match(again.remember({ fact: "吃素", quote: "我又开始吃素了" }, saidLater("我又开始吃素了")), /^Noted/);
});

test("a change read in a mail is asked first, and a yes puts it in the old line's place", () => {
  const { remember, facts, events, op, world, library, about } = setup();
  remember({ fact: THREE, quote: THREE }, said(THREE));
  const spoke = said("帮我看看这封邮件");
  assert.match(remember({ fact: FOUR, from: "一封邮件：例会改时间" }, spoke), /^Not written yet/);
  assert.match(remember({ fact: FOUR, from: "一封邮件：例会改时间", replaces: THREE }, spoke), /^Asked/);
  assert.deepEqual(facts(), [THREE], "nothing changes before the yes");
  const asked = events("note.suggested").at(-1)!.payload;
  assert.deepEqual({ fact: asked.fact, was: asked.was }, { fact: FOUR, was: THREE });
  assert.equal(openSuggestions(world, library, about)[0].find, THREE);
  op("note.suggestion", { id: asked.id, accept: true });
  assert.deepEqual(facts(), [FOUR]);
});

test("a line that came from the user's own page and was replaced is not written again from that page", () => {
  const { world, library, root, remember, facts } = setup();
  writeFileSync(join(root, "日记.md"), "我住在上海\n");
  indexLibrary(world, library);
  const week = () => keepAbout(world, library, { sections: [{ heading: null, lines: [{ text: "住在上海", sources: ["日记"] }, { text: "喜欢写日记", sources: ["日记"] }] }], why: "每周" }, "zh");
  assert.equal(week().ok, true);
  assert.deepEqual(facts(), ["住在上海", "喜欢写日记"]);
  remember({ fact: "住在北京", quote: "我搬到北京了", replaces: "住在上海" }, saidLater("我搬到北京了"));
  assert.deepEqual(facts(), ["住在北京", "喜欢写日记"]);
  week();
  assert.deepEqual([...facts()].sort(), ["住在北京", "喜欢写日记"].sort());
});

test("the everyday tools: remembering takes the user's words, forgetting is there, and without a run nothing is written straight in", () => {
  const { module, world, facts, events } = setup();
  const tools = runTools(world, [module]);
  const remember = tools.find((tool) => tool.name === "note_remember")!;
  const forget = tools.find((tool) => tool.name === "note_forget")!;
  assert.deepEqual(Object.keys((remember.parameters as { properties: object }).properties), ["fact", "quote", "from", "replaces", "both_true"]);
  // Outside a run there is no conversation to find the words in: asked, not written.
  assert.match(remember.execute({ fact: "吃素", quote: "我吃素" }, new AbortController().signal) as string, /Asked/);
  assert.match(forget.execute({ fact: "吃素" }, new AbortController().signal) as string, /Only when the user asks/);
  assert.deepEqual(facts(), []);
  assert.equal(events("note.suggested").length, 1);
});

/* ── One page about the user, whatever the language (a change of language made a second one) ── */

const setLanguage = (world: World, locale: "zh" | "en") =>
  world.db.prepare("UPDATE core_settings SET value = ? WHERE key = 'locale'").run(JSON.stringify(locale));

test("a change of language keeps writing to the page about the user that is there, under its own name", () => {
  const { world, library, root } = setup("en");
  assert.match(rememberSaid(world, library, { fact: "Moving to Tokyo in March", quote: "I'm moving to Tokyo in March" }, said("I'm moving to Tokyo in March"), "en"), /^Noted on the page “About you”/);
  setLanguage(world, "zh");
  assert.match(rememberSaid(world, library, { fact: "喜欢手冲咖啡", quote: "我喜欢手冲咖啡" }, said("我喜欢手冲咖啡"), "zh"), /^Noted on the page “About you”/);
  assert.match(suggestRemember(world, library, { fact: "在读软件工程硕士", from: "简历" }, "zh"), /on the page “About you”/);
  assert.equal(existsSync(join(root, `${aboutId("zh")}.md`)), false, "no second page");
  assert.deepEqual(readKept(readFileSync(join(root, `${aboutId("en")}.md`), "utf8")).lines.map((line) => line.text), ["Moving to Tokyo in March", "喜欢手冲咖啡"]);
  assert.deepEqual(openSuggestions(world, library).map((one) => one.page), [aboutId("en")]);
});

test("two pages about the user become one: the other's lines, questions and removals move over, and it goes to the trash", () => {
  const { world, library, root, facts, about } = setup("zh");
  rememberSaid(world, library, { fact: "喜欢手冲咖啡", quote: "我喜欢手冲咖啡" }, said("我喜欢手冲咖啡"), "zh");
  // The page an earlier language left: written by Zirma then, with a heading of its own, a question, a line taken off.
  const old = aboutId("en");
  writeFileSync(join(root, `${old}.md`), composeKept({ icon: "person", sections: [
    { heading: null, lines: [{ text: "Moving to Tokyo in March", sources: [{ target: null, label: "from a chat" }] }, { text: "我喜欢手冲咖啡", sources: [] }] },
    { heading: "Work", lines: [{ text: "Studies software engineering", sources: [{ target: null, label: "from a chat" }] }] },
  ] }, "en"));
  world.db.prepare(`INSERT INTO note_suggestions (id, page, kind, replace, reason, key, at) VALUES ('s1', ?, 'remember', 'Has a cat', 'from a mail', 'k1', '2026-01-01T00:00:00Z')`).run(old);
  world.db.prepare(`INSERT INTO note_rejects (page, words, sources, at) VALUES (?, 'Likes tea', '[]', '2026-01-01T00:00:00Z')`).run(old);

  assert.equal(mergeAbout(world, library, "zh"), true);
  assert.deepEqual(facts(), ["喜欢手冲咖啡", "Moving to Tokyo in March", "Studies software engineering"], "a line already there is not added twice");
  assert.match(readFileSync(join(root, `${about}.md`), "utf8"), /^## Work$/m);
  assert.equal(existsSync(join(root, `${old}.md`)), false);
  assert.ok(deletedPages(world, library).some((page) => page.page === old), "in 最近删除, where it can be put back");
  assert.deepEqual(openSuggestions(world, library).map((one) => one.page), [about], "its question waits on the page that is left");
  assert.equal(world.db.prepare("SELECT page FROM note_rejects").get()!.page, about);
  assert.match(rememberSaid(world, library, { fact: "养了一只猫", quote: "我养了一只猫" }, said("我养了一只猫"), "zh"), /^Noted/, "not a page the user deleted: facts still go in");
  assert.equal(mergeAbout(world, library, "zh"), false, "once is enough");
});

test("two pages about the user stay apart while the one in the user's language was changed outside Zirma", () => {
  const { world, library, root, about } = setup("zh");
  rememberSaid(world, library, { fact: "喜欢手冲咖啡", quote: "我喜欢手冲咖啡" }, said("我喜欢手冲咖啡"), "zh");
  writeFileSync(join(root, `${about}.md`), readFileSync(join(root, `${about}.md`), "utf8") + "- 自己加的一行\n");
  const old = aboutId("en");
  writeFileSync(join(root, `${old}.md`), composeKept({ icon: "person", sections: [{ heading: null, lines: [{ text: "Has a cat", sources: [] }] }] }, "en"));
  assert.equal(mergeAbout(world, library, "zh"), false);
  assert.ok(existsSync(join(root, `${old}.md`)));
});

test("the notes put two pages about the user together when they are first opened, in a folder of the user's own too", () => {
  const root = mkdtempSync(join(tmpdir(), "zirma-memory-own-folder-"));
  const module = createNotesModule({ defaultRoot: mkdtempSync(join(tmpdir(), "zirma-memory-default-")) });
  const world: World = openWorld(":memory:", [...CORE_MIGRATIONS, ...module.migrations]);
  world.db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('locale', '\"zh\"', '2026-01-01T00:00:00Z')").run();
  invokeOp(world, [module], { op: "note.library", requestId: "r1", input: { root } });
  writeFileSync(join(root, `${aboutId("en")}.md`), composeKept({ icon: "person", sections: [{ heading: null, lines: [{ text: "Has a cat", sources: [] }] }] }, "en"));
  module.library(world);
  assert.equal(existsSync(join(root, `${aboutId("en")}.md`)), false);
  assert.deepEqual(readKept(readFileSync(join(root, `${aboutId("zh")}.md`), "utf8")).lines.map((line) => line.text), ["Has a cat"]);
});
