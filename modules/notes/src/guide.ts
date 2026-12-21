/** How Zirma writes a page of the user's notes (docs/design/writing-style.md v0.4): one writing guide of its own, in
 * two parts, "keeping" (shaping what the user put in a page into a note: tidying, merging, drafting) and "explaining"
 * (a file explained on a page). It is the product's craft, like a tool's description, and improves with the product;
 * there is nothing here for the user to keep up. How one page should read is said on that page, to Zirma, and the
 * page as it then is carries it; lasting wishes are the user's general preferences, which every run reads.
 *
 * Before v0.4 the two parts were the user's to edit (notes-zirma.md 2.3, notes-study.md 4.4), kept in `note_rules`.
 * Words a user saved there that differ from what was shown as the sample still stand in for their part, until they
 * remove them in Settings. */
import { recordDomainEvent, type World } from "@zirma/module-kit";
import type { Locale } from "./kept-format.ts";
import { TEXT_COLORS } from "./markdown/model.ts";

export type GuidePart = "keep" | "explain";

/** The colours a page can have (model.ts), as each guide names them. */
const COLOURS = { zh: TEXT_COLORS.join("、"), en: `${TEXT_COLORS.slice(0, -1).join(", ")} and ${TEXT_COLORS.at(-1)}` };

export const WRITING_GUIDE: Record<GuidePart, Record<Locale, string>> = {
  keep: {
    zh: `整理是加结构，不是写摘要。

- 不丢内容：事实、数字、名字、要紧的原话都留着。只加标题、小标题、列表、表格、代码块和待办。
- 不加自己的话：不评论，不补我没写的事实。拿不准怎么排的地方保持原样。
- 先认出是什么，再排：
  - 会议或聊天记录：结论在前，然后各人说了什么，要做的事写成待办。
  - 长文章：最上面两三行要点，下面照正文的结构分小标题。
  - 代码或命令：放进代码块，上面一句它是做什么的。
  - 像表格的：排成表格。
  - 一两句想法：不动，只起个名字。
  - 一个网址：写要点和几句摘录，不搬全文。
- 标题要短，照我最上层那些页起名的样子。
- 提到我已有的页，写成 [[双链]]；不链到还不存在的页。
- 一行只有一个网址，这一行就是一张卡；一段对话写成一行 \`[对话的标题](zirma://chat/…)\`，也是一张卡（只写地址不是）。
- 不上颜色、不加高亮：那是我自己的记法，我标过的照原样留着。我说了才上（比如「把定义都标红」），写成 \`<span style="color:red">…</span>\` 或 \`==…==\`，颜色只有 ${COLOURS.zh}。
- 语言跟着材料。`,
    en: `Tidying adds structure. It is not a summary.

- Lose nothing: facts, numbers, names and the sentences that matter all stay. Add only headings, lists, tables, code blocks and to-dos.
- Add nothing of your own: no comments, no facts I did not write. Where you are unsure how to arrange something, leave it as it is.
- See what it is first, then arrange it:
  - Meeting or chat notes: what was decided first, then who said what, and things to do as to-dos.
  - A long article: two or three lines of key points at the top, then headings that follow the text.
  - Code or commands: in a code block, with one line above saying what it does.
  - Something like a table: make it a table.
  - A thought of a sentence or two: leave it, only give it a name.
  - A web address: the key points and a few quotes, not the whole text.
- Short titles, like the names of my top pages.
- When it mentions a page I already have, link it as [[Name]]; never link to a page that does not exist.
- A web address alone on a line is shown as its card; so is a conversation written alone on a line as \`[its title](zirma://chat/…)\` (its bare address is not).
- No colours, no highlights: they are my own way of marking things, and the ones I made stay as they are. Add them only when I ask ("make the definitions red"), written as \`<span style="color:red">…</span>\` or \`==…==\`; the colours are ${COLOURS.en}.
- Write in the language of the material.`,
  },
  explain: {
    zh: `先一句话说这是什么。
重点列五到八条，用平常话，每条指回原文。
讲解由浅入深，一段讲一件事：先一句直觉（可以打个比方），再说准确的意思（定义、公式、成立的条件），最后说容易误解或容易混的地方。
术语第一次出现时说它是什么意思。
深度：本科生能看懂；用户要更浅或更深时，照用户说的。
数据表不打比方：说它有哪些列、数字大概怎么分布、哪里不寻常、值得比较什么。
最后列出值得记住的词，一个一行，说清是什么。
用中文写，原文里的专有名词可以留着原文。`,
    en: `First, one line on what it is.
Five to eight key points in plain words, each pointing back to the source.
Explain from shallow to deep, one thing a paragraph: first the intuition in a sentence (an analogy is fine), then the precise meaning (definition, formula, when it holds), last what is easy to misread or mix up.
Say what a term means the first time it comes up.
Depth: an undergraduate can follow it, unless the user asks for simpler or deeper.
For a table, no analogies: say what its columns are, how the numbers are spread, what is unusual, what is worth comparing.
Last, the terms worth remembering, one a line, each saying what it is.
Write in English.`,
  },
};

/** What installs were shown as the sample before v0.4, where it differs from the guide: words equal to it are no one's own. */
export const SHOWN_BEFORE: Record<GuidePart, readonly string[]> = {
  keep: [],
  explain: [
    `先一句话说这是什么。
重点列五到八条，用平常话，每条指回原文。
讲解由浅入深，一段讲一件事：先一句直觉（可以打个比方），再说准确的意思（定义、公式、成立的条件），最后说容易误解或容易混的地方。
术语第一次出现时说它是什么意思。
深度：本科生能看懂。想更浅就把这一行改成「入门」，更深就改成「研究」。
数据表不打比方：说它有哪些列、数字大概怎么分布、哪里不寻常、值得比较什么。
最后列出值得记住的词，一个一行，说清是什么。
用中文写，原文里的专有名词可以留着原文。`,
    `First, one line on what it is.
Five to eight key points in plain words, each pointing back to the source.
Explain from shallow to deep, one thing a paragraph: first the intuition in a sentence (an analogy is fine), then the precise meaning (definition, formula, when it holds), last what is easy to misread or mix up.
Say what a term means the first time it comes up.
Depth: an undergraduate can follow it. Change this line to "beginner" for simpler, or "research" for deeper.
For a table, no analogies: say what its columns are, how the numbers are spread, what is unusual, what is worth comparing.
Last, the terms worth remembering, one a line, each saying what it is.
Write in English.`,
  ],
};

/** The column of `note_rules` each part's old words are in. */
const COLUMN = { keep: "tidy", explain: "explain" } as const;

const isOwn = (part: GuidePart, text: string | null | undefined): text is string => {
  const said = text?.trim();
  return !!said && ![...Object.values(WRITING_GUIDE[part]), ...SHOWN_BEFORE[part]].some((sample) => sample.trim() === said);
};

/** The words a user saved before v0.4, for each part they changed: null where there are none. */
export function oldRules(world: World): Record<GuidePart, string | null> {
  const row = world.db.prepare("SELECT tidy, explain FROM note_rules WHERE one = 1").get() as { tidy?: string; explain?: string | null } | undefined;
  return { keep: isOwn("keep", row?.tidy) ? row!.tidy! : null, explain: isOwn("explain", row?.explain) ? row!.explain! : null };
}

/** Removes the user's old words for one part: from then on Zirma's guide is followed. */
export function forgetOldRules(world: World, part: GuidePart): void {
  world.tx((db) => {
    if (!oldRules(world)[part]) return;
    db.prepare(`UPDATE note_rules SET ${COLUMN[part]} = ${part === "keep" ? "''" : "NULL"}, at = ? WHERE one = 1`).run(new Date().toISOString());
    recordDomainEvent(world, { kind: "note.rules_forgotten", subject: "note:library", actor: "user", payload: { part } });
  });
}

/** The words a run follows for one part: the user's old ones where they kept some, else the guide. */
export function guideFor(world: World, locale: Locale, part: GuidePart): string {
  return oldRules(world)[part] ?? WRITING_GUIDE[part][locale];
}

/** One part as a run reads it, fenced, so nothing in it can pass for anything but words about writing a page. */
export function fencedGuide(world: World, locale: Locale, part: GuidePart): string {
  const tag = part === "keep" ? "note_rules" : "explain_rules";
  return `<${tag}>\n${guideFor(world, locale, part).replace(new RegExp(`</?${tag}\\s*>`, "gi"), "")}\n</${tag}>`;
}
