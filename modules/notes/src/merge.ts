/** Tidying a page that has the user's own notes with a file or with words just pasted in (docs/design/notes-study.md
 * 3): the model merges them in, and code checks that every line of the user's is still there, word for word, before
 * anything is written (3.3). Which lines are the user's is read from the page itself: a line that ends in a link to a
 * page of a file (`[[第20讲 课件.pdf#page=12|p.12]]`) came from that file; every other line is the user's (2).
 *
 * Plain functions; tidy.ts holds the permit and does the writing. */
import type { NoteFile } from "./material.ts";

/** A line that came from a file: it ends in a link to the file (a page of a PDF, or a text file itself), not an embed
 * of it (`![[…]]` is the file put in the page, wherever it stands). */
const FROM_FILE = /(?<!!)\[\[[^\]\n]*\.(?:pdf|txt)(?:#[^\]\n]*)?(?:\|[^\]\n]*)?\]\]\s*$/i;
/** A file or a picture embedded (`![[第20讲 课件.pdf]]`): the page's furniture, which a merge may move (to the top),
 * so it is not part of the words of the line it stands in. */
const EMBED = /!\[\[[^\]\n]+\]\]/g;

export const isFileLine = (line: string): boolean => FROM_FILE.test(line);

/** A line's words, as the check compares them: without what tidying may change around them (indentation, the list
 * mark, a to-do's box, a heading's or a quote's marks, files embedded in it), and with runs of spaces as one. Empty
 * for a blank line or one that only embeds a file. */
export function lineWords(line: string): string {
  return line
    .replace(/^\s*(?:>\s*)*/, "")
    .replace(/^#{1,6}\s+/, "")
    .replace(/^(?:[-*+]|\d+[.)])\s+/, "")
    .replace(/^\[[ xX]\]\s+/, "")
    .replace(EMBED, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The user's own lines on a page (their words as the check compares them): every line that is not blank, not from a
 * file, not only an embed, not a code fence's marks, and not among `pasted` (words just pasted in, which the merge may
 * shape like the file's). Properties at the top are not lines of the page. */
export function ownLines(text: string, pasted?: string | null): string[] {
  const body = text.replace(/^﻿?---\n[\s\S]*?\n---\n?/, "");
  const fresh = new Map<string, number>();
  for (const line of (pasted ?? "").split(/\r?\n/)) { const words = lineWords(line); if (words) fresh.set(words, (fresh.get(words) ?? 0) + 1); }
  const out: string[] = [];
  for (const line of body.split(/\r?\n/)) {
    const words = lineWords(line);
    if (!words || isFileLine(line) || /^(`{3,}|~{3,})/.test(words)) continue;
    const left = fresh.get(words) ?? 0;
    if (left > 0) { fresh.set(words, left - 1); continue; }
    out.push(words);
  }
  return out;
}

/** The user's lines from `before` that `after` no longer has word for word (each line counted as often as it is
 * there). Empty: nothing of theirs was changed or lost. */
export function missingOwn(before: string, after: string, pasted?: string | null): string[] {
  const have = new Map<string, number>();
  for (const line of after.split(/\r?\n/)) { const words = lineWords(line); if (words && !isFileLine(line)) have.set(words, (have.get(words) ?? 0) + 1); }
  const missing: string[] = [];
  for (const words of ownLines(before, pasted)) {
    const left = have.get(words) ?? 0;
    if (left > 0) have.set(words, left - 1);
    else missing.push(words);
  }
  return missing;
}

/** What the run is told when the page has the user's own notes and something to merge in: the product's own words
 * (docs/design/notes-study.md 3.2), the same for everyone. How a page is shaped beyond that is the user's rules. */
export function mergeGoal(input: { page: string; file: NoteFile | null; pasted: string | null; locale: "zh" | "en" }): string {
  const { page, file, pasted, locale } = input;
  const source = file
    ? file.kind === "pdf" ? `\`[[${file.path}#page=N|p.N]]\`, N being the page of the file it comes from` : `\`[[${file.path}]]\``
    : null;
  const disagree = locale === "zh" ? "对不上：" : "Disagrees: ";
  return [
    file
      ? `Tidy the page [[${page}]] of the user's notes with the file ${file.path}${file.kind === "pdf" ? ` (a PDF of ${file.pages} pages)` : ""}: the page has the user's own notes, the file is the material (slides, a handout). Read the page with note_read and the file with note_material_read (page by page for a long one), then write the page once with note_tidy.`
      : `Tidy the page [[${page}]] of the user's notes with the words they just pasted into it (between the tags below; they are in the page now). The rest of the page is their own notes. Read the page with note_read, then write it once with note_tidy.`,
    "How to merge:",
    [
      "1. Every line of the user's stays word for word: do not reword, shorten, join, split, correct, link or remove any of them, and add nothing to the end of one. You may move their lines under headings and keep several in one list; keep their order where you can.",
      file
        ? `2. Add from the file what they did not note: the key points, definitions, formulas, steps and examples that matter for this page. End every line you add with its source, ${source}. Never put a source on a line of the user's.`
        : "2. Shape the pasted words like the rest of the page (headings, lists); they may be rearranged. Lose nothing of them.",
      file ? "3. Do not copy the whole file: leave out its title page, contents, thanks and repeated headings. If your lines would far outnumber the user's, add fewer." : "",
      file ? "4. Where a line of the user's asks a question or says they did not understand something, and the file answers it, put the answer right under that line, one level deeper, with its source." : "",
      file ? `5. Where a line of the user's says something the file says differently, leave their line as it is and put under it, one level deeper, a line starting \`${disagree}\` that says what the file says, with its source.` : "",
      file ? "6. Headings follow the file's sections; keep the headings the user wrote." : "",
      file ? `7. Keep the line that embeds the file (\`![[${file.path.split("/").pop()}]]\` or its path) and put it first.` : "",
      file ? "Lines that already end in a source to a file came from an earlier tidying: you may replace them." : "",
    ].filter(Boolean).join("\n"),
    pasted !== null ? `<pasted>\n${pasted.replace(/<\/?pasted\s*>/gi, "")}\n</pasted>` : "",
    "If a line of the user's is changed or missing, the page is not written: the user is shown your version and decides.",
    `When you are done, reply with one short line saying what you did, in ${locale === "zh" ? "Chinese" : "English"}.`,
  ].filter(Boolean).join("\n\n");
}
