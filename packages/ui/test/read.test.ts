import assert from "node:assert/strict";
import { test } from "node:test";
import { lands, readLine, startSaid } from "../src/shell/read.ts";

/** A Friday. */
const TODAY = "2026-11-20";
const read = (text: string) => readLine(text, TODAY).map((item) => [item.kind, item.title, item.day, item.start, item.end, item.by]);

test("one line with a day or an hour is read as a todo or an event", () => {
  assert.deepEqual(read("明天下午3点和王老师喝咖啡"), [["event", "和王老师喝咖啡", "2026-11-21", "15:00", null, false]]);
  assert.deepEqual(read("下周一前交报告"), [["todo", "交报告", "2026-11-23", null, null, true]]);
  assert.deepEqual(read("周五下午3点前交报告"), [["todo", "交报告", "2026-11-20", "15:00", null, true]]);
  assert.deepEqual(read("下午3点到4点半开会"), [["event", "开会", null, "15:00", "16:30", false]]);
  assert.deepEqual(read("1月5号交房租"), [["todo", "交房租", "2027-01-05", null, null, false]], "a date that has passed this year is next year's");
  assert.deepEqual(read("后天晚上看电影"), [["event", "看电影", "2026-11-22", "19:00", null, false]]);
  assert.deepEqual(read("Coffee with Wang tomorrow at 3pm"), [["event", "Coffee with Wang", "2026-11-21", "15:00", null, false]]);
  assert.deepEqual(read("Brunch the day after tomorrow at 10am"), [["event", "Brunch", "2026-11-22", "10:00", null, false]]);
  assert.deepEqual(read("Hand in the report by next Monday"), [["todo", "Hand in the report", "2026-11-23", null, null, true]]);
  assert.deepEqual(read("3-4pm office hours Dec 3"), [["event", "office hours", "2026-12-03", "15:00", "16:00", false]]);
  assert.deepEqual(read("I have a dentist appointment on Tuesday 10:30am"), [["event", "dentist appointment", "2026-11-24", "10:30", null, false]]);
});

test("several things in one line are read one by one, and a time zone said in passing is the user's own time", () => {
  assert.deepEqual(read("我12月2号有14848final 下午4点pdt，12-3周四下午也有事要去学校"), [
    ["event", "14848final", "2026-12-02", "16:00", null, false],
    ["event", "去学校", "2026-12-03", "15:00", null, false],
  ]);
  assert.deepEqual(read("买菜，明天"), [["todo", "买菜", "2026-11-21", null, null, false]]);
  assert.deepEqual(read("明天3点开会，带电脑"), [["event", "开会，带电脑", "2026-11-21", "15:00", null, false]]);
});

test("what is not plainly something to put down is left for Zirma", () => {
  for (const line of ["我明天日历上有什么？", "把周五的会挪到下周一", "周五的会改到下周一下午3点", "买牛奶", "What do I have tomorrow", "每周三下午3点组会", "帮我看看明天的安排", "顺便说一下，明天3点开会", "明天下午3点"]) {
    assert.deepEqual(read(line), [], line);
  }
});

test("words that look like a day or an hour and are not", () => {
  assert.deepEqual(read("明天早一点出门"), [["todo", "早一点出门", "2026-11-21", null, null, false]]);
  assert.deepEqual(read("明天跑步3.5公里"), [["todo", "跑步3.5公里", "2026-11-21", null, null, false]]);
  assert.deepEqual(read("明天还书"), [["todo", "还书", "2026-11-21", null, null, false]]);
  assert.deepEqual(read("12月1日我妈生日"), [["todo", "我妈生日", "2026-12-01", null, null, false]]);
  assert.deepEqual(read("周六有氧运动"), [["todo", "有氧运动", "2026-11-21", null, null, false]]);
});

test("morning and midnight times keep the intended half of the day", () => {
  assert.deepEqual(read("明早七点开会"), [["event", "开会", "2026-11-21", "07:00", null, false]]);
  assert.deepEqual(read("明晚七点开会"), [["event", "开会", "2026-11-21", "19:00", null, false]]);
  assert.deepEqual(read("Call tomorrow at 12:30am"), [["event", "Call", "2026-11-21", "00:30", null, false]]);
  assert.deepEqual(read("Call tomorrow at 11-1am"), [["event", "Call", "2026-11-21", "23:00", "01:00", false]]);
  assert.deepEqual(read("Call tomorrow at 25:30-27:00"), []);
});

test("a later part that asks Zirma for something hands the whole line to Zirma", () => {
  assert.deepEqual(read("明天下午三点提醒我交报告，顺便帮我想想周末去哪"), []);
  assert.deepEqual(read("dentist tomorrow at 3, and find me a parking spot"), []);
  // A plain second thing to note stays a note.
  assert.equal(read("明天3点开会，带电脑").length, 1);
});

test("a line lands as it stands unless it is plainly Zirma's to work out: a question, a request, a change to what is there", () => {
  for (const line of ["取快递", "周六早上要去吃早茶，上午时间到1点留出来", "得把简历更新一下", "牛奶买了", "call the landlord tomorrow at 4pm", "取干洗的衣服，再给房东回个消息"]) assert.ok(lands(line), line);
  for (const line of ["明天有什么安排？", "把交房租改到后天", "帮我看看这周的待办", "周五的会推到下周一", "What is on tomorrow", "买菜，顺便帮我想想周末去哪", "", "   ", "x".repeat(501)]) assert.ok(!lands(line), line);
});

test("the rules check an event's start against the words: said outright, a guess, or they cannot tell", () => {
  const stands = (words: string, day: string, start: string | null, end?: string) => startSaid(words, TODAY, { day, start, end });
  // The day and the hour are both in the words: said. No day said is the day it was typed.
  assert.equal(stands("明天下午3点和李雷开会", "2026-11-21", "15:00", "16:00"), "said");
  assert.equal(stands("明天上午10点半约了牙医", "2026-11-21", "10:30"), "said");
  assert.equal(stands("11月29号下午两点半面试", "2026-11-29", "14:30", "15:30"), "said");
  assert.equal(stands("call the landlord tomorrow at 4pm", "2026-11-21", "16:00"), "said");
  assert.equal(stands("下午3点开会", TODAY, "15:00"), "said");
  // One part of a line is enough, whatever the other parts say.
  assert.equal(stands("今天把周报写了，后天上午10点去面签", "2026-11-22", "10:00"), "said");
  assert.equal(stands("取干洗的衣服，明天下午3点开会", "2026-11-21", "15:00"), "said");
  // An end the words give must be the event's.
  assert.equal(stands("明天下午3点到4点半开会", "2026-11-21", "15:00", "16:30"), "said");
  assert.equal(stands("明天下午3点到4点半开会", "2026-11-21", "15:00", "16:00"), "unsure");
  // An hour said as what something is due by is not said as when it is.
  assert.equal(stands("明天下午3点前交报告", "2026-11-21", "15:00", "16:00"), "unsure");
  assert.equal(stands("submit the report by 3pm tomorrow", "2026-11-21", "15:00"), "unsure");
  // The day is said and the hour is not: whoever filled it in, it is a guess, also when it is the hour we would fill in.
  assert.equal(stands("周六早上要去吃早茶，上午时间到1点留出来", "2026-11-21", "09:00", "13:00"), "guessed");
  assert.equal(stands("后天晚上和阿杰吃饭", "2026-11-22", "19:00"), "guessed");
  assert.equal(stands("明天下午去趟银行", "2026-11-21", "14:00"), "guessed");
  assert.equal(stands("周六去爬山", "2026-11-21", "09:00"), "guessed");
  // Another day or another hour than the words say, no day to be found, or a whole-day event: not for the rules to pass.
  assert.equal(stands("明天下午3点和李雷开会", "2026-11-22", "15:00"), "unsure");
  assert.equal(stands("明天下午3点和李雷开会", "2026-11-21", "16:00"), "unsure");
  assert.equal(stands("和李雷开个会", "2026-11-21", "15:00"), "unsure");
  assert.equal(stands("周六去爬山", "2026-11-21", null), "unsure");
});

test("the line's own sayings go where they say: the ones that put something in land, the questions and requests go to Zirma", async () => {
  const { setLocale, t } = await import("@zirma/words/dict");
  for (const locale of ["zh", "en"] as const) {
    setLocale(locale);
    // The todo page puts down what lands (pages/todo/useSaid.ts): its two examples must, and its third must not.
    for (const key of ["sug.todo.add", "sug.todos.brunch"] as const) assert.ok(lands(t(key)), `${locale} ${key}`);
    for (const key of ["sug.todos.late", "sug.todos.first", "sug.cal.freeDay", "sug.notes.about"] as const) assert.ok(!lands(t(key)), `${locale} ${key}`);
  }
  setLocale("zh");
});
