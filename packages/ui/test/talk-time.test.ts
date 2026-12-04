/** When a conversation happened, said quietly (notes-agent.md §3.1b). Times are local, as the user reads them. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { setLocale } from "@zirma/words/dict";
import { ago, exactTime, pausedBefore, turnTime } from "../src/shell/talkTime.ts";

const at = (day: number, hour: number, minute = 0, year = 2026) => new Date(year, 11, day, hour, minute).getTime();
const iso = (time: number) => new Date(time).toISOString();
const now = at(3, 21, 40);

test("in a list: just now, minutes, hours today, yesterday, then the date; the year only when not this one", () => {
  setLocale("en");
  assert.equal(ago(iso(now - 20_000), now), "just now");
  assert.equal(ago(iso(at(3, 21, 15)), now), "25 min ago");
  assert.equal(ago(iso(at(3, 9, 0)), now), "12 h ago");
  assert.equal(ago(iso(at(2, 23, 50)), now), "Yesterday", "late last night is yesterday, though under a day ago");
  assert.match(ago(iso(at(1, 10)), now), /^Dec 1$/);
  assert.match(ago(iso(at(1, 10, 0, 2025)), now), /2025/);
  setLocale("zh");
  assert.equal(ago(iso(at(3, 19, 30)), now), "2 小时前");
  assert.equal(ago(iso(at(2, 10)), now), "昨天");
  setLocale("en");
});

test("between turns: the clock today, yesterday with the clock, else the date with the clock", () => {
  setLocale("en");
  assert.equal(turnTime(iso(at(3, 9, 5)), now), "09:05");
  assert.equal(turnTime(iso(at(2, 21, 40)), now), "Yesterday 21:40");
  assert.match(turnTime(iso(at(1, 8, 0)), now), /^Dec 1, 08:00$/);
  assert.equal(exactTime(iso(at(3, 21, 43))), "21:43");
});

test("a time over a turn only where the talk paused: the first, an hour later, or the next day", () => {
  assert.equal(pausedBefore(undefined, iso(now)), true, "the first turn says when the conversation began");
  assert.equal(pausedBefore(iso(at(3, 21, 0)), iso(at(3, 21, 40))), false, "talked straight on");
  assert.equal(pausedBefore(iso(at(3, 20, 40)), iso(at(3, 21, 40))), true, "an hour apart");
  assert.equal(pausedBefore(iso(at(2, 23, 50)), iso(at(3, 0, 10))), true, "across midnight");
});
