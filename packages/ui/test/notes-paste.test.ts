import assert from "node:assert/strict";
import { test } from "node:test";
import { DOMParser as LinkeDOMParser } from "linkedom";
import { looksLikeMarkdown, markedLines, pastedHTML, pastedMarkdown, textSlice, wordsSlice } from "../src/pages/note/schema.ts";

// The paste helpers parse HTML with the browser's DOMParser; linkedom stands in for it here. A browser puts a bare
// fragment in a whole document by itself; linkedom needs to be given one.
class DOMParser {
  parseFromString(html: string, type: "text/html") {
    return new LinkeDOMParser().parseFromString(`<!doctype html><html><body>${html}</body></html>`, type);
  }
}
(globalThis as { DOMParser?: unknown }).DOMParser = DOMParser;

/** The items a pasted HTML becomes: kind, depth, done, words. */
const items = (html: string) => {
  const doc = new DOMParser().parseFromString(pastedHTML(html), "text/html");
  return [...doc.querySelectorAll("[data-nt-item]")].map((one) => {
    const el = one as unknown as { dataset: Record<string, string>; textContent: string };
    return [el.dataset.ntItem, Number(el.dataset.depth), el.dataset.checked ?? "", el.textContent.replace(/\s+/g, " ").trim()];
  });
};

test("plain text: other apps' bullets and boxes are read as Markdown's lists", () => {
  assert.equal(pastedMarkdown("• 第一\n• 第二\n\t◦ 子项"), "- 第一\n- 第二\n\t- 子项");
  assert.equal(pastedMarkdown("☐ 买菜\n☑ 洗衣\n✅ 交表"), "- [ ] 买菜\n- [x] 洗衣\n- [x] 交表");
  assert.equal(pastedMarkdown("[ ] 买菜\n[x] 洗衣"), "- [ ] 买菜\n- [x] 洗衣");
  assert.equal(pastedMarkdown("•没有空格"), "- 没有空格");
  for (const text of ["• a", "☐ a", "[x] a", "  ◦ a"]) assert.ok(looksLikeMarkdown(text), text);
  assert.ok(!looksLikeMarkdown("一行普通的字\n又一行"));
});

test("plain text: a line right after a list item is a line of its own, an indented one stays in the item", () => {
  assert.equal(pastedMarkdown("标题\n- a\n普通一行"), "标题\n- a\n\n普通一行");
  assert.equal(pastedMarkdown("- a\n  接着 a\n- b"), "- a\n  接着 a\n- b");
  assert.equal(pastedMarkdown("- a\n\n普通一行"), "- a\n\n普通一行");
});

test("plain text: code is left as it is", () => {
  assert.equal(pastedMarkdown("```\n• a\n- b\nc\n```"), "```\n• a\n- b\nc\n```");
});

test("plain text: Markdown is read as Markdown, or, when only the words are wanted, kept as written", () => {
  const blocks = (slice: ReturnType<typeof wordsSlice>) => slice.content.content.map((node) => [node.type.name, node.textContent]);
  const text = "# 标题\r\n\r\n- **项**\n普通一行";
  assert.deepEqual(blocks(textSlice(text)).slice(0, 2), [["heading", "标题"], ["item", "项"]]);
  assert.deepEqual(blocks(wordsSlice(text)), [["paragraph", "# 标题"], ["paragraph", "- **项**"], ["paragraph", "普通一行"]]);
  assert.deepEqual(blocks(textSlice("一行\n又一行")), blocks(wordsSlice("一行\n又一行")));
  assert.deepEqual(blocks(wordsSlice("\n")), [["paragraph", ""]]);
});

test("HTML: to-dos from a checkbox, aria-checked, or a checklist class", () => {
  assert.deepEqual(items('<ul><li><input type="checkbox" checked>done</li><li><input type="checkbox">open</li></ul>'),
    [["task", 0, "true", "done"], ["task", 0, "false", "open"]]);
  assert.deepEqual(items('<ul><li role="checkbox" aria-checked="true"><p>a</p></li><li role="checkbox" aria-checked="false"><p>b</p></li></ul>'),
    [["task", 0, "true", "a"], ["task", 0, "false", "b"]]);
  assert.deepEqual(items('<ul class="to-do-list"><li><div class="checkbox checkbox-on"></div><span>a</span></li><li><div class="checkbox checkbox-off"></div><span>b</span></li></ul>'),
    [["task", 0, "true", "a"], ["task", 0, "false", "b"]]);
  assert.deepEqual(items('<ul class="checklist"><li class="checked">a</li><li>b</li></ul>'),
    [["task", 0, "true", "a"], ["task", 0, "false", "b"]]);
});

test("HTML: a list item whose words begin with a box is a to-do; plain lists stay lists", () => {
  assert.deepEqual(items("<ul><li>☐ a</li><li>[x] b</li></ul>"), [["task", 0, "false", "a"], ["task", 0, "true", "b"]]);
  assert.deepEqual(items("<ol><li>a<ul><li>b</li></ul></li></ol>"), [["ordered", 0, "", "a"], ["bullet", 1, "", "b"]]);
});

test("HTML: paragraphs written as list items become items", () => {
  assert.deepEqual(items("<p>• a</p><p>☑ b</p><p>plain</p>"), [["bullet", 0, "", "a"], ["task", 0, "true", "b"]]);
  const word = `<p class=MsoListParagraph style='mso-list:l0 level1 lfo1'><span style='mso-list:Ignore'>·<span>&nbsp;&nbsp;</span></span>one</p>
    <p class=MsoListParagraph style='mso-list:l0 level2 lfo1'><span style='mso-list:Ignore'>o<span>&nbsp;</span></span>two</p>
    <p class=MsoListParagraph style='mso-list:l1 level1 lfo2'><span style='mso-list:Ignore'>1.<span>&nbsp;</span></span>three</p>`;
  assert.deepEqual(items(word), [["bullet", 0, "", "one"], ["bullet", 1, "", "two"], ["ordered", 0, "", "three"]]);
  // The editor's own items, copied from another page, are left as they are.
  assert.equal(markedLines('<div data-nt-item="task" data-checked="true"><div class="nt-item-text">• x</div></div>'),
    '<div data-nt-item="task" data-checked="true"><div class="nt-item-text">• x</div></div>');
});
