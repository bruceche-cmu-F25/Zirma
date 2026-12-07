/** Quick notes kept one after another on a page (docs/design/workbench.md §5.2, 速记): each day has its heading
 * (`## 2026-12-06`), and what is noted that day goes under it, at the end of the page. The page is plain Markdown the
 * user can write in as well; nothing of theirs is moved. Pure text in, text out. */

const FRONT = /^﻿?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;
const DAY = /^##\s+(\d{4}-\d{2}-\d{2})\s*$/;

/** What is noted, as it goes in: its ends trimmed, no more than one empty line in a row. Empty when there is nothing. */
export function jotWords(said: string): string {
  return said.replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
}

/** The last day's heading in a page, if it has one. */
function lastDay(lines: readonly string[]): { day: string; line: number } | null {
  for (let at = lines.length - 1; at >= 0; at -= 1) {
    const found = DAY.exec(lines[at]);
    if (found) return { day: found[1], line: at };
  }
  return null;
}

/** The page with `said` noted at its end, under `today`'s heading (made when the page's last day is another). Null
 * when there is nothing to note. */
export function appendJot(text: string, said: string, today: string): string | null {
  const words = jotWords(said);
  if (!words) return null;
  const front = FRONT.exec(text)?.[0] ?? "";
  const body = text.slice(front.length).replace(/\s+$/, "");
  const head = front && !front.endsWith("\n") ? `${front}\n` : front;
  const same = lastDay(body.split("\n"))?.day === today;
  if (!body) return `${head}## ${today}\n\n${words}\n`;
  return `${head}${body}\n\n${same ? "" : `## ${today}\n\n`}${words}\n`;
}

/** The last thing noted on a page, and the day it is under (null when the page has no day's heading above it). */
export function lastJot(text: string): { day: string | null; words: string } | null {
  const lines = text.replace(FRONT, "").replace(/\r\n?/g, "\n").replace(/\s+$/, "").split("\n");
  let end = lines.length;
  while (end > 0 && (!lines[end - 1].trim() || DAY.test(lines[end - 1]))) end -= 1;
  if (!end) return null;
  let start = end - 1;
  while (start > 0 && lines[start - 1].trim() && !DAY.test(lines[start - 1])) start -= 1;
  return { day: lastDay(lines.slice(0, start + 1))?.day ?? null, words: lines.slice(start, end).join("\n") };
}
