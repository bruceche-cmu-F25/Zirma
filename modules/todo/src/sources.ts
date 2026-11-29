/** What a run read of the todo list, from what `todo_list` said (the record of a run's sources, shown under a
 * brief): the open todos due that day or before. The format read here is this module's own (describeTodos). */
import type { Area, ToolRead } from "@zirma/module-kit";

type ReadTodo = { id: string; title: string; due: string; overdue: boolean; at?: string; area?: Area };

const deadline = /^(.*) \((?:due (today|tomorrow|\d{4}-\d\d-\d\d)|overdue, was due (\d{4}-\d\d-\d\d)|\d{4}-\d\d-\d\d – (\d{4}-\d\d-\d\d)(?:, overdue)?)\)$/;
function dueTodos(text: string, date: string, areas: readonly Area[]): ReadTodo[] | null {
  const [header, ...lines] = text.split("\n");
  if (header !== `Today is ${date} (user's local date).` || !lines.some((line) => line.trim())) return null;
  if (lines.length === 1 && /^No (?:open )?todos\.$/.test(lines[0])) return [];
  const todos: ReadTodo[] = [];
  for (const line of lines) {
    if (!line.trim() || line.startsWith("[x] ")) continue;
    const row = /^\[ \] ([\w-]+)  (.+)$/.exec(line);
    if (!row) return null;
    // Peel the module's suffixes in reverse formatting order. Parentheses inside the title are retained.
    let details = row[2].replace(/ -> (?:https?:\/\/|mailto:)\S+$/, "");
    if (details.endsWith(" (your suggestion; the user has not kept it yet)")) continue;
    details = details.replace(/ \(from (?:mail|the calendar(?:; repeats [^\n]*?, this is its next time)?)\)$/, "")
      .replace(/ \(planned \d{4}-\d\d-\d\d, not a deadline\)$/, "");
    const by = / \(by ((?:[01]\d|2[0-3]):[0-5]\d)\)$/.exec(details);
    if (by) details = details.slice(0, by.index);
    const match = deadline.exec(details);
    if (!match || match[2] === "tomorrow") continue;
    const due = match[2] === "today" ? date : match[2] ?? match[3] ?? match[4];
    if (due > date) continue;
    const named = / \[area: ([\w-]+)\]$/.exec(match[1].replace(/ \(in progress\)$/, ""));
    const title = match[1].replace(/ \(in progress\)$/, "").replace(/ \[area: [\w-]+\]$/, "");
    const area = named && areas.find((candidate) => candidate.id === named[1]);
    todos.push({ id: row[1], title, due, overdue: due < date, ...(by ? { at: by[1] } : {}), ...(area ? { area: { ...area } } : {}) });
  }
  return todos;
}

export const todoReads = {
  tools: ["todo_list"],
  /** The open todos due on the edition's day or before; null when no list of that day could be read. */
  read(reads: readonly ToolRead[], { date, areas }: { date: string; areas: readonly Area[] }): { todos: ReadTodo[] | null } {
    let todos: ReadTodo[] | null = null;
    for (const { text } of reads) todos = dueTodos(text, date, areas) ?? todos;
    return { todos };
  },
};
