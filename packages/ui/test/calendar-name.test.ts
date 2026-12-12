import assert from "node:assert/strict";
import { test } from "node:test";
import { setLocale } from "@zirma/words/dict";
import { calendarAccountOf, calendarName } from "../src/calendarName.ts";
import { originLong, originShort, type Item } from "../src/pages/todo/model.ts";

test("an account's main calendar, which Google names by the address, is called the main calendar; others keep their names", () => {
  setLocale("en");
  assert.equal(calendarName("me@example.com", "me@example.com"), "Main calendar");
  assert.equal(calendarName("Me@Example.com", "me@example.com "), "Main calendar", "in any case");
  assert.equal(calendarName("Academic Calendar Events", "me@example.com"), "Academic Calendar Events");
  assert.equal(calendarName("other@example.com", "me@example.com"), "other@example.com", "someone else's shared calendar keeps their address");
  setLocale("zh");
  assert.equal(calendarName("me@example.com", "me@example.com"), "主日历");
});

test("a todo from the main calendar says so, by the account in its source", () => {
  setLocale("en");
  assert.equal(calendarAccountOf("calendar:me@example.com:abc123"), "me@example.com");
  const item: Item = { id: "t", title: "Watch the lecture", done: false, createdAt: "2026-12-10T08:00:00", revision: "r",
    source: { kind: "calendar", ref: "calendar:me@example.com:abc123", label: "me@example.com" } };
  assert.equal(originShort(item), "Main calendar");
  assert.match(originLong(item), /Main calendar/);
  setLocale("zh");
});
