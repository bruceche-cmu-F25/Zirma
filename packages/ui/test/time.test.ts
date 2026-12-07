import { test } from "node:test";
import assert from "node:assert/strict";
import * as core from "../../core/src/time.ts";
import * as device from "../src/time.ts";

// The home node and a device write days and hours the same way (packages/core/src/time.ts, packages/ui/src/time.ts).
for (const [where, time] of [["core", core], ["device", device]] as const) {
  test(`${where}: a day and an hour are local, not UTC`, () => {
    const late = new Date(2026, 11, 7, 23, 50);
    assert.equal(time.localDate(late), "2026-12-07");
    assert.equal(time.localTime(late), "23:50");
    assert.equal(time.localDate(late.getTime()), "2026-12-07");
    assert.equal(time.localDate(late.toISOString()), "2026-12-07");
    assert.equal(time.localTime(new Date(2026, 0, 2, 9, 5)), "09:05");
    assert.equal(time.pad2(7), "07");
  });
}

test("core: a day and an hour together", () => {
  assert.equal(core.localStamp(new Date(2026, 11, 7, 9, 5)), "2026-12-07 09:05");
});

test("device: days add and count across a month's end", () => {
  assert.equal(device.addDays("2026-12-30", 3), "2027-01-02");
  assert.equal(device.addDays("2026-03-01", -1), "2026-02-28");
  assert.equal(device.daysBetween("2026-12-30", "2027-01-02"), 3);
  assert.equal(device.daysBetween("2027-01-02", "2026-12-30"), -3);
  assert.equal(device.parseDay("2026-12-07").getHours(), 0);
});
