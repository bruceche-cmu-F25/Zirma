/** Zirma's words put into one of the user's pages that already exists (docs/design/notes-agent.md §3.4, §3.6).
 *
 * Two ways in: the user presses 「放进这一页」 under an answer (the op `note.put`: that answer, at the cursor, else at the
 * end), or Zirma, asked in words, calls `note_put` (at the end, under a heading, or merged into the page). Both come
 * here, and every write goes through `recordEdit` as Zirma's, so it is one entry in the page's history, names the
 * turn it came from and marks what it added (marks.ts). What is checked here, by code and not by what the model says:
 *
 * - The user's words stay word for word (§3.6 #1). Which blocks are the user's is read from the marks: a block whose
 *   fingerprint is not marked as Zirma's is theirs. Adding never touches them; merging may move them but must keep
 *   every one; anything that would drop or change one is refused, and nothing is written.
 * - Only the page the question was asked on (§3.6 #3): a page the conversation brought in is read, not written.
 * - No line said again and again (§3.6 #5): a write that puts the same block twice in a row is refused, so the model
 *   writes it again; a later write in the same answer may replace what an earlier one put (those blocks are Zirma's).
 * - Said as it is (§3.6 #6): the answer says what went in, or exactly why nothing did.
 * - The file and its history go together (`writeChecked`): one save against the version that was read, never over
 *   another app's write, and put back if the history of it is not kept after all (the write was a step of a proposal
 *   that then failed).
 *
 * A third way in is the lines Zirma found for a page and the user said yes to (offer.ts `bringToPage`): all of one
 * yes put in place with `withWords`, then one write, one entry.
 *
 * Rewriting a whole page (重新整理) is not done here: it is the page's own tidying (tidy.ts), which holds the new
 * version for the user's yes. */
import type { World } from "@zirma/module-kit";
import { ASSISTANT_ACTOR, actingTurn, operatorLog } from "@zirma/module-kit";
import { indexOne, recordEdit } from "./domain.ts";
import { inZirma, type Library } from "./library.ts";
import { blockPrint, parsePage, plainBlock, type SourceBlock } from "./markdown/index.ts";
import { marksOf, type WrittenFrom } from "./marks.ts";
import { bodyOf } from "./tidy.ts";

export type PutHow = "append" | "merge";

export type PutAnswer =
  | { ok: true; page: string; entry: string | null; added: number }
  | { ok: false; reason: "not_found" | "zirma" | "empty" | "other_page" | "own_words" | "repeated" | "changed"; words?: string[] };

export interface PutInput {
  page: string;
  /** Markdown. For `append`, what goes in; for `merge`, the whole page as it should read (its properties kept). */
  text: string;
  how: PutHow;
  /** `append` after this block (its fingerprint): where the cursor was. Several: after the first of them still on the
   * page (a line Zirma brought goes after the one brought before it, else where the cursor was). */
  after?: string | readonly string[] | null;
  /** `append` at the end of the part under this heading (its words). */
  under?: string | null;
  /** `append`, with no cursor: the question asked, to put the answer under the heading it names (§3.4). */
  near?: string | null;
  /** The answer it comes from, when not the turn acting now (the button under an answer). */
  from?: WrittenFrom;
  /** The proposal step it carries out, so the page can take it back (appliedEntries). */
  mark?: string;
}

const SUMMARY = { append: "put", merge: "merged" } as const;

/** Puts Zirma's words into the page, or says why not. */
export function putIntoPage(world: World, library: Library, input: PutInput): PutAnswer {
  if (inZirma(input.page)) return { ok: false, reason: "zirma" };
  // A question asked with a page open may write only that page; the button names its own page.
  const turn = actingTurn(world);
  if (!input.from && turn?.open && turn.open !== input.page) return { ok: false, reason: "other_page" };
  const read = library.read(input.page);
  if (!read) return { ok: false, reason: "not_found" };
  const words = clean(input.text);
  if (!words.trim()) return { ok: false, reason: "empty" };

  const after = input.how === "merge" ? bodyOf(read.text).front + words : insert(read.text, words, input);
  return writeChecked(world, library, { page: input.page, read, after, how: input.how, extra: input.mark ? { proposal: input.mark } : {}, from: input.from });
}

/** A page's text with one more part of Zirma's words after the first of the blocks `after` (fingerprints) still in
 * it, else at its end: how several parts are put in place in memory before one write (`writeChecked`). Null when
 * the words are none. */
export function withWords(text: string, words: string, after: readonly string[]): string | null {
  const part = clean(words);
  return part.trim() ? insert(text, part, { after }) : null;
}

/** One of the user's pages as Zirma would leave it (`after`, made from the version `read`), checked and then written,
 * the file and its history as one: the user's blocks all still there, nothing said twice in a row, one save against
 * the version read, one entry (with `extra`: the proposal steps it carries out). `hooks` is for tests. */
export function writeChecked(world: World, library: Library, input: {
  page: string; read: { text: string; fp: string }; after: string; how: PutHow; extra?: Record<string, unknown>; from?: WrittenFrom;
}, hooks?: { beforeSwap?: () => void }): PutAnswer {
  const before = input.read.text, after = input.after;
  // The user's blocks, by fingerprint: every one must still be there, as often as it was.
  const zirmas = new Set(marksOf(world, input.page).map((mark) => mark.fp));
  const theirs = countPrints(before, (fp) => !zirmas.has(fp));
  const now = countPrints(after, () => true);
  const lost = [...theirs].filter(([fp, n]) => (now.get(fp) ?? 0) < n).map(([fp]) => fp);
  if (lost.length) return { ok: false, reason: "own_words", words: wordsOf(before, lost) };
  const repeated = repeatedPrints(before, after);
  if (repeated.length) return { ok: false, reason: "repeated", words: wordsOf(after, repeated) };
  if (after === before) return { ok: true, page: input.page, entry: null, added: 0 };

  const written = saveOrLeave(library, input.page, input.read.fp, after, hooks);
  if (written === null) return { ok: false, reason: "changed" };
  let entry: string | null = null;
  world.tx(() => {
    // The file is written before its history is. If the history is not kept after all (this fails, or a transaction
    // around it does: the write was a step of a proposal whose later step failed), the file goes back to what was
    // read, so no change of Zirma's is left on the page that its history does not have.
    world.onRollback(() => {
      if (saveOrLeave(library, input.page, written, before) === null) operatorLog(`notes: [[${input.page}]] was changed again before a write that failed could be taken out; it is left as it is`);
    });
    indexOne(world, library, input.page);
    entry = recordEdit(world, input.page, before, after, ASSISTANT_ACTOR, SUMMARY[input.how], { put: input.how, ...input.extra }, input.from);
  });
  const had = countPrints(before, () => true);
  const added = [...now].reduce((sum, [fp, n]) => sum + Math.max(0, n - (had.get(fp) ?? 0)), 0);
  return { ok: true, page: input.page, entry, added };
}

/** Saves a page if the file is still the version `base`, and never over another app's write: one made before is left
 * (null), and one made in the very instant of the swap, which `library.save` sets aside and reports, is put back in
 * place of ours (null too). The fingerprint of what was written, else. */
function saveOrLeave(library: Library, page: string, base: string, text: string, hooks?: { beforeSwap?: () => void }): string | null {
  const saved = library.save(page, base, text, hooks);
  if (saved.ok) return saved.fp;
  if (saved.written && saved.current) library.save(page, saved.written, saved.current.text);
  return null;
}

/** The user's own line put at the end of a page from outside it: a conversation put in a note from the Chats page
 * (docs/design/notes-links-chats.md §4). Not Zirma's words, so no mark: a step of the user's in the page's history. */
export function appendToPage(world: World, library: Library, input: { page: string; text: string }): PutAnswer {
  if (inZirma(input.page)) return { ok: false, reason: "zirma" };
  const read = library.read(input.page);
  if (!read) return { ok: false, reason: "not_found" };
  const words = clean(input.text);
  if (!words.trim()) return { ok: false, reason: "empty" };
  const before = read.text;
  const after = insert(before, words, {});
  const saved = library.save(input.page, read.fp, after);
  if (!saved.ok && !saved.written) return { ok: false, reason: "changed" };
  let entry: string | null = null;
  world.tx(() => {
    indexOne(world, library, input.page);
    entry = recordEdit(world, input.page, before, after, "user", "chat.put");
  });
  return { ok: true, page: input.page, entry, added: 1 };
}

/** The words as a part of a page: no properties of their own, line breaks as `\n`, ending in one. */
function clean(text: string): string {
  const body = bodyOf(text.replace(/\r\n?/g, "\n")).body.replace(/^\n+/, "").replace(/\s+$/, "");
  return body ? `${body}\n` : "";
}

/** `words` added to the page: after the block the cursor was in (a list item: after its whole list), at the end of
 * the part under a heading, else at the end. */
function insert(text: string, words: string, input: Pick<PutInput, "after" | "under" | "near">): string {
  const page = parsePage(text);
  const blocks = page.blocks;
  let at = -1;
  for (const print of [input.after ?? []].flat()) {
    const index = blocks.findIndex((one) => blockPrint(one.block) === print);
    if (index !== -1) { at = endOfRun(blocks, index); break; }
  }
  if (at === -1 && input.under) {
    const wanted = input.under.replace(/^#+\s*/, "").trim().toLowerCase();
    const index = blocks.findIndex((one) => one.block.kind === "heading" && plainBlock(one.block).trim().toLowerCase() === wanted);
    if (index !== -1) at = endOfSection(blocks, index);
  }
  if (at === -1 && input.near) {
    // The heading the question names; of several, the one named most precisely (the longest).
    const asked = input.near.toLowerCase();
    let best = -1, length = 0;
    blocks.forEach((one, index) => {
      if (one.block.kind !== "heading") return;
      const words = plainBlock(one.block).trim().toLowerCase();
      if (words.length >= 2 && words.length > length && asked.includes(words)) { best = index; length = words.length; }
    });
    if (best !== -1) at = endOfSection(blocks, best);
  }
  const bom = page.bom ? "\uFEFF" : "";
  const body = page.body;
  // The page's own line breaks.
  const added = words.replace(/\n/g, page.eol);
  if (at === -1) return `${bom}${body.replace(/\s+$/, "")}${body.trim() ? page.eol + page.eol : ""}${added}`;
  const head = body.slice(0, at).replace(/\s+$/, ""), tail = body.slice(at).replace(/^\s+/, "");
  return `${bom}${head}${page.eol}${page.eol}${added}${tail ? page.eol + tail : ""}`;
}

/** Where the block at `index` ends, a list item with the rest of its list. */
function endOfRun(blocks: readonly SourceBlock[], index: number): number {
  let last = index;
  if (blocks[index].block.kind === "item") while (blocks[last + 1]?.block.kind === "item") last++;
  return blocks[last].end;
}

/** Where the part under the heading at `index` ends: before the next heading as high or higher. */
function endOfSection(blocks: readonly SourceBlock[], index: number): number {
  const heading = blocks[index].block;
  const level = heading.kind === "heading" ? heading.level : 6;
  let last = index;
  while (blocks[last + 1] && !(blocks[last + 1].block.kind === "heading" && (blocks[last + 1].block as { level: number }).level <= level)) last++;
  return blocks[last].end;
}

function countPrints(text: string, keep: (fp: string) => boolean): Map<string, number> {
  const counts = new Map<string, number>();
  for (const one of parsePage(text).blocks) {
    const fp = blockPrint(one.block);
    if (fp && keep(fp)) counts.set(fp, (counts.get(fp) ?? 0) + 1);
  }
  return counts;
}

/** Blocks the write puts twice in a row, which the page did not already have twice in a row. */
function repeatedPrints(before: string, after: string): string[] {
  const pairs = (text: string) => {
    const prints = parsePage(text).blocks.map((one) => blockPrint(one.block));
    return new Set(prints.flatMap((fp, i) => (fp && fp === prints[i + 1] ? [fp] : [])));
  };
  const had = pairs(before);
  return [...pairs(after)].filter((fp) => !had.has(fp));
}

/** The words of the blocks with these fingerprints, for the answer. */
function wordsOf(text: string, prints: readonly string[]): string[] {
  const wanted = new Set(prints);
  return parsePage(text).blocks.flatMap((one) => (wanted.has(blockPrint(one.block) ?? "") ? [plainBlock(one.block).slice(0, 120)] : [])).slice(0, 5);
}
