import assert from "node:assert/strict";
import { test } from "node:test";
import { EditorState } from "prosemirror-state";
import { readBlocks, writeBlocks } from "@zirma/module-notes/markdown";
import { afterAsked, insertAfterAsked, replaceAsked, selectedSource, translateTo } from "../src/pages/note/ask.ts";
import { blocksToDoc, docToBlocks } from "../src/pages/note/schema.ts";

const page = (markdown: string) => EditorState.create({ doc: blocksToDoc(readBlocks(markdown)) });
const markdownOf = (state: EditorState) => writeBlocks(docToBlocks(state.doc));
/** Where `words` are in the page, as an editor range. */
function find(state: EditorState, words: string): { from: number; to: number } {
  let found: { from: number; to: number } | null = null;
  state.doc.descendants((node, pos) => {
    if (found || !node.isText) return !found;
    const at = node.text!.indexOf(words);
    if (at !== -1) found = { from: pos + at, to: pos + at + words.length };
    return false;
  });
  assert.ok(found, `"${words}" is on the page`);
  return found;
}

test("a translation goes to the other language of the words, and to the app's for any other writing", () => {
  assert.equal(translateTo("先闷蒸 40 秒。", "zh"), "en");
  assert.equal(translateTo("先闷蒸 40 秒。", "en"), "en", "Chinese words go to English whatever the app speaks");
  assert.equal(translateTo("Swirl gently so every ground gets wet.", "zh"), "zh");
  assert.equal(translateTo("Swirl gently so every ground gets wet.", "en"), "zh");
  assert.equal(translateTo("用 V60 和 Kalita 冲", "en"), "en", "mostly Chinese, a few Latin names");
  assert.equal(translateTo("Bloom 闷蒸 with twice the water", "zh"), "zh", "mostly Latin");
  assert.equal(translateTo("ありがとう", "en"), "en", "neither: the app's language");
  assert.equal(translateTo("1:15", "zh"), "zh");
});

test("the asked words, as the file has them, can be read again after the page was edited", () => {
  const state = page("Water at **92 degrees**, bloom for 40 seconds.\n\nStir it gently.\n");
  const range = find(state, "92 degrees");
  assert.equal(selectedSource(state, { from: range.from - 9, to: range.to })?.text, "Water at **92 degrees**");
  assert.equal(selectedSource(state, { from: range.to, to: range.to }), null, "nothing in the range");
});

test("a translation takes the words' place: in a line, only those words; the rest of the page is as it was", () => {
  const state = page("先闷蒸 40 秒，让粉里的二氧化碳排出去。\n\n最后轻轻搅拌一下。\n");
  const range = find(state, "先闷蒸 40 秒");
  const tr = replaceAsked(state, range, "Bloom for **40 seconds**")!;
  assert.equal(markdownOf(state.apply(tr)), "Bloom for **40 seconds**，让粉里的二氧化碳排出去。\n\n最后轻轻搅拌一下。\n");
  assert.equal(replaceAsked(state, range, "   "), null, "nothing to put");
});

test("a translation of whole lines takes their place as lines", () => {
  const state = page("第一行。\n\n第二行。\n\n第三行。\n");
  const range = { from: find(state, "第一行。").from, to: find(state, "第二行。").to };
  assert.equal(markdownOf(state.apply(replaceAsked(state, range, "Line one.\n\nLine two.")!)), "Line one.\n\nLine two.\n\n第三行。\n");
});

test("a translation can sit under the words' block, and a kept answer goes in as quote lines", () => {
  const state = page("- 粗一格研磨。\n- 换成 92 度。\n\n最后。\n");
  const range = find(state, "粗一格");
  // After the list item that holds the words, before the next one.
  assert.equal(afterAsked(state.doc, range.to), find(state, "粗一格研磨。").to + 1);
  // Under a list item, a line is another item of the list.
  assert.equal(markdownOf(state.apply(insertAfterAsked(state, range, "Grind one step coarser.")!)), "- 粗一格研磨。\n- Grind one step coarser.\n- 换成 92 度。\n\n最后。\n");
  const done = page("- [x] 买豆子\n");
  assert.equal(markdownOf(done.apply(insertAfterAsked(done, find(done, "买豆子"), "Buy beans")!)), "- [x] 买豆子\n- [ ] Buy beans\n", "a to-do's translation is not done");
  const kept = markdownOf(state.apply(insertAfterAsked(state, find(state, "最后"), "A coarser grind.\n\nLess bitter.", true)!));
  assert.equal(kept, "- 粗一格研磨。\n- 换成 92 度。\n\n最后。\n\n> A coarser grind.\n\n> Less bitter.\n");
});
