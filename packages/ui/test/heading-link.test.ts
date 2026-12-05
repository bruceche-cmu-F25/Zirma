/** A link to a part of a page goes by its heading (`[[#小标题]]`, `[[页#小标题]]`, notes-agent.md §3.8): the heading is
 * found by its words, case and spaces aside, and nothing else counts as one. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readBlocks } from "@zirma/module-notes/markdown";
import { headingBlock } from "../src/pages/note/suggest.ts";
import { blocksToDoc } from "../src/pages/note/schema.ts";

test("a heading is found by its words; a line with the same words is not a heading", () => {
  const doc = blocksToDoc(readBlocks("Combiner 在本地先合并。\n\n## Map 阶段\n\n读进来。\n\n### Combiner\n\n可选。\n"));
  const at = headingBlock(doc, "combiner");
  assert.notEqual(at, -1);
  assert.equal(doc.nodeAt(at)?.type.name, "heading");
  assert.equal(doc.nodeAt(at)?.textContent, "Combiner");
  assert.equal(doc.nodeAt(headingBlock(doc, "  Map   阶段 "))?.textContent, "Map 阶段");
  assert.equal(headingBlock(doc, "Reduce"), -1);
  assert.equal(headingBlock(doc, ""), -1);
});
