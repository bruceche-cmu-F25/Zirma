/** A CSV put in the notes, as a model is given it (docs/design/notes-study.md 4.5): never the whole table, but what is
 * worked out on this Mac first: how many rows and columns, each column's type, how many cells are empty, a number
 * column's least, greatest, mean and median, a text column's commonest values, a date column's range; and a sample
 * of rows, each with its number. Other rows are read from the file when asked for, by number.
 *
 * Plain functions over the file's text; material.ts keeps what they give. */

export interface Table { header: string[]; rows: string[][]; delimiter: string }

/** The delimiter a CSV uses, by which of comma, semicolon and tab splits its first lines most evenly. */
function delimiterOf(text: string): string {
  const lines = text.split(/\r?\n/).filter((line) => line.trim()).slice(0, 20);
  let best = ",", score = -1;
  for (const delimiter of [",", ";", "\t"]) {
    const counts = lines.map((line) => splitLine(line, delimiter).length);
    if (!counts.length || counts[0] < 2) continue;
    const same = counts.filter((count) => count === counts[0]).length;
    if (same * counts[0] > score) { score = same * counts[0]; best = delimiter; }
  }
  return best;
}

/** One line's cells, with quoted cells ("a, b", "say ""hi""") as RFC 4180 has them. A quoted cell with a line
 * break in it is joined by `parseCsv` before this is asked. */
function splitLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cell = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && !cell) quoted = true;
    else if (char === delimiter) { cells.push(cell); cell = ""; }
    else cell += char;
  }
  cells.push(cell);
  return cells.map((one) => one.trim());
}

/** The table a CSV holds. The first line is its header unless it looks like data (all numbers), then the columns
 * are named by their place. */
export function parseCsv(text: string): Table {
  const clean = text.replace(/^﻿/, "");
  const delimiter = delimiterOf(clean);
  // Lines, with a line break inside quotes kept in its cell.
  const lines: string[] = [];
  let open = "";
  for (const line of clean.split(/\r?\n/)) {
    const joined = open ? `${open}\n${line}` : line;
    if (((joined.match(/"/g) ?? []).length % 2) === 1) { open = joined; continue; }
    open = "";
    if (joined.trim()) lines.push(joined);
  }
  if (open.trim()) lines.push(open);
  const all = lines.map((line) => splitLine(line, delimiter));
  const first = all[0] ?? [];
  const headed = first.length > 0 && !first.every((cell) => cell !== "" && isNumber(cell));
  const width = Math.max(0, ...all.map((row) => row.length));
  const header = headed ? Array.from({ length: width }, (_, i) => first[i] || `${i + 1}`) : Array.from({ length: width }, (_, i) => `${i + 1}`);
  return { header, rows: headed ? all.slice(1) : all, delimiter };
}

const isNumber = (cell: string) => /^[-+]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?%?$/.test(cell.replace(/\s/g, ""));
const toNumber = (cell: string) => Number(cell.replace(/[\s,%]/g, ""));
const isDate = (cell: string) => /^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}([ T]\d{1,2}:\d{2}(:\d{2})?)?$/.test(cell) && !Number.isNaN(Date.parse(cell.replace(/[/.]/g, "-")));
const round = (n: number) => (Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 100) / 100);

/** What the table is, in words a model reads: its size, then each column. */
export function profile(table: Table, name: string): string {
  const lines = [`${name}: ${table.rows.length} rows, ${table.header.length} columns, separated by ${table.delimiter === "\t" ? "tabs" : `"${table.delimiter}"`}.`, ""];
  table.header.forEach((column, index) => {
    const cells = table.rows.map((row) => row[index] ?? "");
    const filled = cells.filter((cell) => cell !== "");
    const empty = cells.length - filled.length;
    const blank = empty ? `, ${empty} empty` : "";
    if (filled.length && filled.every(isNumber)) {
      const values = filled.map(toNumber).sort((a, b) => a - b);
      const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
      const median = values.length % 2 ? values[(values.length - 1) / 2] : (values[values.length / 2 - 1] + values[values.length / 2]) / 2;
      lines.push(`- ${column}: numbers${blank}; least ${round(values[0])}, greatest ${round(values.at(-1)!)}, mean ${round(mean)}, median ${round(median)}`);
    } else if (filled.length && filled.every(isDate)) {
      const sorted = [...filled].sort();
      lines.push(`- ${column}: dates${blank}; from ${sorted[0]} to ${sorted.at(-1)}`);
    } else {
      const counts = new Map<string, number>();
      for (const cell of filled) counts.set(cell, (counts.get(cell) ?? 0) + 1);
      const common = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
      const distinct = counts.size === filled.length ? "every value different" : `${counts.size} different values; commonest ${common.map(([value, count]) => `"${value.slice(0, 40)}" (${count})`).join(", ")}`;
      lines.push(`- ${column}: text${blank}; ${distinct}`);
    }
  });
  return lines.join("\n");
}

/** Rows by their numbers (counted from 1 after the header), each as `row N: column = value; …`. */
export function rowsText(table: Table, numbers: readonly number[]): string {
  return numbers
    .filter((n) => n >= 1 && n <= table.rows.length)
    .map((n) => `row ${n}: ${table.header.map((column, i) => `${column} = ${table.rows[n - 1][i] ?? ""}`).join("; ")}`)
    .join("\n");
}

/** The sample a model is given: the first 20 rows, the last 10, and 20 spread evenly between. */
export function sampleRows(table: Table): number[] {
  const total = table.rows.length;
  const picked = new Set<number>();
  for (let n = 1; n <= Math.min(20, total); n++) picked.add(n);
  for (let n = Math.max(1, total - 9); n <= total; n++) picked.add(n);
  const middle = total - 30;
  if (middle > 0) for (let i = 1; i <= 20; i++) picked.add(20 + Math.round((i * middle) / 21));
  return [...picked].sort((a, b) => a - b);
}

/** Which rows "300-320" or "5, 9-12" names, at most `most`, within the table. */
export function rowsWanted(said: string, total: number, most = 200): number[] {
  const out = new Set<number>();
  for (const part of said.split(/[,，\s]+/).filter(Boolean)) {
    const range = /^(\d+)\s*[-–~]\s*(\d+)$/.exec(part);
    const [from, to] = range ? [Number(range[1]), Number(range[2])] : [Number(part), Number(part)];
    for (let n = Math.max(1, Math.min(from, to)); n <= Math.min(total, Math.max(from, to)) && out.size < most; n++) out.add(n);
  }
  return [...out].sort((a, b) => a - b);
}
