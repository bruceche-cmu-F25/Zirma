/** How a goal's own file is read (docs/design/goals.md 4.1): by its shape, never by the words of a heading, so a file
 * written in any language, by hand or in Obsidian, reads the same. It has properties (`zirma-goal`, `created`,
 * `deadline`, `pace`, `state`, `group`, `color`, `reads`, `tidy`), then the goal in one paragraph, then a second-level
 * heading under which the user says why they want it. Its other pages are pages of the notes, whose words are the
 * user's: nothing is read out of them.
 *
 * Every property of the goal's file is read here and nowhere else, so each is read by the same rules: among the
 * properties only, never in the page's words, and whatever the file's line ends are. Nothing here touches a disk. */
import { readsOf } from "./types.ts";

const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
// Closing hashes count only after a space (`## Title ##`): "C#" at the end of a title is part of the title.
const HEADING = /^(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;

/** The lines of a text and where its properties end (the line after the closing `---`; 0 when it has none). */
function linesOf(text: string): { lines: string[]; bodyAt: number } {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return { lines, bodyAt: 0 };
  const close = lines.findIndex((line, index) => index > 0 && /^(---|\.\.\.)\s*$/.test(line));
  return { lines, bodyAt: close === -1 ? 0 : close + 1 };
}

const tidy = (lines: readonly string[]) => lines.join("\n").replace(/^\s*\n/, "").trimEnd();

export interface GoalFile {
  id: string | null;
  sentence: string;
  why: string;
  deadline: string | null;
  pace: number | null;
  /** `state:` and `color:` as written, lower-cased; null when the file says neither. Whether each is one the shelf
   * knows is the reader's to say. */
  state: string | null;
  color: string | null;
  /** `group:` as the user wrote it: the group its folder stands in on the shelf. */
  group: string | null;
  /** `reads:`: the sites the user let Zirma read on this thing's desk (docs/design/workbench.md §16.6), each a host
   * as `siteOf` writes it. Empty when the file says none. */
  reads: string[];
  /** `created:`: the day the folder was made, `YYYY-MM-DD` (a time written after the day is left out); null when the
   * file says none. */
  created: string | null;
  /** Whether its desk is tidied by itself (tidy.ts): false only when the user wrote `tidy: off` (or `false`, `no`). */
  tidy: boolean;
}

export const isDate = (value: unknown): value is string => typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value);

/** A property's value as written: quoted or not. Only the plain values this module writes are read. */
function property(lines: readonly string[], bodyAt: number, key: string): string | null {
  for (const line of lines.slice(1, Math.max(1, bodyAt - 1))) {
    if (!line.startsWith(`${key}:`)) continue;
    const raw = line.slice(key.length + 1).trim();
    if (/^".*"$/.test(raw)) { try { return String(JSON.parse(raw)); } catch { return raw.slice(1, -1); } }
    return /^'.*'$/.test(raw) ? raw.slice(1, -1) : raw;
  }
  return null;
}

/** Where the goal's file keeps its three pieces, as lines: the sentence from `start` to the first heading, the words
 * under that heading up to `next`, and the rest. A first-level heading at the very top is the page's own title (a
 * file written by hand often has one): the sentence starts after it. */
function goalShape(text: string) {
  const { lines, bodyAt } = linesOf(text);
  let fence: string | null = null, heading = -1, next = lines.length, start = bodyAt, words = false;
  for (let index = bodyAt; index < lines.length; index++) {
    const mark = FENCE.exec(lines[index])?.[1];
    if (mark) { if (!fence) fence = mark[0]; else if (mark[0] === fence) fence = null; words = true; continue; }
    if (fence) continue;
    const found = HEADING.exec(lines[index]);
    if (found && found[1].length === 1 && !words && heading === -1 && start === bodyAt) { start = index + 1; continue; }
    if (!found || found[1].length > 2) { words ||= !!lines[index].trim(); continue; }
    if (heading === -1) heading = index;
    else { next = index; break; }
  }
  return { lines, start, heading, next, bodyAt };
}

/** A page's words without its properties, line by line as they were. */
export function wordsOf(text: string): string {
  const { lines, bodyAt } = linesOf(text);
  return lines.slice(bodyAt).join("\n");
}

export function readGoal(text: string): GoalFile {
  const { lines, bodyAt, start, heading, next } = goalShape(text);
  const pace = Number(property(lines, bodyAt, "pace"));
  const deadline = property(lines, bodyAt, "deadline");
  const created = property(lines, bodyAt, "created")?.slice(0, 10);
  return {
    id: property(lines, bodyAt, "zirma-goal") || null,
    sentence: lines.slice(start, heading === -1 ? lines.length : heading).join("\n").trim().replace(/\s*\n\s*/g, " "),
    why: heading === -1 ? "" : tidy(lines.slice(heading + 1, next)),
    deadline: isDate(deadline) ? deadline : null,
    pace: Number.isInteger(pace) && pace >= 1 && pace <= 7 ? pace : null,
    state: property(lines, bodyAt, "state")?.toLowerCase() || null,
    color: property(lines, bodyAt, "color")?.toLowerCase() || null,
    group: property(lines, bodyAt, "group") || null,
    reads: readsOf(property(lines, bodyAt, "reads")),
    created: isDate(created) ? created : null,
    tidy: !/^(off|false|no)$/i.test(property(lines, bodyAt, "tidy") ?? ""),
  };
}

/** The goal's file with its sentence or its "why" rewritten. Its properties, its title if it has one, the heading's
 * own words and anything the user wrote after the "why" stay as they are. `whyHeading` is used only when the file has no
 * heading yet and there is a why to put under it: a file with no why gets no empty heading. */
export function writeGoal(text: string, patch: { sentence?: string; why?: string }, whyHeading: string): string {
  const { lines, bodyAt, start, heading, next } = goalShape(text);
  const now = readGoal(text);
  const sentence = (patch.sentence ?? now.sentence).trim().replace(/\s*\n\s*/g, " ");
  const why = (patch.why ?? now.why).trim();
  const bom = text.startsWith("﻿") ? "﻿" : "";
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const rest = heading === -1 ? [] : lines.slice(next);
  const head = heading === -1 ? (why ? [`## ${whyHeading}`, ""] : []) : [lines[heading], ""];
  const body = [sentence, "", ...head, ...(why ? [...why.split(/\r?\n/), ""] : []), ...rest];
  while (body.length && !body.at(-1)!.trim()) body.pop();
  return bom + [...lines.slice(0, start), ...(start > bodyAt ? [""] : []), ...body, ""].join(eol);
}
