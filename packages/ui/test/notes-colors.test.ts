import assert from "node:assert/strict";
import { test } from "node:test";
import { readBlocks } from "@zirma/module-notes/markdown";
import { blocksToDoc, docToBlocks, looksLikeMarkdown, markdownSlice, schema } from "../src/pages/note/schema.ts";

// Coloured and highlighted words in the editor (notes-links-chats.md §3).

test("a page's colours and highlights are the editor's marks, and come back from it the same", () => {
  const blocks = readBlocks("<span style=\"color:green\">绿的 **粗**</span> ==黄== [<span style=\"color:gray\">灰链接</span>](https://example.com)");
  const doc = blocksToDoc(blocks);
  const marked = (name: string) => { const found: string[] = []; doc.descendants((node) => { if (node.isText && node.marks.some((mark) => mark.type.name === name)) found.push(node.text!); }); return found; };
  assert.deepEqual(marked("color"), ["绿的 ", "粗", "灰链接"]);
  assert.deepEqual(marked("highlight"), ["黄"]);
  assert.deepEqual(docToBlocks(doc).map(({ from: _from, ...block }) => block), blocks);
});

test("a colour is drawn in the app's own hue, by name; code takes no colour", () => {
  const color = schema.marks.color.create({ color: "purple" });
  const dom = schema.marks.color.spec.toDOM!(color, true) as [string, Record<string, string>, number];
  assert.deepEqual(dom[1], { class: "nt-c", "data-color": "purple", "data-k": "violet" });
  assert.ok(schema.marks.code.excludes(schema.marks.color) && schema.marks.code.excludes(schema.marks.highlight));
});

test("Markdown pasted with a highlight in it keeps it", () => {
  // Pasted as plain text, it is read as Markdown at all only when it looks like Markdown (NoteEditor's paste).
  assert.ok(looksLikeMarkdown("先 ==这句== 后"));
  assert.ok(!looksLikeMarkdown("a == b, and x = 1"));
  const slice = markdownSlice("先 ==这句== 后");
  const found: string[] = [];
  slice.content.descendants((node) => { if (node.isText && node.marks.some((mark) => mark.type === schema.marks.highlight)) found.push(node.text!); });
  assert.deepEqual(found, ["这句"]);
});

test("Markdown pasted with a colour in it keeps it", () => {
  const text = "先 <span style=\"color:red\">红的</span> 后";
  assert.ok(looksLikeMarkdown(text));
  const found: string[] = [];
  markdownSlice(text).content.descendants((node) => { if (node.isText && node.marks.some((mark) => mark.type === schema.marks.color && mark.attrs.color === "red")) found.push(node.text!); });
  assert.deepEqual(found, ["红的"]);
});
