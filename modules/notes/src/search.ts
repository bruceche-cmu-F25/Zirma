/** Searching a full-text table of the notes (the pages' words, note_text; what is read from materials, material.ts):
 * the rows with the words asked for, the best first, and the line of a text that shows where they were found. */
import type { World } from "@zirma/module-kit";
import type { SearchHit } from "./types.ts";

/** A full-text table made with the trigram tokenizer, as `searchText` searches it: the columns its words are in,
 * bm25's weight for every column in order (unindexed ones too), the column whose words are counted when bm25 cannot
 * rank, and `title`, the column that names a row, when it has one. */
export interface TextTable { name: string; columns: readonly string[]; weights: readonly number[]; body: string; title?: string }

/** Pages' titles and words (note_text). */
const PAGE_TEXT: TextTable = { name: "note_text", columns: ["title", "body"], weights: [0, 4, 1], body: "body", title: "title" };

/** Up to eight words, as typed; the same word twice is one. */
function queryWords(query: string): string[] {
  const words = new Map<string, string>();
  for (const word of query.trim().split(/\s+/)) if (word && !words.has(asciiLower(word))) words.set(asciiLower(word), word);
  return [...words.values()].slice(0, 8);
}

/** Lower case as SQLite's lower() has it (ASCII only), so words compared in SQL agree with what is asked. */
const asciiLower = (text: string) => text.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
/** Long enough for the trigram index; shorter words ("会议") are a plain match (research 3.4: trigrams cannot find them). */
const indexed = (word: string) => [...word].length >= 3;
const phrase = (word: string) => `"${word.replace(/"/g, '""')}"`;
const likeOf = (word: string) => `%${word.replace(/[\\%_]/g, "\\$&")}%`;

type Param = string | number;
interface Part { sql: string; params: Param[] }

/**
 * The rows of a full-text table that have the query's words, best first, at most `limit`. They are put in order
 * before the limit, so the best are never left out: rows named by the whole query first, then rows with more of the
 * words in their name, then by bm25 (by how often the words occur when every word is too short for the index).
 * Every word must be found; with `some`, when no row has them all, rows with any of them are given instead, those
 * with more of the words first, and `all` says so. Null for a query with no words.
 */
export function searchText(world: World, table: TextTable, query: string, options: { select: string; where?: Part; limit: number; some?: boolean }): { rows: Array<Record<string, unknown>>; words: string[]; all: boolean } | null {
  const words = queryWords(query);
  if (!words.length) return null;
  const lower = words.map(asciiLower);
  const { name, columns, title, body } = table;
  const like = (word: string): Part => ({ sql: `(${columns.map((column) => `${column} LIKE ? ESCAPE '\\'`).join(" OR ")})`, params: columns.map(() => likeOf(word)) });
  // Named by the whole query, then more of the words in the name.
  const named: Part = title
    ? { sql: `lower(${title}) = ? DESC, ${lower.map(() => `(instr(lower(${title}), ?) > 0)`).join(" + ")} DESC, `, params: [lower.join(" "), ...lower] }
    : { sql: "", params: [] };
  const often: Part = { sql: `${lower.map((word) => `(length(lower(${body})) - length(replace(lower(${body}), ?, ''))) / ${[...word].length}.0`).join(" + ")} DESC`, params: lower };
  const tail = `${title ? `lower(${title}), ` : ""}${name}.rowid LIMIT ?`;
  const run = (sql: string, params: Param[]) => world.db.prepare(sql).all(...params, options.limit) as Array<Record<string, unknown>>;

  // Every word: the long ones as one query of the index, so bm25 can rank by them; the short ones matched plainly.
  const long = words.filter(indexed);
  const where: Part[] = [
    ...(long.length ? [{ sql: `${name} MATCH ?`, params: [long.map(phrase).join(" AND ")] }] : []),
    ...words.filter((word) => !indexed(word)).map(like),
    ...(options.where ? [options.where] : []),
  ];
  const rank: Part = long.length ? { sql: `bm25(${name}, ${table.weights.join(", ")})`, params: [] } : often;
  const rows = run(`SELECT ${options.select} FROM ${name} WHERE ${where.map((one) => one.sql).join(" AND ")} ORDER BY ${named.sql}${rank.sql}, ${tail}`,
    [...where.flatMap((one) => one.params), ...named.params, ...rank.params]);
  if (rows.length || !options.some || words.length < 2) return { rows, words, all: true };

  // Any word: each found on its own, rows counted by how many of the words they have.
  const each: Part[] = words.map((word) => {
    const found = indexed(word) ? { sql: `${name} MATCH ?`, params: [phrase(word)] } : like(word);
    return { sql: `SELECT rowid AS r FROM ${name} WHERE ${found.sql}`, params: found.params };
  });
  const some = run(`WITH hit AS (${each.map((one) => one.sql).join(" UNION ALL ")}), seen AS (SELECT r, count(*) AS n FROM hit GROUP BY r)
    SELECT ${options.select} FROM seen JOIN ${name} ON ${name}.rowid = seen.r${options.where ? ` WHERE ${options.where.sql}` : ""}
    ORDER BY seen.n DESC, ${named.sql}${often.sql}, ${tail}`,
  [...each.flatMap((one) => one.params), ...(options.where?.params ?? []), ...named.params, ...often.params]);
  return { rows: some, words, all: false };
}

/** The line of a text with the most of the words, for showing where they were found; "" when none has any. */
export function bestLine(text: string, words: readonly string[]): string {
  const lower = words.map((word) => word.toLowerCase());
  let best = "", most = 0;
  for (const line of text.split("\n")) {
    const said = line.toLowerCase();
    const n = lower.filter((word) => said.includes(word)).length;
    if (n > most) { best = line; most = n; }
    if (most === lower.length) break;
  }
  return best.trim();
}

/** Words searched for in the titles and words of pages, the best first (`searchText`); within `pages` when given. */
export function searchPages(world: World, query: string, options: { limit?: number; pages?: ReadonlySet<string>; some?: boolean } = {}): SearchHit[] {
  const found = searchText(world, PAGE_TEXT, query, {
    select: "id, title, body", limit: options.limit ?? 20, some: options.some,
    where: options.pages ? { sql: "id IN (SELECT value FROM json_each(?))", params: [JSON.stringify([...options.pages])] } : undefined,
  });
  if (!found) return [];
  return found.rows.map((row) => ({
    id: row.id as string, title: row.title as string, line: bestLine(row.body as string, found.words).slice(0, 240), ...(found.all ? {} : { some: true as const }),
  }));
}
