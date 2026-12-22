import assert from "node:assert/strict";
import { test } from "node:test";
import { pageFrom } from "../src/pages/note/quickNote.ts";

test("a quick note: the first line names the page, the rest is on it", () => {
  assert.deepEqual(pageFrom("搬家清单\n先定日子\n再约车\n"), { title: "搬家清单", body: "先定日子\n再约车" });
  assert.deepEqual(pageFrom("# Moving\n\n  - boxes\n"), { title: "Moving", body: "  - boxes" }, "a list keeps its indent");
  assert.deepEqual(pageFrom("One line"), { title: "One line", body: "" });
  assert.equal(pageFrom("  \n "), null);
});

test("a first line a name would cut short or change is on the page whole", () => {
  const long = "a".repeat(80);
  assert.deepEqual(pageFrom(long), { title: "a".repeat(60), body: long });
  assert.deepEqual(pageFrom("9:30 dentist?\nbring the card"), { title: "9 30 dentist", body: "9:30 dentist?\nbring the card" });
  assert.deepEqual(pageFrom("???"), { body: "???" }, "nothing left for a name: the home node gives its own");
});
