/** The save rules of docs/research/notes-editor.md §4 (tests 1–4 and 6): a page read and written back is the same
 * file; a change touches only its block and the blank lines beside it; what is written reads back as the editor
 * shows it; what the editor cannot draw is never rewritten. Every sample is a made-up note. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { assignSources, blanksBefore, blockMarkdown, findTask, normalizeInline, opensSafely, readsBackAs, sameBlock, taskRef, wordsKey, comparable, compose, fitDepths, parsePage, readBlocks, readableBlock, setProperty, writableInline, writeBlocks, type Block, type EditBlock, type Inline, type Mark } from "../src/markdown/index.ts";

test("picture sizes stay in Markdown and out of the displayed words", () => {
  const text = "![[photo.png|240]] ![[chart.png|Chart|180x120]] [[2026|2026]]";
  const [block] = readBlocks(text);
  assert.equal(readableBlock(block), "photo.png Chart 2026");
  assert.equal(writeBlocks([block]).trim(), text);
});

test("resized images in a table round trip with their pipe escaped in the file", () => {
  const original = parsePage("| Picture | Image |\n| --- | --- |\n| ![[photo.png]] | ![Chart](chart.png) |\n");
  const table = original.blocks[0].block;
  assert.equal(table.kind, "table");
  table.rows[1] = [
    [{ t: "wiki", target: "photo.png", alias: "240", embed: true, raw: "![[photo.png|240]]" }],
    [{ t: "atom", raw: "![Chart|180](chart.png)" }],
  ];
  const saved = compose(original, [table]);
  assert.ok(saved.ok);
  assert.match(saved.text, /!\[\[photo\.png\\\|240\]\] \| !\[Chart\\\|180\]\(chart\.png\)/);
  assert.deepEqual(readBlocks(saved.text), [table]);
});

const OBSIDIAN = `---
icon: book
tags: [reading, 2026]
aliases:
  - 读书
---

# 读书笔记

这本书讲两个系统：[[系统一|快的那个]]和 [[系统二#定义]]。见 ![[封面.png]] 和 ![[附录]]。

> [!note] 提示
> 这一段是 callout，不该被改写。

- [ ] 读完第一章
  - [x] 记下要点 **重要**
    - 第三层 *斜体* 和 \`代码\`
- [x] 给 [[林晓]] 推荐

\`\`\`dataview
TABLE file.mtime FROM #reading
\`\`\`

| 章 | 页数 |
|:--|--:|
| 一 | 30 |

<details><summary>折叠</summary>
里面的东西
</details>

公式 $e^{i\\pi}+1=0$ 在行内，%%这是注释%%，==高亮== 和 #标签 ^block-1

$$
a_b*c*d
$$

脚注在这里[^1]。

[^1]: 这是脚注的内容。

[ref]: https://example.com/ref "Title"
`;

const WINDOWS = "﻿# Title\r\n\r\nFirst line\r\nsecond line of the same paragraph\r\n\r\n* star item\r\n* another\r\n\r\nLast paragraph without a final newline";

const MIXED = `Setext 标题
==========

1. 第一
2. 第二
   1. 嵌套的第一

> 引用一行

---

__粗__ 和 _斜_ 写法不同，一样的意思。<br>换行
Trailing hard break
next line

\`\`\`\`md
\`\`\`js
inside
\`\`\`
\`\`\`\`

+ plus bullet
+ two

***

结束。`;

const SAMPLES: Record<string, string> = {
  obsidian: OBSIDIAN, windows: WINDOWS, mixed: MIXED,
  empty: "", onlyFront: "---\ntitle: x\n---\n", noNewline: "just words", blankLines: "\n\n\nA\n\n\n\nB\n\n\n",
};

const asEditor = (text: string): EditBlock[] => parsePage(text).blocks.map((source, i) => ({ ...structuredClone(source.block), from: i }));

/** A small fixed-seed random number generator, so a failure can be run again. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = Math.imul(state ^ (state >>> 15), 1 | state);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}



function assertReadsBack(text: string, blocks: readonly Block[], what: string) {
  const read = readBlocks(text).map(comparable);
  assert.deepEqual(read, blocks.map(comparable), `${what}: reads back as the editor showed it\n${text}`);
}

const editable = (block: Block) => block.kind === "paragraph" || block.kind === "heading" || block.kind === "item" || block.kind === "quote";

function withWords(block: Block, words: string): Block {
  if (!editable(block)) return block;
  return { ...block, content: [...(block as { content: Inline[] }).content, { t: "text", text: words }] } as Block;
}

test("1. a page read and written back unchanged is the same file, byte for byte", () => {
  for (const [name, text] of Object.entries(SAMPLES)) {
    const result = compose(parsePage(text), asEditor(text));
    assert.ok(result.ok, name);
    assert.equal(result.text, text, name);
  }
});

test("1b. unchanged blocks are recognised even when the editor holds copies of them", () => {
  for (const [name, text] of Object.entries(SAMPLES)) {
    const blocks = JSON.parse(JSON.stringify(asEditor(text))) as EditBlock[];
    const result = compose(parsePage(text), blocks);
    assert.ok(result.ok && result.text === text, name);
  }
});

test("2. changing one block changes only its lines, and at most a blank line beside it", () => {
  for (const [name, text] of Object.entries(SAMPLES)) {
    const page = parsePage(text);
    page.blocks.forEach((source, i) => {
      if (!editable(source.block)) return;
      const blocks = asEditor(text);
      blocks[i] = { ...withWords(blocks[i], " 加一句 more"), from: i } as EditBlock;
      const result = compose(page, blocks);
      assert.ok(result.ok, `${name} #${i}`);
      const before = page.body.split(/\r?\n/), after = (result.text.startsWith("﻿") ? result.text.slice(1) : result.text).split(/\r?\n/);
      let head = 0;
      while (head < before.length && before[head] === after[head]) head++;
      let tail = 0;
      while (tail < before.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
      const firstLine = page.body.slice(0, source.start).split(/\r?\n/).length - 1;
      const lastLine = page.body.slice(0, source.end).split(/\r?\n/).length - 1;
      assert.ok(head >= firstLine - 1, `${name} #${i}: nothing before the block changed (from line ${head}, block at ${firstLine})`);
      assert.ok(before.length - tail <= lastLine + 2, `${name} #${i}: nothing after the block changed`);
      assertReadsBack(result.text, blocks, `${name} #${i}`);
    });
  }
});

test("3. a heading turned into words stays two paragraphs (# 甲\\n乙)", () => {
  const text = "# 甲\n乙\n";
  const blocks = asEditor(text);
  blocks[0] = { kind: "paragraph", content: [{ t: "text", text: "甲" }], from: 0 };
  const result = compose(parsePage(text), blocks);
  assert.ok(result.ok);
  assert.deepEqual(readBlocks(result.text).map((block) => block.kind), ["paragraph", "paragraph"]);
  assert.equal(result.text, "甲\n\n乙\n");
});

test("3a. a line split just before a space is saved: the space that starts the new paragraph is dropped", () => {
  // A picture pasted, or Enter pressed, at `Before| after.`: the second half starts with the space. Markdown drops
  // spaces at a paragraph's start, so it was taken as not reading back, and the page was not saved at all.
  const text = "First.\n\nBefore after.\n";
  const words = (text: string): EditBlock => ({ kind: "paragraph", content: [{ t: "text", text }] });
  for (const [left, right] of [["Before", " after."], ["Before", "   after."], ["Before ", "after."], ["Before", "\tafter."]]) {
    const result = compose(parsePage(text), [{ ...words("First."), from: 0 }, words(left), words(right)]);
    assert.ok(result.ok, JSON.stringify([left, right]));
    assert.equal(result.text, "First.\n\nBefore\n\nafter.\n", JSON.stringify([left, right]));
  }
  // Each line of a paragraph, the first too; a heading's and a list item's words.
  const blocks: Block[] = [
    { kind: "paragraph", content: [{ t: "text", text: "    four spaces, not code\n  second line" }] },
    { kind: "heading", level: 2, content: [{ t: "text", text: "  spaced" }] },
    { kind: "item", list: "bullet", depth: 0, content: [{ t: "text", text: "     five spaces, not code" }] },
    { kind: "paragraph", content: [{ t: "text", text: " # not a heading" }] },
  ];
  const written = writeBlocks(blocks);
  assertReadsBack(written, blocks, "words with spaces at their start");
  assert.equal(written, "four spaces, not code\nsecond line\n\n## spaced\n\n- five spaces, not code\n\n\\# not a heading\n");
});

test("3b. random edits (words, kinds, insert, delete, move) read back as the editor shows them", () => {
  const next = random(20261126);
  const kinds = ["paragraph", "heading", "item", "quote"] as const;
  for (const [name, text] of Object.entries(SAMPLES)) {
    for (let round = 0; round < 40; round++) {
      const page = parsePage(text);
      let blocks = asEditor(text);
      for (let step = 0; step < 1 + Math.floor(next() * 4); step++) {
        const at = Math.floor(next() * Math.max(1, blocks.length));
        const choice = next();
        if (choice < 0.3 && blocks[at] && editable(blocks[at])) blocks[at] = { ...withWords(blocks[at], next() < 0.5 ? " *星号* 和 [括号] _下划线_ # 1. -" : " plain"), from: blocks[at].from } as EditBlock;
        else if (choice < 0.5 && blocks[at] && editable(blocks[at])) {
          const kind = kinds[Math.floor(next() * kinds.length)];
          const content = (blocks[at] as unknown as { content: Inline[] }).content;
          const from = blocks[at].from;
          blocks[at] = (kind === "heading" ? { kind, level: 2, content, from } : kind === "item" ? { kind, list: "bullet", depth: 0, content, from } : { kind, content, from }) as EditBlock;
        } else if (choice < 0.7) blocks.splice(at, 0, { kind: "paragraph", content: [{ t: "text", text: `新的一段 ${round}` }] });
        else if (choice < 0.85 && blocks.length) blocks.splice(at, 1);
        else if (blocks.length > 1) {
          const [moved] = blocks.splice(at, 1);
          blocks.splice(Math.floor(next() * blocks.length), 0, moved);
        }
      }
      // Nested items need a parent above them; the editor keeps that, and compose fits any list that does not.
      blocks = fitDepths(blocks);
      const result = compose(page, blocks);
      assert.ok(result.ok, `${name} round ${round}: ${!result.ok ? result.reason : ""}`);
      assertReadsBack(result.text, blocks, `${name} round ${round}`);
    }
  }
});

test("4. what the editor cannot draw is kept byte for byte through edits beside it", () => {
  const page = parsePage(OBSIDIAN);
  const blocks = asEditor(OBSIDIAN);
  const sentence = blocks.findIndex((block) => block.kind === "paragraph" && JSON.stringify(block).includes("公式"));
  blocks[sentence] = { ...withWords(blocks[sentence], " 改了这一句。"), from: sentence } as EditBlock;
  const result = compose(page, blocks);
  assert.ok(result.ok);
  for (const kept of ["$$\na_b*c*d\n$$", "$e^{i\\pi}+1=0$", "%%这是注释%%", "> [!note] 提示\n> 这一段是 callout，不该被改写。", "| 章 | 页数 |\n|:--|--:|\n| 一 | 30 |", "```dataview", "[^1]: 这是脚注的内容。", "[ref]: https://example.com/ref \"Title\"", "<details><summary>折叠</summary>"]) {
    assert.ok(result.text.includes(kept), `kept: ${kept}`);
  }
  // The link with an alias is one piece, and stays as written when the words around it change.
  const link = page.blocks.flatMap((source) => ("content" in source.block ? source.block.content : [])).find((run) => run.t === "wiki" && run.alias);
  assert.deepEqual(link, { t: "wiki", target: "系统一", alias: "快的那个", raw: "[[系统一|快的那个]]" });
  const linked = blocks.findIndex((block) => JSON.stringify(block).includes("系统一"));
  blocks[linked] = { ...withWords(blocks[linked], "（改）"), from: linked } as EditBlock;
  const again = compose(page, blocks);
  assert.ok(again.ok && again.text.includes("[[系统一|快的那个]]和 [[系统二#定义]]") && again.text.includes("![[封面.png]]"));
});

test("4b. words that look like markup are written so they read back as words", () => {
  const words = "a*b*c _x_ snake_case [x](y) <div> `tick` ~~s~~ $5 &amp; %%no%% 2*3";
  const blocks: Block[] = [
    { kind: "paragraph", content: [{ t: "text", text: words }] },
    { kind: "paragraph", content: [{ t: "text", text: "# not a heading" }] },
    { kind: "paragraph", content: [{ t: "text", text: "1. not a list\n- nor this\n> nor a quote\n===" }] },
    { kind: "heading", level: 2, content: [{ t: "text", text: "C#" }] },
    { kind: "item", list: "task", depth: 0, checked: true, content: [{ t: "text", text: "done" }] },
    { kind: "item", list: "bullet", depth: 1, content: [{ t: "text", text: "nested" }, { t: "text", text: " bold ", marks: ["strong"] }, { t: "text", text: "both", marks: ["strong", "em"] }] },
    { kind: "paragraph", content: [{ t: "text", text: "see " }, { t: "text", text: "the site", href: "https://example.com/a (b)" }, { t: "text", text: " and " }, { t: "wiki", target: "页", alias: "别名", raw: "[[页|别名]]" }] },
    { kind: "code", lang: "js", text: "```\nfence inside\n```" },
    { kind: "quote", content: [{ t: "text", text: "two\nlines" }] },
    { kind: "rule" },
  ];
  const text = writeBlocks(blocks);
  assertReadsBack(text, blocks, "markup-like words");
});

test("4c. a page saved from Windows keeps its line endings, its byte order mark and its missing final newline", () => {
  const page = parsePage(WINDOWS);
  const blocks = asEditor(WINDOWS);
  blocks.push({ kind: "paragraph", content: [{ t: "text", text: "added" }] });
  const result = compose(page, blocks);
  assert.ok(result.ok);
  assert.ok(result.text.startsWith("﻿# Title\r\n"));
  assert.ok(!/[^\r]\n/.test(result.text), "every line ends in CRLF");
});

test("properties: one key changes, nothing else in the file", () => {
  assert.equal(setProperty(OBSIDIAN, "icon", "cup"), OBSIDIAN.replace("icon: book", "icon: cup"));
  assert.equal(setProperty(OBSIDIAN, "icon", null), OBSIDIAN.replace("icon: book\n", ""));
  assert.equal(setProperty("Words\n", "icon", "leaf"), "---\nicon: leaf\n---\nWords\n");
  assert.equal(setProperty("---\ntitle: x\n---\nBody\n", "created", "2026-11-26"), "---\ntitle: x\ncreated: \"2026-11-26\"\n---\nBody\n");
  assert.equal(setProperty(WINDOWS, "icon", "doc").slice(0, 22), "﻿---\r\nicon: doc\r\n---\r\n");
});

test("6. a page of thousands of lines: read, change one block, write and read back, quickly", () => {
  const parts: string[] = ["---\nicon: doc\n---\n"];
  for (let i = 0; i < 600; i++) {
    parts.push(`## 第 ${i} 节\n\n这是第 ${i} 段，里面有 **粗体**、[[链接 ${i}]] 和一些中文字。\n\n- 第一项 ${i}\n  - 嵌套 ${i}\n- 第二项\n\n> 引用 ${i}\n\n| a | b |\n|---|---|\n| ${i} | x |\n`);
  }
  const text = parts.join("\n");
  const lines = text.split("\n").length;
  assert.ok(lines > 5000, `${lines} lines`);
  const started = performance.now();
  const page = parsePage(text);
  const read = performance.now();
  const blocks = page.blocks.map((source, i) => ({ ...source.block, from: i })) as EditBlock[];
  const middle = Math.floor(blocks.length / 2);
  blocks[middle] = { ...withWords(blocks[middle], " 改"), from: middle } as EditBlock;
  const result = compose(page, blocks);
  const done = performance.now();
  assert.ok(result.ok);
  const changedLines = result.text.split("\n").filter((line, i) => line !== text.split("\n")[i]);
  assert.equal(changedLines.length, 1, "one line changed, where the changed block is");
  // Measured, not a promise: printed for the record (research §5), with a loose ceiling.
  console.log(`  ${lines} lines: read ${(read - started).toFixed(0)} ms, write and read back ${(done - read).toFixed(0)} ms`);
  assert.ok(done - started < 10_000);
});

test("the editor keeps no ids: which block each one was read from is found again, and the file comes back the same", () => {
  for (const [name, text] of Object.entries(SAMPLES)) {
    const page = parsePage(text);
    const plain = page.blocks.map((source) => structuredClone(source.block));
    const result = compose(page, assignSources(page, plain));
    assert.ok(result.ok && result.text === text, `${name}: unchanged`);
    page.blocks.forEach((source, i) => {
      if (!editable(source.block)) return;
      const edited = plain.map((block, k) => (k === i ? withWords(block, " 改") : block));
      const again = compose(page, assignSources(page, edited));
      assert.ok(again.ok, `${name} #${i}`);
      const before = page.body.split(/\r?\n/), after = (again.text.startsWith("\uFEFF") ? again.text.slice(1) : again.text).split(/\r?\n/);
      let head = 0;
      while (head < before.length && before[head] === after[head]) head++;
      let tail = 0;
      while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
      const blockLines = page.body.slice(source.start, source.end).split(/\r?\n/).length;
      assert.ok(before.length - head - tail <= blockLines + 1, `${name} #${i}: only the block's lines changed`);
    });
  }
  // An edited star item keeps its star.
  const stars = parsePage("* one\n* two\n");
  const edited = assignSources(stars, [stars.blocks[0].block, withWords(stars.blocks[1].block, "!")]);
  const out = compose(stars, edited);
  assert.ok(out.ok && out.text === "* one\n* two!\n");
});

test("8. a to-do in a note is known by its words and which of the same words it is", () => {
  const blocks = readBlocks("- [ ] 联系客户\n- [ ] 写周报\n- [ ]   联系客户  \n- 联系客户\n");
  assert.equal(taskRef("lib", "周会", blocks, 0), `note:lib:周会#${wordsKey("联系客户")}:0`);
  assert.equal(taskRef("lib", "周会", blocks, 2), `note:lib:周会#${wordsKey("联系客户")}:1`, "the second one with the same words");
  assert.equal(taskRef("lib", "周会", blocks, 3), null, "not a to-do");
  assert.equal(findTask(blocks, wordsKey("联系客户"), 1), 2);
  assert.equal(findTask(blocks, wordsKey("写周报"), 0), 1);
  assert.equal(findTask(blocks, wordsKey("改了的字"), 0), -1, "words that changed are not guessed");
  // Known weakness (research 3.5): a new same-worded to-do above the first shifts which one is "second".
  const added = readBlocks("- [ ] 联系客户\n- [ ] 联系客户\n- [ ] 写周报\n- [ ] 联系客户\n");
  assert.equal(findTask(added, wordsKey("联系客户"), 1), 1);
});

test("a to-do with no words yet is saved: the page reads it back as an empty to-do, not the words `[ ]`", () => {
  const text = "harder better faster stronger\n\nJust do it\n\n\n学习list\n";
  const page = parsePage(text);
  const empty = (checked: boolean): Block => ({ kind: "item", list: "task", depth: 0, checked, content: [] });
  // Just made with the to-do button, nothing typed: the whole page could not be saved while it was there.
  const made = compose(page, [...asEditor(text), empty(false)]);
  assert.ok(made.ok, "an empty to-do does not stop the page being saved");
  assert.equal(made.text, `${text}\n- [ ] \n`);
  assertReadsBack(made.text, [...page.blocks.map((source) => source.block), empty(false)], "an empty to-do");
  assertReadsBack(writeBlocks([empty(true), empty(false)]), [empty(true), empty(false)], "a ticked empty to-do");
  // Written by another app without the space after the box, or ticked there: an empty to-do too.
  assert.deepEqual(readBlocks("- [ ]\n- [x]\n1. [ ]\n"), [empty(false), empty(true), { ...empty(false), number: 1 }]);
  // Words typed into it later go after its box.
  const typed = parsePage(made.text);
  const blocks = asEditor(made.text);
  blocks[blocks.length - 1] = withWords(blocks[blocks.length - 1], "Rust") as EditBlock;
  const words = compose(typed, assignSources(typed, blocks));
  assert.ok(words.ok && words.text.endsWith("学习list\n\n- [ ] Rust\n"), words.ok ? words.text : words.reason);
  // A list item whose words are a box is still words when written by us: escaped, it is not read as a to-do.
  const box: Block = { kind: "item", list: "bullet", depth: 0, content: [{ t: "text", text: "[ ]" }] };
  assertReadsBack(writeBlocks([box]), [box], "a bullet whose words are `[ ]`");
});

test("empty lines the editor shows are blank lines in the file, and come back as empty lines", () => {
  const text = "A\n\n\n\nB\n\n- one\n\n\n- two\n";
  const page = parsePage(text);
  assert.deepEqual(blanksBefore(page), [0, 2, 0, 1]);
  const as = (blanks: number[]) => page.blocks.map((source, i) => ({ ...source.block, from: i, blankBefore: blanks[i] })) as EditBlock[];
  const same = compose(page, as([0, 2, 0, 1]));
  assert.ok(same.ok && same.text === text, "as the file had them: byte for byte");
  const fewer = compose(page, as([0, 0, 0, 0]));
  assert.ok(fewer.ok && fewer.text === "A\n\nB\n\n- one\n- two\n", fewer.ok ? fewer.text : "");
  const more = compose(page, as([0, 1, 3, 1]));
  assert.ok(more.ok && more.text === "A\n\n\nB\n\n\n\n\n- one\n\n\n- two\n", more.ok ? more.text : "");
  assert.deepEqual(blanksBefore(parsePage(more.ok ? more.text : "")), [0, 1, 3, 1], "read again: the same empty lines");
  // Without a count (callers that do not know), the file's own gaps stay.
  const unknown = compose(page, page.blocks.map((source, i) => ({ ...source.block, from: i })));
  assert.ok(unknown.ok && unknown.text === text);
});

test("a table is a block: its cells are words, written back as a GFM table; untouched, byte for byte", () => {
  const text = "| 豆子 | 水温 |\n|:--|--:|\n| 耶加雪菲 | **94** |\n| 哥伦比亚 | 92 |\n";
  const page = parsePage(text);
  const [first] = page.blocks;
  assert.equal(first.block.kind, "table");
  const table = first.block as Extract<Block, { kind: "table" }>;
  assert.deepEqual(table.align, ["left", "right"]);
  assert.deepEqual(table.rows[1][1], [{ t: "text", text: "94", marks: ["strong"] }]);
  assert.ok(compose(page, asEditor(text)).ok && (compose(page, asEditor(text)) as { text: string }).text === text);
  const edited: EditBlock = { ...table, rows: [...table.rows, [[{ t: "text", text: "新豆 | 有竖线" }], [{ t: "text", text: "93", marks: ["code"] }]]], from: 0 };
  const out = compose(page, [edited]);
  assert.ok(out.ok, out.ok ? "" : out.reason);
  // An edited table is laid out in one form (research 3.6); only that table.
  assert.equal(out.text, "| 豆子 | 水温 |\n| :-- | --: |\n| 耶加雪菲 | **94** |\n| 哥伦比亚 | 92 |\n| 新豆 \\| 有竖线 | `93` |\n");
  assertReadsBack(out.text, [edited], "a table with a pipe in a cell");
});

test("a one-paragraph callout is a block: type, title and words; longer callouts stay as written", () => {
  const text = "> [!tip]- 小提示\n> 先**焖蒸** 30 秒。\n\n> [!note]\n> 第一段\n>\n> 第二段\n";
  const page = parsePage(text);
  assert.deepEqual(page.blocks[0].block, { kind: "callout", type: "tip", fold: "-", title: "小提示", content: [{ t: "text", text: "先" }, { t: "text", text: "焖蒸", marks: ["strong"] }, { t: "text", text: " 30 秒。" }] });
  assert.equal(page.blocks[1].block.kind, "raw", "two paragraphs: kept as written");
  const edited = { ...(page.blocks[0].block as Extract<Block, { kind: "callout" }>), title: "新标题", from: 0 } as EditBlock;
  const out = compose(page, [edited, { ...page.blocks[1].block, from: 1 }]);
  assert.ok(out.ok);
  assert.equal(out.text, "> [!tip]- 新标题\n> 先**焖蒸** 30 秒。\n\n> [!note]\n> 第一段\n>\n> 第二段\n");
  const bare = writeBlocks([{ kind: "callout", type: "warning", fold: "", title: "", content: [] }]);
  assert.equal(bare, "> [!warning]\n");
  assertReadsBack(bare, [{ kind: "callout", type: "warning", fold: "", title: "", content: [] }], "a callout with nothing but its type");
});

test("colours and a highlight (notes-links-chats.md §3): read from `<span style=\"color:…\">` and `==…==`, written back the same", () => {
  const text = "定义是 <span style=\"color:red\">**这个**词</span>，==要紧的 *一句*== 留着。";
  const [block] = readBlocks(text);
  assert.ok(block.kind === "paragraph");
  assert.deepEqual(block.content, [
    { t: "text", text: "定义是 " },
    { t: "text", text: "这个", marks: ["strong"], color: "red" },
    { t: "text", text: "词", color: "red" },
    { t: "text", text: "，" },
    { t: "text", text: "要紧的 ", marks: ["highlight"] },
    { t: "text", text: "一句", marks: ["em", "highlight"] },
    { t: "text", text: " 留着。" },
  ]);
  // Search and the index see the words alone.
  assert.equal(readableBlock(block), "定义是 这个词，要紧的 一句 留着。");
  assert.equal(blockMarkdown(block), text);
  // A colour is part of the block: words coloured differently are a changed block, written again.
  assert.ok(!sameBlock(block, { ...block, content: block.content.map((run) => (run.t === "text" && run.color ? { ...run, color: "blue" as const } : run)) }));
  // Next to CJK punctuation, at a line's start, in a link and in a to-do.
  for (const [one, kinds] of [
    ["字==。==字", ["highlight"]],
    ["==开头==的一行", ["highlight"]],
    ["[<span style=\"color:blue\">蓝的链接</span>](https://example.com)", ["color"]],
    ["- [ ] ==明天== <span style=\"color:purple\">紫</span>", ["highlight", "color"]],
  ] as const) {
    const read = readBlocks(one);
    assert.equal(blockMarkdown(read[0]), one, one);
    for (const kind of kinds) assert.ok(JSON.stringify(read).includes(`"${kind}"`), `${one}: ${kind}`);
  }
});

test("only our own two forms are colours: other HTML, other colour names and `a == b` stay as written", () => {
  for (const kept of ["<span style=\"color:pink\">粉</span>", "<span style=\"color: red\">有空格</span>", "<font color=\"red\">旧写法</font>"]) {
    const [block] = readBlocks(kept);
    assert.ok(block.kind === "paragraph" && !JSON.stringify(block).includes("\"color\":"), kept);
    assert.ok(block.content.some((run) => run.t === "atom"), kept);
  }
  for (const words of ["a == b == c", "x==y", "`==code==`"]) assert.ok(!JSON.stringify(readBlocks(words)).includes("highlight"), words);
  // Equals signs of the words are escaped only where they could open or close a highlight.
  const written = (content: Inline[]) => blockMarkdown({ kind: "paragraph", content });
  assert.equal(written([{ t: "text", text: "a == b" }]), "a == b");
  for (const content of [
    [{ t: "text", text: "x==y" }],
    [{ t: "text", text: "a=" }, { t: "text", text: "b", marks: ["highlight"] }],
    [{ t: "text", text: "=b=", marks: ["highlight"] }],
    [{ t: "text", text: "===" }],
    [{ t: "text", text: "a", marks: ["strong", "highlight"], color: "green" }, { t: "text", text: "b", marks: ["strong"], color: "green" }, { t: "text", text: "c", color: "green" }],
    // An escaped backslash right before the closing `==` is not an escaped `=`.
    [{ t: "text", text: "!\\=", marks: ["highlight"] }, { t: "text", text: "字&" }],
  ] as Inline[][]) {
    const block: Block = { kind: "paragraph", content };
    assert.deepEqual(readBlocks(blockMarkdown(block)), [block], JSON.stringify(content));
  }
  // Code has no colour: the file could not say it.
  const code: Block = { kind: "paragraph", content: [{ t: "text", text: "x", marks: ["code"], color: "red" }] };
  assert.equal(blockMarkdown(code), "`x`");
});

test("a coloured word changed in the editor is saved: the rest of the page is copied, the block reads back with its colour", () => {
  const text = "# 标题\n\n第一段。\n\n第二段 <span style=\"color:orange\">橙色</span>。\n";
  const page = parsePage(text);
  const blocks = page.blocks.map((source, i) => ({ ...source.block, from: i }) as EditBlock);
  const second = blocks[2] as Extract<Block, { kind: "paragraph" }> & EditBlock;
  blocks[2] = { ...second, content: [...second.content, { t: "text", text: "高亮", marks: ["highlight"] }] };
  const saved = compose(page, blocks);
  assert.ok(saved.ok);
  assert.equal(saved.text, "# 标题\n\n第一段。\n\n第二段 <span style=\"color:orange\">橙色</span>。==高亮==\n");
});

test("a mark or a colour on white space alone, where the words beside it lack it, is dropped, and the block still saves", () => {
  const page = parsePage("一段。\n");
  for (const content of [
    [{ t: "text", text: "a" }, { t: "text", text: " ", marks: ["highlight"] }, { t: "text", text: "b" }],
    [{ t: "text", text: "a" }, { t: "text", text: " ", marks: ["strong"] }, { t: "text", text: "b" }],
    [{ t: "text", text: "a" }, { t: "text", text: " ", color: "red" }, { t: "text", text: "b" }],
    [{ t: "text", text: "a", marks: ["highlight"] }, { t: "text", text: "  ", marks: ["highlight"], color: "blue" }],
  ] as Inline[][]) {
    const saved = compose(page, [{ kind: "paragraph", content, from: 0 }]);
    assert.ok(saved.ok, JSON.stringify(content));
    assert.ok(!/<span|====|\*\*\*\*/.test(saved.text), saved.text);
  }
  // Between words that have it, the space keeps it: one highlight over both words.
  const between: Inline[] = [{ t: "text", text: "a", marks: ["highlight"] }, { t: "text", text: " ", marks: ["highlight", "strong"] }, { t: "text", text: "b", marks: ["highlight"] }];
  assert.equal(blockMarkdown({ kind: "paragraph", content: between }), "==a b==");
});

test("a colour that crosses a mark is read as coloured words, so an edit beside it still saves", () => {
  for (const [text, coloured] of [
    ["x <span style=\"color:red\">a **b</span> c** y\n", ["a ", "b"]],
    ["x <span style=\"color:red\">==a</span>== y\n", ["a"]],
  ] as const) {
    const page = parsePage(text);
    const block = page.blocks[0].block;
    assert.ok(block.kind === "paragraph");
    assert.deepEqual(block.content.flatMap((run) => (run.t === "text" && run.color === "red" ? [run.text] : [])), coloured, text);
    assert.ok(!block.content.some((run) => run.t === "atom"), text);
    const saved = compose(page, [{ ...block, content: [{ t: "text", text: "z " }, ...block.content.slice(1)], from: 0 }]);
    assert.ok(saved.ok, text);
  }
  // A colour with no `</span>` after it, or one closed by none, stays as written.
  for (const kept of ["<span style=\"color:red\">no end", "no start</span> here"]) {
    const [block] = readBlocks(kept);
    assert.ok(block.kind === "paragraph" && block.content.some((run) => run.t === "atom"), kept);
    assert.equal(blockMarkdown(block), kept);
  }
});

test("a link to a conversation (notes-links-chats.md §4) is one piece, kept as written through edits beside it", () => {
  const card = "[年会去哪 \\[定了\\]](zirma://chat/c_123)";
  const text = `开头一段。\n\n${card}\n\n说起 [那段](zirma://chat/c_9) 的结论。\n`;
  const page = parsePage(text);
  assert.deepEqual(page.blocks[1].block, { kind: "paragraph", content: [{ t: "atom", raw: card }] });
  const inSentence = page.blocks[2].block;
  assert.ok(inSentence.kind === "paragraph" && inSentence.content.some((run) => run.t === "atom" && run.raw === "[那段](zirma://chat/c_9)"));
  const blocks = page.blocks.map((source, i) => ({ ...source.block, from: i }) as EditBlock);
  blocks[0] = { kind: "paragraph", content: [{ t: "text", text: "改过的开头。" }], from: 0 };
  const saved = compose(page, blocks);
  assert.ok(saved.ok);
  assert.equal(saved.text, `改过的开头。\n\n${card}\n\n说起 [那段](zirma://chat/c_9) 的结论。\n`);
  // A web link stays words with a link on them.
  assert.ok(JSON.stringify(readBlocks("[站](https://example.com)")).includes('"href":"https://example.com"'));
});

test("a link a page may not open (a script, a document in its address, a file) is kept as written, never a link", () => {
  const unsafe = ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<b>x</b>", "vbscript:msgbox(1)", "file:///etc/passwd", "<java\tscript:alert(1)>", "<\u0001javascript:alert(1)>"];
  for (const url of unsafe) {
    const text = `see [click](${url}) here`;
    const [block] = readBlocks(text);
    assert.ok(!JSON.stringify(block).includes('"href"'), url);
    assert.ok(block.kind === "paragraph" && block.content.some((run) => run.t === "atom" && run.raw === `[click](${url})`), url);
    assert.equal(writeBlocks([block]).trim(), text, `${url}: the file stays as it was`);
  }
  for (const url of ["https://example.com/a", "http://example.com", "mailto:someone@example.com", "other.md", "#heading"]) {
    assert.ok(JSON.stringify(readBlocks(`[x](${url})`)).includes(`"href":${JSON.stringify(url)}`), url);
  }
});

test("opensSafely reads an address as a browser does", () => {
  assert.ok(opensSafely("https://example.com") && opensSafely("HTTP://example.com") && opensSafely("mailto:a@example.com") && opensSafely("/api/x"));
  for (const url of ["javascript:alert(1)", " javascript:alert(1)", "java\nscript:alert(1)", "java\tscript:alert(1)", "\u0000javascript:x", "data:text/html,x", "file:///etc/passwd", "blob:https://x/1", "zirma://chat/1", "tel:123"]) {
    assert.equal(opensSafely(url), false, JSON.stringify(url));
  }
});

const plain = (text: string): Inline => ({ t: "text", text });
const marked = (text: string, ...marks: Mark[]): Inline => ({ t: "text", text, marks });
/** Each character of some words (white space left out) with the marks, colour and link on it. */
const looks = (content: readonly Inline[]) => content.flatMap((run) => (run.t !== "text" ? [...run.raw] : [...run.text].map((char) => `${char} ${[...(run.marks ?? [])].sort().join("+")} ${run.color ?? ""} ${run.href ?? ""}`))).filter((one) => /^\S/.test(one));

test("bold beside quotes and brackets is written inside them (notes-seams.md §3.3): the punctuation loses the mark, the words keep it", () => {
  for (const [content, written] of [
    [[plain("这是"), marked("“重点”", "strong"), plain("吗")], "这是“**重点**”吗"],
    [[plain("他说"), marked("（注意）", "strong"), plain("然后")], "他说（**注意**）然后"],
    [[plain("这是"), marked("“重点”", "em"), plain("吗")], "这是“*重点*”吗"],
    [[plain("这是"), marked("“旧的”", "strike"), plain("吗")], "这是“~~旧的~~”吗"],
    // Where the delimiters open and close as they are, nothing changes.
    [[plain("数据"), marked("很重要", "strong"), plain("，所以")], "数据**很重要**，所以"],
    [[plain("he said "), marked("\"this\"", "strong"), plain(" twice")], "he said **\"this\"** twice"],
    [[plain("这是"), marked("“重点”", "highlight"), plain("吗")], "这是==“重点”==吗"],
    // Punctuation alone loses the mark.
    [[plain("甲"), marked("“”", "strong"), plain("乙")], "甲“”乙"],
  ] as const) {
    const block: Block = { kind: "paragraph", content: [...content] };
    assert.equal(blockMarkdown(block), written);
    const saved = compose(parsePage("一段。\n"), [{ ...block, from: 0 }]);
    assert.ok(saved.ok, written);
    assert.deepEqual(looks((readBlocks(saved.text)[0] as { content: Inline[] }).content), looks(writableInline(content)), written);
  }
  // The bold words read back bold.
  assert.deepEqual(readBlocks("这是“**重点**”吗")[0], { kind: "paragraph", content: [plain("这是“"), marked("重点", "strong"), plain("”吗")] });
});

test("marks on the same words, starting and ending in different places, read back as written: `~~` inside the others, a colour outside", () => {
  for (const content of [
    [plain("这是"), marked("删除", "strike"), marked("这个", "strike", "em"), plain("的")],
    [plain("这是"), marked("删除", "strike", "em"), marked("这个", "strike"), plain("的")],
    [plain("甲"), marked("乙", "strong"), marked("丙", "strong", "em"), marked("丁", "em"), plain("戊")],
    [plain("x "), { t: "text", text: "a", marks: ["strong"], color: "red" }, marked("b", "strong"), plain(" y")],
    [plain("看"), marked(" ", "strong", "code"), marked("这里", "strong")],
  ] as Inline[][]) {
    const written = blockMarkdown({ kind: "paragraph", content });
    assert.deepEqual(looks((readBlocks(written)[0] as { content: Inline[] }).content), looks(normalizeInline(content)), written);
  }
  // `!` right before a link is written so the link is not read as a picture.
  const link: Inline[] = [plain("看!"), { t: "text", text: "这里", href: "https://example.com" }];
  assert.equal(blockMarkdown({ kind: "paragraph", content: link }), "看\\![这里](https://example.com)");
  assert.deepEqual(looks((readBlocks("看\\![这里](https://example.com)")[0] as { content: Inline[] }).content), looks(link));
});

test("the read-back compares marks, colours and links too: words that would come back without them are not saved as shown", () => {
  const shown: Block[] = [{ kind: "paragraph", content: [plain("这是“"), marked("重点", "strong"), plain("”和"), { t: "text", text: "红字", color: "red" }, plain("和"), { t: "text", text: "这里", href: "https://example.com" }] }];
  assert.ok(readsBackAs("这是“**重点**”和<span style=\"color:red\">红字</span>和[这里](https://example.com)\n", shown));
  assert.ok(!readsBackAs("这是“重点”和<span style=\"color:red\">红字</span>和[这里](https://example.com)\n", shown));
  assert.ok(!readsBackAs("这是“**重点**”和红字和[这里](https://example.com)\n", shown));
  assert.ok(!readsBackAs("这是“**重点**”和<span style=\"color:red\">红字</span>和这里\n", shown));
  // Its written form counts too: the editor's bold quotes come back as bold words between plain quotes.
  assert.ok(readsBackAs("这是“**重点**”吗\n", [{ kind: "paragraph", content: [plain("这是"), marked("“重点”", "strong"), plain("吗")] }]));
  // A block copied from the file is compared as it is shown, so marks Markdown reads there but would not be written
  // that way do not stop a save beside it.
  const page = parsePage("字**~~“x~~**吗\n\n第二段\n");
  const blocks = asEditor("字**~~“x~~**吗\n\n第二段\n");
  blocks[1] = { ...blocks[1], content: [plain("第二段改了")] } as EditBlock;
  assert.deepEqual(compose(page, blocks), { ok: true, text: "字**~~“x~~**吗\n\n第二段改了\n" });
});

test("bold and italic beside CJK punctuation read as meant, as in a reply; left alone they stay as written (notes-seams.md §9 item 3)", () => {
  const read = (text: string) => (readBlocks(text)[0] as { content: Inline[] }).content;
  // The three rows of notes-seams.md §1.3, written by another app or by Zirma.
  assert.deepEqual(read("这是**“重点”**吗"), [plain("这是"), marked("“重点”", "strong"), plain("吗")]);
  assert.deepEqual(read("他说**（注意）**然后"), [plain("他说"), marked("（注意）", "strong"), plain("然后")]);
  assert.deepEqual(read("数据**很重要**，所以"), [plain("数据"), marked("很重要", "strong"), plain("，所以")]);
  assert.deepEqual(read("**今天：**内容"), [marked("今天：", "strong"), plain("内容")]);
  assert.deepEqual(read("这是*“重点”*吗"), [plain("这是"), marked("“重点”", "em"), plain("吗")]);
  // Strikethrough keeps the strict rule: its tildes stay words, nothing is lost.
  assert.deepEqual(read("这是~~“重点”~~吗"), [plain("这是~~“重点”~~吗")]);
  // A block left alone keeps how it was written while the one beside it is saved.
  const text = "这是**“重点”**吗\n\n第二段\n";
  const other = asEditor(text);
  other[1] = { ...other[1], content: [plain("第二段改了")] } as EditBlock;
  assert.deepEqual(compose(parsePage(text), other), { ok: true, text: "这是**“重点”**吗\n\n第二段改了\n" });
  // Changed, it is written the way every reader gets right: the mark inside the quotes.
  const own = asEditor(text);
  own[0] = { ...own[0], content: [plain("这是"), marked("“重点”", "strong"), plain("呢")] } as EditBlock;
  assert.deepEqual(compose(parsePage(text), own), { ok: true, text: "这是“**重点**”呢\n\n第二段\n" });
});

test("random paragraphs with marks, colours, links and code read back with every mark that can be written; only punctuation, code and white space lose one", () => {
  const next = random(20261219);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)];
  const chars = ["a", "b", "字", "中", "1", " ", "“", "”", "（", "）", "，", "。", "!", "(", ")", "*", "_", "~", "=", "<", "[", "]", "\\", "$", "&", "%", "."];
  const loses = /^[\p{P}\p{S}\s]$/u;
  let paragraphs = 0;
  while (paragraphs < 2000) {
    const href = next() < 0.2 ? "https://example.com/a" : undefined;
    const content: Inline[] = [];
    for (let i = 0, runs = 1 + Math.floor(next() * 4); i < runs; i++) {
      let text = "";
      for (let k = 0, length = 1 + Math.floor(next() * 4); k < length; k++) text += pick(chars);
      const marks: Mark[] = (["strong", "em", "strike", "highlight"] as const).filter(() => next() < 0.4);
      if (next() < 0.05) marks.push("code");
      const color = pick([undefined, undefined, "red", "blue"] as const);
      content.push({ t: "text", text, ...(marks.length ? { marks } : {}), ...(color ? { color } : {}), ...(href && i === 1 ? { href } : {}) });
    }
    if (!content.some((run) => run.t === "text" && /\S/.test(run.text))) continue;
    paragraphs++;
    const saved = compose(parsePage("一段。\n"), [{ kind: "paragraph", content, from: 0 }]);
    assert.ok(saved.ok, `refused: ${JSON.stringify(content)}`);
    const back = readBlocks(saved.text);
    assert.equal(back.length, 1, saved.text);
    assert.deepEqual(looks((back[0] as { content: Inline[] }).content), looks(writableInline(content)), `${saved.text}\n${JSON.stringify(content)}`);
    // The written form leaves out a mark only on punctuation, code and white space.
    const shown = normalizeInline(content).flatMap((run) => (run.t === "text" ? [...run.text].map((char) => ({ char, run })) : []));
    const kept = writableInline(content).flatMap((run) => (run.t === "text" ? [...run.text].map((char) => ({ char, run })) : []));
    shown.forEach(({ char, run }, i) => {
      const other = kept[i].run as Inline & { t: "text" };
      const lost = (run as Inline & { t: "text" }).marks?.filter((mark) => !other.marks?.includes(mark)) ?? [];
      if (lost.length) assert.ok(loses.test(char) || other.marks?.includes("code"), `${char} lost ${lost} in ${JSON.stringify(content)}`);
    });
  }
});
