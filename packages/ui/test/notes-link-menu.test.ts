/** The `[[` menu (notes.md 4.3): what was typed after `[[` opens it, the pages it finds are best first, and a chosen
 * page is linked by its name unless another page has that name. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { EditorState, TextSelection } from "prosemirror-state";
import { readBlocks } from "@zirma/module-notes/markdown";
import { linkChoices, linkQuery, linkTarget, type LinkPage } from "../src/pages/note/linkMenu.ts";
import { blocksToDoc, schema } from "../src/pages/note/schema.ts";

const page = (id: string, mtime: number, zirma = false): LinkPage => ({ id, title: id.split("/").pop()!, zirma, mtime, icon: null });
const PAGES = [page("Course/L16", 5), page("Course/L17", 6), page("Kafka", 9), page("Cooking", 1), page("zirma_notes/Kafka 笔记", 10, true), page("Reading/Notes", 2), page("Work/Notes", 3)];

/** The cursor at the end of a page that reads `text`. */
function at(text: string) {
  const doc = blocksToDoc(readBlocks(text));
  const state = EditorState.create({ schema, doc });
  return state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc)));
}

test("[[ opens the menu with what was typed after it; a closed link, a code block or a | do not", () => {
  assert.deepEqual(linkQuery(at("See [[L1"))?.query, "L1");
  const found = linkQuery(at("See [[L1"))!;
  assert.equal(at("See [[L1").doc.textBetween(found.from, found.to), "[[L1");
  assert.equal(linkQuery(at("See [["))?.query, "");
  assert.equal(linkQuery(at("中文 [[课程 一"))?.query, "课程 一");
  assert.equal(linkQuery(at("See [[L1|shown")), null);
  assert.equal(linkQuery(at("See [L1")), null);
  assert.equal(linkQuery(at("```\n[[L1\n```")), null);
});

test("pages are best first: the name, names that begin with it, names that have it, then paths; yours before Zirma's", () => {
  assert.deepEqual(linkChoices("l1", PAGES, null).pages.map((one) => one.id), ["Course/L17", "Course/L16"], "the last edited first among equals");
  assert.deepEqual(linkChoices("kafka", PAGES, null).pages.map((one) => one.id), ["Kafka", "zirma_notes/Kafka 笔记"]);
  assert.deepEqual(linkChoices("course/", PAGES, null).pages.map((one) => one.id), ["Course/L17", "Course/L16"], "a path finds the pages under it");
  assert.deepEqual(linkChoices("notes", PAGES, null).pages.map((one) => one.id), ["Work/Notes", "Reading/Notes"], "Zirma's own folder is not matched as a word");
  assert.deepEqual(linkChoices("", PAGES, "Kafka", 3).pages.map((one) => one.id), ["Course/L17", "Course/L16", "Work/Notes"],
    "with nothing typed, your last edited pages, not the page being written in");
  assert.equal(linkChoices("Kafka", PAGES, null).fresh, null, "a name a page has is not offered as new");
  assert.equal(linkChoices("  Spark  streaming ", PAGES, null).fresh, "Spark streaming");
  assert.equal(linkChoices("", PAGES, null).fresh, null);
});

test("a page is linked by its name, or by its path when another page has the same name", () => {
  assert.deepEqual(linkTarget(page("Course/L17", 0), PAGES), { target: "L17", alias: null });
  assert.deepEqual(linkTarget(page("Work/Notes", 0), PAGES), { target: "Work/Notes", alias: "Notes" });
});
