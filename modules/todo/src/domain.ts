/** Todo rules, shared by device commands and agent tools. Ported from Robin's
 * todo-domain.ts. A todo is stored whole as JSON, so fields this version does
 * not edit yet (colour, estimate, work plan…) survive an import untouched.
 */
import { createHash } from "node:crypto";
import { changedFields, dropParts, isArea, lastChangesOf, localDate, localTime, unknownArea, newId, recordDomainEvent, Refused, withDefaultActor, type World } from "@zirma/module-kit";
import { CALENDAR_MODES, calendarKey, isDayOff, MAX_OFF_WORD, MAX_OFF_WORDS, MAX_SKIP_CALENDARS, SAMPLE_OFF_WORDS, TODO_STATUSES, type CalendarMode, type Todo, type TodoRepeat, type TodoSettings, type TodoSource, type TodoStatus } from "./types.ts";

export { CALENDAR_MODES, TODO_STATUSES, type CalendarMode, type Todo, type TodoRepeat, type TodoSettings, type TodoSource, type TodoStatus };

export interface TodoRef { id?: string; title?: string; revision?: string }
export interface TodoPatch {
  done?: boolean;
  status?: TodoStatus;
  title?: string;
  /** Empty string clears it. */
  startDate?: string;
  /** Empty string clears it. */
  due?: string;
  /** The hour it is due by on its `due` day, as HH:MM; empty string clears it. Clearing `due` clears it too. */
  at?: string;
  /** Empty string clears it; never changes `due`. */
  plannedOn?: string;
  /** Empty string clears it. */
  url?: string;
  /** One of the user's area ids (core `listAreas`); empty string clears it. */
  area?: string;
  /** Who the user is waiting on for it, in their words; empty string once they no longer wait. */
  waitingOn?: string;
}
/** A todo changed since the copy a change was made on: the change is refused, and the page reads it again. */
const changedSince = () => new Refused("conflict", "Task changed; reload the latest version before saving");

export const MIGRATIONS = [{
  id: "todo:1",
  sql: `
CREATE TABLE todo_items (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id) BETWEEN 1 AND 64),
  position INTEGER NOT NULL,
  payload TEXT NOT NULL CHECK (
    json_valid(payload) AND json_type(payload) = 'object'
    AND json_extract(payload, '$.id') = id
    AND json_type(payload, '$.title') = 'text'
    AND json_type(payload, '$.done') IN ('true', 'false')
    AND json_type(payload, '$.createdAt') = 'text'
  )
) STRICT;
CREATE INDEX todo_items_position ON todo_items(position);
`,
}, {
  // Todos that come from somewhere (sources.ts in spirit, kept here with the rules): one row per source thing, so it
  // makes one todo, once. `seen` is what Zirma last wrote from it, to tell its own text from the user's edits.
  id: "todo:2",
  sql: `
CREATE TABLE todo_sources (
  ref TEXT PRIMARY KEY NOT NULL CHECK (length(ref) BETWEEN 1 AND 500),
  todo_id TEXT,
  state TEXT NOT NULL CHECK (state IN ('linked', 'dismissed', 'gone')),
  seen TEXT CHECK (seen IS NULL OR json_valid(seen)),
  updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE todo_settings (
  key TEXT PRIMARY KEY NOT NULL CHECK (length(key) BETWEEN 1 AND 64),
  value TEXT NOT NULL CHECK (json_valid(value))
) STRICT;
`,
}];

const DATE = /^\d{4}-\d{2}-\d{2}$/;

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

function localDay(value: string, field: string): string {
  const trimmed = value.trim();
  if (!DATE.test(trimmed)) throw new Error(`${field} must be a local date as YYYY-MM-DD`);
  const [year, month, day] = trimmed.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) throw new Error(`${field} is not a real date`);
  return trimmed;
}

function normalizeUrl(value: string): string {
  let url: URL;
  try { url = new URL(value.trim()); } catch { throw new Error("url must be an http, https or mailto link"); }
  if (!["http:", "https:", "mailto:"].includes(url.protocol)) throw new Error("url must be an http, https or mailto link");
  return url.href;
}

function readAll(world: World): Todo[] {
  return world.db.prepare("SELECT payload FROM todo_items ORDER BY position").all().map((row) => JSON.parse(row.payload as string) as Todo);
}

function write(world: World, todo: Todo): void {
  world.db.prepare("UPDATE todo_items SET payload = ? WHERE id = ?").run(JSON.stringify(todo), todo.id);
}

/** A version stamp for one todo, so an edit made on a stale copy is refused. */
export function todoRevision(todo: Todo): string {
  return createHash("sha256").update(JSON.stringify(todo)).digest("hex").slice(0, 16);
}

export const todoStatus = (todo: Todo): TodoStatus => todo.done ? "done" : todo.status === "doing" ? "doing" : "todo";
/** Open, and the user's: a suggestion is not theirs until they keep it. */
const isOpen = (todo: Todo) => !todo.done && !todo.archivedAt && !todo.suggested;

/** Reads never delete history; completed and abandoned tasks stay recoverable. */
export function listTodos(world: World, options: { includeDone?: boolean; includeArchived?: boolean } = {}): Todo[] {
  return readAll(world).filter((todo) => (options.includeDone || !todo.done) && (options.includeArchived || !todo.archivedAt));
}

function findTodo(todos: Todo[], ref: TodoRef): Todo {
  if (ref.id) {
    const found = todos.find((todo) => todo.id === ref.id);
    if (!found) throw new Refused("missing", `No todo with id "${ref.id}".`);
    return found;
  }
  if (!ref.title?.trim()) throw new Refused("invalid", "Provide either id or title.");
  const needle = ref.title.trim().toLowerCase();
  const matches = todos.filter((todo) => todo.title.toLowerCase().includes(needle));
  if (matches.length === 0) throw new Refused("missing", `No todo matching "${ref.title}".`);
  if (matches.length > 1) throw new Refused("invalid", `"${ref.title}" matches ${matches.length} todos — pass an id. Candidates: ${matches.slice(0, 8).map((todo) => `${todo.id}: ${todo.title}`).join("; ")}`);
  return matches[0];
}

/** The todo a reference names now (by id, or a distinctive part of its title); refused when there is none, or more
 * than one. */
export function resolveTodo(world: World, ref: TodoRef): Todo {
  return findTodo(readAll(world), ref);
}

function applyPatch(world: World, todo: Todo, patch: TodoPatch): void {
  if (patch.status !== undefined && !TODO_STATUSES.includes(patch.status)) throw new Error("Unknown todo status");
  if (patch.status !== undefined && patch.done !== undefined && (patch.status === "done") !== patch.done) throw new Error("status and done conflict");
  if (patch.status !== undefined || patch.done !== undefined) {
    const status = patch.status ?? (patch.done ? "done" : "todo");
    const done = status === "done";
    if (done && !todo.done) todo.completedAt = new Date().toISOString();
    if (!done) delete todo.completedAt;
    todo.done = done;
    if (done) delete todo.next;
    todo.status = status;
    delete todo.archivedAt;
  }
  if (patch.title !== undefined) {
    const title = patch.title.trim();
    if (!title) throw new Error("title cannot be empty");
    if (title.length > 500) throw new Error("title is too long");
    todo.title = title;
  }
  if (patch.startDate !== undefined || patch.due !== undefined) {
    const startDate = patch.startDate === undefined ? todo.startDate : patch.startDate.trim() ? localDay(patch.startDate, "startDate") : undefined;
    const due = patch.due === undefined ? todo.due : patch.due.trim() ? localDay(patch.due, "due") : undefined;
    if (startDate && !due) throw new Error("due is required when startDate is set");
    if (startDate && due && startDate > due) throw new Error("startDate cannot be after due");
    // A changed deadline is reviewed on its own merits.
    if (due !== todo.due) delete todo.reviewAfter;
    if (startDate) todo.startDate = startDate; else delete todo.startDate;
    if (due) todo.due = due; else { delete todo.due; delete todo.at; }
  }
  if (patch.at !== undefined) {
    const at = patch.at.trim();
    if (at && !CLOCK.test(at)) throw new Error("at must be an hour as HH:MM (00:00–23:59)");
    if (at && !todo.due) throw new Error("at needs a due day");
    if (at) todo.at = at; else delete todo.at;
  }
  if (patch.plannedOn !== undefined) {
    if (patch.plannedOn.trim()) todo.plannedOn = localDay(patch.plannedOn, "plannedOn"); else delete todo.plannedOn;
  }
  if (patch.url !== undefined) {
    if (patch.url.trim()) todo.url = normalizeUrl(patch.url); else delete todo.url;
  }
  if (patch.area !== undefined) {
    const area = patch.area.trim();
    if (area && area !== todo.area && !isArea(world, area)) throw new Error(unknownArea(world));
    if (area) todo.area = area; else delete todo.area;
  }
  if (patch.waitingOn !== undefined) {
    const who = patch.waitingOn.trim();
    if (who.length > MAX_WAITING_ON) throw new Error("waitingOn is too long");
    if (!who) { delete todo.waitingOn; delete todo.waitingSince; }
    else if (who !== todo.waitingOn) { todo.waitingOn = who; todo.waitingSince = localDate(); }
  }
  // Nobody is waited on for something that is done.
  if (todo.done) { delete todo.waitingOn; delete todo.waitingSince; }
}

/** The longest name of someone the user waits on. */
export const MAX_WAITING_ON = 80;

type TodoOp = "added" | "updated" | "completed" | "deleted" | "suggested";

/** A bounded receipt of what changed, in the same transaction as the change. */
function recordTodoEvent(world: World, op: TodoOp, before: Todo | null, after: Todo | null): void {
  const todo = after ?? before!;
  const changes = before && after ? changedFields(before, after) : undefined;
  if (changes === null) return;
  recordDomainEvent(world, {
    kind: `todo.${op}`,
    subject: `todo:${todo.id}`,
    payload: { todoId: todo.id, title: todo.title.slice(0, 200), ...(changes ? { changes } : {}) },
  });
}

/** `said`: the sentence the user typed, when the todo is put down as it stands for Zirma to make right after. */
export function addTodo(world: World, input: { title: string; said?: string } & TodoPatch): { todo: Todo; open: number } {
  return insertTodo(world, input, "added");
}

/** Still the sentence the user typed: nobody has made it right yet. */
export const asTyped = (todo: Todo) => !!todo.said && todo.title === todo.said;

/** How long after it was put down a todo as typed can be taken back without asking. */
const TAKE_BACK_MS = 10 * 60_000;

/** Nothing has happened to it since it was put down: the log's last word about it is that it was added. A change
 * that leaves the title alone (another day, an hour, an area) is a change all the same. */
const untouched = (world: World, todo: Todo) => lastChangesOf(world, [`todo:${todo.id}`]).get(`todo:${todo.id}`)?.kind === "todo.added";

/** Takes back a todo that was put down as the user typed it, when the words turn out not to be something to do
 * (a question, a change to another todo): only one still as typed, that nobody has changed in any way and that was
 * put down a moment ago, so this never removes a todo the user has had or has changed. Looked at and removed in one
 * step: a change made meanwhile keeps it. Anything else is a deletion, and is asked about. Whose todo it is (the one
 * the acting run's message was put down as) is the caller's to check. */
export function takeBackTodo(world: World, id: string, now = Date.now()): Todo {
  return world.tx(() => {
    const found = resolveTodo(world, { id });
    if (!asTyped(found) || !untouched(world, found) || found.done || now - Date.parse(found.createdAt) > TAKE_BACK_MS) {
      throw new Refused("state", `"${found.title}" is not a todo just put down as typed, so it cannot be taken back. Deleting a todo needs the user's yes (todo_delete).`);
    }
    return deleteTodo(world, { id, revision: todoRevision(found) });
  });
}

/** A to-do from a note, put on the list by the user (docs/research/notes-editor.md 3.5). The same one (by `ref`)
 * is never on the list twice: asked again, the todo already there is the answer. One the user removed from the list
 * comes back, since they asked for it again. */
export function addFromNote(world: World, input: { title: string; source: { kind: "note"; ref: string; label: string } }): { todo: Todo; existing: boolean } {
  if (!/^note:[^:]+:.+#[0-9a-f]+:\d+$/.test(input.source.ref)) throw new Error("Not a note's to-do");
  const linked = world.db.prepare("SELECT todo_id FROM todo_sources WHERE ref = ? AND state = 'linked'").get(input.source.ref);
  const there = linked?.todo_id ? world.db.prepare("SELECT payload FROM todo_items WHERE id = ?").get(linked.todo_id as string) : undefined;
  if (there) return { todo: JSON.parse(there.payload as string) as Todo, existing: true };
  const source: TodoSource = { kind: "note", ref: input.source.ref, label: input.source.label.replace(/\s+/g, " ").trim().slice(0, 200) };
  return { todo: insertTodo(world, { title: input.title }, "added", { source }).todo, existing: false };
}

/** A to-do ticked or unticked in its note (docs/research/notes-editor.md 3.5): the todo on the list follows, if the
 * user put that to-do on the list. Answers whether anything changed. */
export function setNoteTodoDone(world: World, ref: string, done: boolean): boolean {
  const linked = world.db.prepare("SELECT todo_id FROM todo_sources WHERE ref = ? AND state = 'linked'").get(ref);
  const row = linked?.todo_id ? world.db.prepare("SELECT payload FROM todo_items WHERE id = ?").get(linked.todo_id as string) : undefined;
  if (!row) return false;
  const todo = JSON.parse(row.payload as string) as Todo;
  if (todo.done === done) return false;
  const result = done ? completeTodo(world, { id: todo.id }) : updateTodo(world, { id: todo.id }, { done: false });
  return !("error" in result);
}

/** The todos from notes, and whether each is done: what the home node mirrors back into the notes. */
export function noteTodos(world: World): Array<{ id: string; ref: string; done: boolean }> {
  return listTodos(world, { includeDone: true, includeArchived: true })
    .filter((todo) => todo.source?.kind === "note")
    .map((todo) => ({ id: todo.id, ref: todo.source!.ref, done: todo.done }));
}

/** A note page moved or was renamed (`from` → `to`, page paths in the library): the todos from it, and with `under`
 * those from the pages under it, follow, so they still lead back to their lines. Following the same move again
 * changes nothing. */
export function moveNoteSources(world: World, { from, to, under }: { from: string; to: string; under: boolean }): number {
  let moved = 0;
  world.tx((db) => {
    for (const row of db.prepare("SELECT ref, todo_id FROM todo_sources WHERE ref >= 'note:' AND ref < 'note;'").all()) {
      const ref = row.ref as string;
      const found = /^note:([^:]+):(.+)#([0-9a-f]+:\d+)$/.exec(ref);
      if (!found) continue;
      const [, library, page, tail] = found;
      if (page !== from && !(under && page.startsWith(`${from}/`))) continue;
      const next = `note:${library}:${to}${page.slice(from.length)}#${tail}`;
      db.prepare("UPDATE todo_sources SET ref = ?, updated_at = ? WHERE ref = ?").run(next, new Date().toISOString(), ref);
      if (row.todo_id) {
        const item = db.prepare("SELECT payload FROM todo_items WHERE id = ?").get(row.todo_id as string);
        if (item) {
          const todo = JSON.parse(item.payload as string) as Todo;
          if (todo.source?.ref === ref) {
            todo.source = { ...todo.source, ref: next, ...(page === from ? { label: to.split("/").pop()! } : {}) };
            db.prepare("UPDATE todo_items SET payload = ? WHERE id = ?").run(JSON.stringify(todo), todo.id);
          }
        }
      }
      moved++;
    }
  });
  return moved;
}

/** What of a todo Zirma wrote from its source, kept to tell later whether the user has changed it since. */
const seenOf = (todo: Todo) => ({ title: todo.title, due: todo.due ?? null, startDate: todo.startDate ?? null, at: todo.at ?? null });

function insertTodo(world: World, input: { title: string; said?: string } & TodoPatch, op: "added" | "suggested", from?: { source: TodoSource; account?: string; after?: string }): { todo: Todo; open: number } {
  if (!input.title?.trim()) throw new Error("title is required");
  const todo: Todo = { id: newId(), title: input.title.trim().slice(0, 500), done: false, status: "todo", createdAt: new Date().toISOString() };
  applyPatch(world, todo, input);
  if (input.said?.trim()) todo.said = input.said.trim().slice(0, 500);
  if (from) todo.source = from.source;
  if (op === "suggested") todo.suggested = true;
  return world.tx((db) => {
    const position = (db.prepare("SELECT COALESCE(MAX(position), -1) + 1 AS next FROM todo_items").get()!.next as number);
    db.prepare("INSERT INTO todo_items (id, position, payload) VALUES (?, ?, ?)").run(todo.id, position, JSON.stringify(todo));
    if (from) {
      // A source has one row; what repeats weekly moves its row on to the todo of its next time.
      db.prepare(`INSERT INTO todo_sources (ref, todo_id, state, seen, updated_at) VALUES (?, ?, 'linked', ?, ?)
        ON CONFLICT(ref) DO UPDATE SET todo_id = excluded.todo_id, state = 'linked', seen = excluded.seen, updated_at = excluded.updated_at`)
        .run(from.source.ref, todo.id, JSON.stringify({ ...seenOf(todo), ...(from.account ? { account: from.account } : {}), ...(from.after ? { after: from.after } : {}) }), new Date().toISOString());
    }
    recordTodoEvent(world, op, null, todo);
    return { todo, open: readAll(world).filter(isOpen).length };
  });
}

function changeTodo<T>(world: World, ref: TodoRef, op: TodoOp, change: (todo: Todo) => T): T {
  return world.tx((db) => {
    const found = findTodo(readAll(world), ref);
    if (ref.revision !== undefined && ref.revision !== todoRevision(found)) throw changedSince();
    const before = structuredClone(found);
    const result = change(found);
    // Whoever changes or finishes a suggestion has kept it.
    if (op !== "deleted") delete found.suggested;
    if (op === "deleted") {
      db.prepare("DELETE FROM todo_items WHERE id = ?").run(found.id);
      // Gone for good: it is part of no goal any more (core parts.ts).
      dropParts(world, `todo:${found.id}`);
      // Removed by the user (or on their yes): its source does not make it again. (A finished time of what repeats
      // is no longer the todo its source keeps: removing that one says nothing.)
      if (found.source) db.prepare("UPDATE todo_sources SET state = 'dismissed', todo_id = NULL, updated_at = ? WHERE ref = ? AND todo_id = ?").run(new Date().toISOString(), found.source.ref, found.id);
    } else write(world, found);
    recordTodoEvent(world, op, before, op === "deleted" ? null : found);
    return result;
  });
}

export function updateTodo(world: World, ref: TodoRef, patch: TodoPatch): Todo {
  return changeTodo(world, ref, "updated", (todo) => { applyPatch(world, todo, patch); return todo; });
}

/** Finishes a todo. The next time of something that repeats can be finished only once its day has come: finishing
 * one makes the time after it, so ticking ahead would use up the days to come one click at a time. */
export function completeTodo(world: World, ref: TodoRef, today = localDate(new Date())): { todo: Todo; alreadyDone: boolean } {
  const found = resolveTodo(world, ref);
  if (found.source?.repeat && !found.done && found.due && (found.startDate ?? found.due) > today) {
    throw new Refused("state", `"${found.title}" repeats; its next time is ${found.due} and can be ticked off on that day.`);
  }
  return changeTodo(world, ref, "completed", (todo) => {
    const alreadyDone = todo.done;
    applyPatch(world, todo, { done: true });
    return { todo, alreadyDone };
  });
}

export function deleteTodo(world: World, ref: TodoRef): Todo {
  return changeTodo(world, ref, "deleted", (todo) => todo);
}

/** The user keeps a suggestion: it is their todo from now on. */
export function acceptTodo(world: World, ref: TodoRef): Todo {
  return changeTodo(world, ref, "updated", (todo) => todo);
}

// ---- where todos come from, besides the user's own words ---------------------------------------------------

const DEFAULT_MODE: CalendarMode = "allday";

export function getTodoSettings(world: World): TodoSettings {
  const read = (key: string) => {
    const row = world.db.prepare("SELECT value FROM todo_settings WHERE key = ?").get(key);
    return row ? JSON.parse(row.value as string) as unknown : undefined;
  };
  const mode = read("fromCalendar") as CalendarMode | undefined;
  const words = read("offWords");
  const skip = read("skipCalendars");
  return {
    fromCalendar: mode && CALENDAR_MODES.includes(mode) ? mode : DEFAULT_MODE,
    offWords: Array.isArray(words) ? words.filter((word): word is string => typeof word === "string") : [...SAMPLE_OFF_WORDS],
    skipCalendars: Array.isArray(skip) ? skip.filter((key): key is string => typeof key === "string") : [],
  };
}

function cleanWords(words: unknown): string[] {
  if (!Array.isArray(words) || words.length > MAX_OFF_WORDS) throw new Error(`offWords is a list of at most ${MAX_OFF_WORDS} words`);
  const seen = new Set<string>();
  return words.flatMap((word) => {
    if (typeof word !== "string") throw new Error("offWords is a list of words");
    const text = word.replace(/\s+/g, " ").trim();
    if (!text) return [];
    if (text.length > MAX_OFF_WORD || /\p{Cc}/u.test(text)) throw new Error(`A day-off word is at most ${MAX_OFF_WORD} characters`);
    const key = text.toLowerCase();
    return seen.has(key) ? [] : (seen.add(key), [text]);
  });
}

function cleanCalendars(keys: unknown): string[] {
  if (!Array.isArray(keys) || keys.length > MAX_SKIP_CALENDARS) throw new Error(`skipCalendars is a list of at most ${MAX_SKIP_CALENDARS} calendars`);
  if (keys.some((key) => typeof key !== "string" || !key.includes("|") || key.length > 500)) throw new Error("skipCalendars is a list of account|calendar id");
  return [...new Set(keys as string[])];
}

export function setTodoSettings(world: World, patch: Partial<TodoSettings>): TodoSettings {
  if (patch.fromCalendar !== undefined && !CALENDAR_MODES.includes(patch.fromCalendar)) throw new Error(`fromCalendar must be one of: ${CALENDAR_MODES.join(", ")}`);
  const words = patch.offWords !== undefined ? cleanWords(patch.offWords) : undefined;
  const skip = patch.skipCalendars !== undefined ? cleanCalendars(patch.skipCalendars) : undefined;
  return world.tx((db) => {
    const before = getTodoSettings(world);
    const put = db.prepare("INSERT INTO todo_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
    if (patch.fromCalendar !== undefined && patch.fromCalendar !== before.fromCalendar) {
      put.run("fromCalendar", JSON.stringify(patch.fromCalendar));
      recordDomainEvent(world, { kind: "todo.sources_set", subject: "todo:settings", payload: { fromCalendar: patch.fromCalendar, was: before.fromCalendar } });
    }
    if (words && JSON.stringify(words) !== JSON.stringify(before.offWords)) {
      put.run("offWords", JSON.stringify(words));
      recordDomainEvent(world, { kind: "todo.off_words_set", subject: "todo:settings", payload: { offWords: words, was: before.offWords } });
    }
    // Which calendars give todos changes what the mirror keeps, so it is told as the mode is.
    if (skip && JSON.stringify(skip) !== JSON.stringify(before.skipCalendars)) {
      put.run("skipCalendars", JSON.stringify(skip));
      recordDomainEvent(world, { kind: "todo.sources_set", subject: "todo:settings", payload: { skipCalendars: skip, was: before.skipCalendars } });
    }
    return getTodoSettings(world);
  });
}

/** A mail's ref (docs/design/mail-accounts.md §4.2): `mail:<mailbox address>:<message id>` when the run said which
 * mailbox the message is in, `mail:<message id>` when it did not. Neither an address nor an id has a colon in it. */
export function mailRef(id: string, mailbox?: string): string {
  return mailbox ? `mail:${mailbox.trim().toLowerCase()}:${id}` : `mail:${id}`;
}

/** What is kept of a source under this ref. One mail is one source however it was written down: a ref that names
 * the mailbox and one that does not are the same mail when their ids are (two that name different mailboxes are
 * not), so a mail suggested before mailboxes were told apart is not suggested again. */
function knownSource(db: World["db"], ref: string): { state: string } | undefined {
  const exact = db.prepare("SELECT state FROM todo_sources WHERE ref = ?").get(ref) as { state: string } | undefined;
  if (exact || !ref.startsWith("mail:")) return exact;
  const id = ref.slice(ref.lastIndexOf(":") + 1), bare = `mail:${id}`;
  const other = ref === bare
    ? db.prepare("SELECT state FROM todo_sources WHERE ref LIKE 'mail:%' AND length(ref) > ? AND substr(ref, -?) = ?").get(bare.length, id.length + 1, `:${id}`)
    : db.prepare("SELECT state FROM todo_sources WHERE ref = ?").get(bare);
  return other as { state: string } | undefined;
}

/** Zirma's suggestion from one thing it read (a mail): a todo that waits, marked as a suggestion, for the user to
 * keep or drop. The same thing is suggested once: not again while its todo is there, and not after the user said no. */
export function suggestTodo(world: World, input: { title: string; due?: string; area?: string; source: TodoSource }): Todo {
  return world.tx((db) => {
    const known = knownSource(db, input.source.ref);
    if (known) throw new Refused("exists", known.state === "dismissed" ? "The user already said no to a todo from this; do not suggest it again." : "A todo from this was already suggested.");
    const source: TodoSource = { ...input.source, label: input.source.label.replace(/\s+/g, " ").trim().slice(0, 200) };
    return insertTodo(world, { title: input.title, ...(input.due ? { due: input.due } : {}), ...(input.area ? { area: input.area } : {}) }, "suggested", { source }).todo;
  });
}

/** Letters and digits only, lower case: "交房租。" and "交房租" are one title. */
const plain = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** An open todo the new one would repeat: the same title, or one naming the other (at least two letters) due the
 * same day ("买牛奶和鸡蛋" is not "买牛奶"). */
export function sameTodo(world: World, input: { title: string; due?: string }): Todo | undefined {
  const title = plain(input.title ?? "");
  if (!title) return undefined;
  const open = readAll(world).filter(isOpen);
  return open.find((todo) => plain(todo.title) === title)
    ?? open.find((todo) => {
      const other = plain(todo.title);
      return Math.min(other.length, title.length) >= 2 && (other.includes(title) || title.includes(other)) && !!input.due && todo.due === input.due;
    });
}

/** What the calendar module's calendar.add step carries, as far as a todo needs it. */
interface ProposedEvent { title?: string; when?: { start: string; end: string } | { date: string; endDate?: string }; repeat?: unknown }

/** A proposed event as a todo: due its day, at its start; a whole-day one over several days is a range. What repeats
 * is left out (it would be one todo for every time). */
function eventTodo(input: unknown): { title: string; due: string; at?: string; startDate?: string; allDay: boolean } | null {
  const event = (input ?? {}) as ProposedEvent;
  const title = event.title?.trim();
  if (!title || !event.when || event.repeat) return null;
  if ("date" in event.when) {
    const last = event.when.endDate ?? event.when.date;
    return { title, due: last, ...(last !== event.when.date ? { startDate: event.when.date } : {}), allDay: true };
  }
  const start = new Date(event.when.start);
  const at = clockOf(event.when.start);
  return Number.isNaN(start.getTime()) || !at ? null : { title, due: localDate(start), at, allDay: false };
}

type EventStep = { op: string; input: unknown; origin?: { id: string; index: number } };
type Meeting = NonNullable<ReturnType<typeof eventTodo>> & { ref?: string };

function meetings(steps: readonly EventStep[], id?: string): Meeting[] {
  return steps.flatMap((step, index) => {
    const event = step.op === "calendar.add" ? eventTodo(step.input) : null;
    if (!event) return [];
    const origin = step.origin ?? (id ? { id, index } : undefined);
    return [{ ...event, ...(origin ? { ref: `proposal:${origin.id}:${origin.index}` } : {}) }];
  });
}

const sameTime = (a: Meeting, b: Meeting) => a.due === b.due && a.at === b.at && a.startDate === b.startDate;

/** Match the whole batch before making any edits. Reserve unchanged meetings first, then accept
 * a correction only when the remaining title or time identifies a single pair in both directions.
 * `unpaired`: the earlier meetings nothing new took over, the only ones a new meeting can be confused with. */
function corrections(before: Meeting[], after: Meeting[]) {
  const pairs = new Map<Meeting, Meeting>();
  const remaining = new Set(before);
  const pair = (matches: (a: Meeting, b: Meeting) => boolean) => {
    const pending = after.filter((next) => !pairs.has(next));
    for (const next of pending) {
      const candidates = [...remaining].filter((old) => matches(old, next));
      if (candidates.length !== 1) continue;
      const [old] = candidates;
      if (pending.some((other) => other !== next && matches(old, other))) continue;
      pairs.set(next, old);
      remaining.delete(old);
    }
  };
  pair((a, b) => a.title === b.title && sameTime(a, b));
  pair((a, b) => a.title === b.title);
  pair(sameTime);
  return { pairs, unpaired: remaining };
}

/** The user wants a meeting they mention in the calendar and on the todo list both (decided 2026-11-23). When a run
 * proposes adding an event, its todo is made at once, whatever the user then says to the proposal; except what the
 * calendar would turn into a todo by itself once accepted (the `fromCalendar` setting), which would be there twice.
 * A proposal that corrects an earlier one moves that one's todo, while the user has not changed it. `landed`: the
 * todo the run's message was put down as (docs/design/one-line.md 2.2): while it is still as typed, the first event
 * proposed is what those words were about, and that todo becomes the event's. One the user changed meanwhile (even
 * only its day, hour or area) stays as they made it, and no other is added (4.3). Returns what was done, a line each,
 * for the run. */
export function todosForProposedEvents(world: World, steps: readonly EventStep[], replaced: readonly EventStep[] = [], landed?: string, proposalId?: string): string[] {
  const mode = getTodoSettings(world).fromCalendar;
  const wanted = (event: Meeting) => mode !== "all" && !(mode === "allday" && event.allDay);
  const earlier = meetings(replaced).filter(wanted);
  const events = meetings(steps, proposalId).filter(wanted);
  if (!events.length) return [];
  const { pairs, unpaired } = corrections(earlier, events);
  return world.tx((db) => {
    const lines: string[] = [];
    const original = readAll(world).filter(isOpen);
    const used = new Set<string>();
    // A proposal owns only the todo it actually wrote, at that revision. Never take over a
    // similar task the user already had. No new calendar source is exposed on the todo.
    const remember = (event: Meeting, todo: Todo) => {
      used.add(todo.id);
      if (event.ref) db.prepare(`INSERT OR REPLACE INTO todo_sources (ref, todo_id, state, seen, updated_at)
        VALUES (?, ?, 'linked', ?, ?)`).run(event.ref, todo.id, JSON.stringify(todoRevision(todo)), new Date().toISOString());
    };
    const previous = (old: Meeting) => {
      if (old.ref) {
        const link = db.prepare("SELECT todo_id, seen FROM todo_sources WHERE ref = ? AND state = 'linked'").get(old.ref);
        const todo = original.find((item) => item.id === link?.todo_id);
        return todo && link?.seen === JSON.stringify(todoRevision(todo)) ? todo : undefined;
      }
      // Steps without a proposal identity must match exactly and unambiguously.
      const found = original.filter((todo) => todo.title === old.title && todo.due === old.due && todo.at === old.at && todo.startDate === old.startDate);
      return found.length === 1 ? found[0] : undefined;
    };
    for (const event of events) {
      const patch = { title: event.title, due: event.due, at: event.at ?? "", startDate: event.startDate ?? "" };
      const old = pairs.get(event);
      if (old) {
        const todo = previous(old);
        if (!todo || used.has(todo.id)) {
          lines.push("The earlier todo was changed or could not be identified. Leave it alone and do not add another.");
          continue;
        }
        if (old.title === event.title && sameTime(old, event)) {
          remember(event, todo);
          lines.push(`The todo list already has it: ${formatTodo(todo)}.`);
          continue;
        }
        const result = updateTodo(world, { id: todo.id, revision: todoRevision(todo) }, patch);
        if ("id" in result) {
          remember(event, result);
          lines.push(`Its todo moved with it: ${formatTodo(result)}. Do not add another.`);
        }
        continue;
      }
      // A meeting already paired is spoken for: one more of the same name (the weekly one, now on Wednesday too) is new.
      if ([...unpaired].some((old) => old.title === event.title || sameTime(old, event))) {
        lines.push("The meeting correction is ambiguous. Leave the earlier todos alone.");
        continue;
      }
      const typed = landed && event === events[0] ? original.find((todo) => todo.id === landed && asTyped(todo)) : undefined;
      if (typed && !untouched(world, typed)) {
        lines.push(`The todo put down from the user's words was changed by the user while you read them, so it stays as they made it: ${formatTodo(typed)}. Do not change it or add another.`);
        continue;
      }
      if (typed) {
        const result = updateTodo(world, { id: typed.id }, patch);
        if ("id" in result) {
          remember(event, result);
          lines.push(`The todo put down from the user's words is now this event's: ${formatTodo(result)}. Do not add another.`);
          continue;
        }
      }
      // Two steps in this same batch can have similar titles. Only an exact duplicate can
      // reuse a sibling's todo. For work that predated the proposal keep the usual loose check.
      const same = readAll(world).filter(isOpen).find((todo) => {
        if (todo.due !== event.due) return false;
        if (used.has(todo.id)) return todo.title === event.title && todo.at === event.at && todo.startDate === event.startDate;
        return (event.at && todo.at === event.at) || todo.title.includes(event.title) || event.title.includes(todo.title);
      });
      if (same) { lines.push(`The todo list already has it: ${formatTodo(same)}.`); continue; }
      const { todo } = insertTodo(world, patch.startDate ? { title: event.title, due: event.due, startDate: event.startDate } : { title: event.title, due: event.due, ...(event.at ? { at: event.at } : {}) }, "added");
      remember(event, todo);
      lines.push(`A todo for it was added to the list: ${formatTodo(todo)}. Do not add another.`);
    }
    return lines;
  });
}

/** A calendar event as the mirror needs it (the calendar module's events fit). */
export interface SourceEvent {
  id: string;
  account: string;
  /** The calendar's id at its service (tells a holiday calendar apart). */
  calendarId?: string;
  calendar: string;
  title: string;
  allDay: boolean;
  /** Local dates, inclusive. */
  startDate: string;
  endDate: string;
  /** When it starts (ISO), if it has a time. */
  start?: string;
  link?: string;
  response?: string;
  /** One time of an event that repeats: what names the repeating event. */
  recurring?: string;
}

/** How far ahead an event becomes a todo. */
export const CALENDAR_AHEAD_DAYS = 14;

function plusDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return localDate(new Date(y, m - 1, d + days));
}

const dayNumber = (date: string) => { const [y, m, d] = date.split("-").map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86_400_000); };

/** The weekdays and the hour of an event that repeats, from the times of it that were read. A time moved once to
 * another day is not one of its days: a weekday counts when it comes up at least half as often as the usual one. */
function repeatOf(times: readonly SourceEvent[]): TodoRepeat {
  const days = new Map<number, number>();
  for (const date of new Set(times.map((event) => event.startDate))) {
    const weekday = (dayNumber(date) + 4) % 7; // 1970-01-01 was a Thursday
    days.set(weekday, (days.get(weekday) ?? 0) + 1);
  }
  const most = Math.max(...days.values());
  const usual = [...days].filter(([, count]) => count * 2 >= most).map(([weekday]) => weekday);
  const clocks = new Map<string, number>();
  for (const event of times) {
    if (event.allDay || !event.start) continue;
    const at = new Date(event.start);
    if (Number.isNaN(at.getTime())) continue;
    const clock = localTime(at);
    clocks.set(clock, (clocks.get(clock) ?? 0) + 1);
  }
  const at = [...clocks].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
  return { days: usual.sort((a, b) => a - b), ...(at ? { at } : {}) };
}

/** HH:MM of an instant, by this machine's clock (the home node's, as `today` is). */
function clockOf(iso: string | undefined): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? null : localTime(at);
}

/** `skipped`: put away because its calendar (`calendarKey`) was kept off the list. */
type Seen = { title: string; due: string | null; startDate: string | null; at?: string | null; account?: string; after?: string; skipped?: string };

/** Keeps todos in step with the calendar, one way: an event of the next two weeks (all-day ones only, or all, as
 * `mode` says; never one the user declined) is a todo due on its day, made once. While the user has not touched
 * that todo it follows the event (a new title, a new day), and leaves the list if the event is removed; once they
 * have changed it, finished it or removed it, it is theirs and is left alone. `healthy`: the accounts whose calendar
 * was read without trouble; an account that could not be read removes nothing. A calendar the user keeps off the list
 * (`skipCalendars`) gives none: its untouched todos are put away, and come back if they take that calendar back.
 *
 * An event that repeats every week or more often is one todo, not one for each time: it stands for the next time.
 * Untouched, it moves on by itself when that day has passed (a missed class is not an overdue todo); finished, the
 * todo for the time after it is made; removed, the whole of it stays out of the list. What repeats less often
 * (monthly rent, a birthday) is a todo each time, as any event is. */
export function mirrorCalendar(
  world: World,
  events: readonly SourceEvent[],
  options: { today: string; healthy: ReadonlySet<string>; mode: CalendarMode },
): { added: number; updated: number; removed: number } {
  const done = { added: 0, updated: 0, removed: 0 };
  if (options.mode === "off") return done;
  const horizon = plusDays(options.today, CALENDAR_AHEAD_DAYS);
  const refOf = (event: SourceEvent) => `calendar:${event.account}:${event.id}`;
  const repeatRef = (event: SourceEvent) => `calendar:${event.account}:repeat:${event.recurring}`;
  // A day off (a holiday, a break) is not a thing to do: it labels its day (`daysOff`), it is never a todo.
  const words = getTodoSettings(world).offWords;
  const dayOff = (event: SourceEvent) => isDayOff(event, words);
  // A calendar the user keeps off the list.
  const skip = new Set(getTodoSettings(world).skipCalendars);
  const skipped = (event: SourceEvent) => !!event.calendarId && skip.has(calendarKey(event.account, event.calendarId));
  const covered = (event: SourceEvent) => !(options.mode === "allday" && !event.allDay) && event.response !== "declined" && !!event.title.trim() && !dayOff(event) && !skipped(event);
  const coming = (event: SourceEvent) => event.endDate >= options.today && event.startDate <= horizon;
  const shape = (event: SourceEvent) => {
    const title = event.title.trim().slice(0, 500);
    // A timed event is due the day it starts; an all-day one that spans days is a range.
    const due = event.allDay ? event.endDate : event.startDate;
    return { title, due, startDate: event.allDay && event.startDate !== event.endDate ? event.startDate : null, at: event.allDay ? null : clockOf(event.start) };
  };
  return withDefaultActor("system", () => world.tx((db) => {
    const now = new Date().toISOString();
    const rows = new Map(db.prepare("SELECT ref, todo_id, state, seen FROM todo_sources WHERE ref >= 'calendar:' AND ref < 'calendar;'").all().map((row) => [row.ref as string, row]));
    const todos = new Map(readAll(world).map((todo) => [todo.id, todo]));
    const seenOfRow = (row: { seen?: unknown }) => row.seen ? JSON.parse(row.seen as string) as Seen : null;
    const untouched = (todo: Todo, seen: Seen) => todo.title === seen.title && (todo.due ?? null) === seen.due && (todo.startDate ?? null) === seen.startDate && (todo.at ?? null) === (seen.at ?? null);
    const sameAs = (next: ReturnType<typeof shape>, seen: Seen) => next.title === seen.title && next.due === seen.due && next.startDate === seen.startDate && next.at === (seen.at ?? null);
    const fit = (todo: Todo, next: ReturnType<typeof shape>) => {
      todo.title = next.title;
      todo.due = next.due;
      if (next.startDate) todo.startDate = next.startDate; else delete todo.startDate;
      if (next.at) todo.at = next.at; else delete todo.at;
    };

    // What repeats weekly or more often: two of its times a week apart or less, or already kept as one todo (so
    // its last time, read alone, is still part of it).
    const times = new Map<string, SourceEvent[]>();
    for (const event of events) {
      if (!event.recurring || !covered(event)) continue;
      const ref = repeatRef(event);
      times.set(ref, [...(times.get(ref) ?? []), event]);
    }
    const weekly = new Map<string, SourceEvent[]>();
    const folded = new Set<string>();
    for (const [ref, all] of times) {
      all.sort((a, b) => a.startDate.localeCompare(b.startDate) || (a.start ?? "").localeCompare(b.start ?? ""));
      const days = [...new Set(all.map((event) => dayNumber(event.startDate)))];
      if (!rows.has(ref) && !days.some((day, index) => index > 0 && day - days[index - 1] <= 7)) continue;
      weekly.set(ref, all);
      for (const event of all) folded.add(refOf(event));
    }
    // Todos made of days off before they were told apart go, unless the user has made them theirs; so do those of a
    // calendar the user has since kept off the list.
    const refsOf = (event: SourceEvent) => event.recurring ? [refOf(event), repeatRef(event)] : [refOf(event)];
    const skippedRefs = new Map(events.filter(skipped).flatMap((event) => refsOf(event).map((ref) => [ref, calendarKey(event.account, event.calendarId!)] as const)));
    const offRefs = new Set([...events.filter(dayOff).flatMap(refsOf), ...skippedRefs.keys()]);
    const wanted = new Map<string, SourceEvent>();
    for (const event of events) {
      if (!covered(event) || !coming(event) || folded.has(refOf(event))) continue;
      wanted.set(refOf(event), event);
    }

    for (const [ref, event] of wanted) {
      const next = shape(event);
      const row = rows.get(ref);
      if (!row) {
        const source: TodoSource = { kind: "calendar", ref, label: event.calendar.slice(0, 200), ...(event.link ? { link: event.link } : {}) };
        insertTodo(world, { title: next.title, due: next.due, ...(next.startDate ? { startDate: next.startDate } : {}), ...(next.at ? { at: next.at } : {}) }, "added", { source, account: event.account });
        done.added++;
        continue;
      }
      if (row.state === "gone" && seenOfRow(row)?.skipped) {
        // Put away because its calendar was kept off the list, and that calendar is back: the todo comes back as the
        // event is now. (Put away for any other reason, it stays put away; one the user removed is `dismissed`.)
        const kept = row.todo_id ? todos.get(row.todo_id as string) : undefined;
        if (kept?.archivedAt && !kept.done) {
          const before = structuredClone(kept);
          delete kept.archivedAt;
          fit(kept, next);
          write(world, kept);
          db.prepare("UPDATE todo_sources SET state = 'linked', seen = ?, updated_at = ? WHERE ref = ?").run(JSON.stringify({ ...next, account: event.account }), now, ref);
          recordTodoEvent(world, "updated", before, kept);
        } else {
          const source: TodoSource = { kind: "calendar", ref, label: event.calendar.slice(0, 200), ...(event.link ? { link: event.link } : {}) };
          insertTodo(world, { title: next.title, due: next.due, ...(next.startDate ? { startDate: next.startDate } : {}), ...(next.at ? { at: next.at } : {}) }, "added", { source, account: event.account });
        }
        done.added++;
        continue;
      }
      if (row.state !== "linked") continue;
      const todo = row.todo_id ? todos.get(row.todo_id as string) : undefined;
      const seen = seenOfRow(row);
      if (!todo || todo.done || todo.archivedAt || !seen) continue;
      const same = sameAs(next, seen);
      if (!untouched(todo, seen) || same) continue;
      const before = structuredClone(todo);
      fit(todo, next);
      write(world, todo);
      db.prepare("UPDATE todo_sources SET seen = ?, updated_at = ? WHERE ref = ?").run(JSON.stringify({ ...next, account: event.account }), now, ref);
      recordTodoEvent(world, "updated", before, todo);
      done.updated++;
    }

    for (const [ref, all] of weekly) {
      const row = rows.get(ref)?.state === "gone" && seenOfRow(rows.get(ref)!)?.skipped ? undefined : rows.get(ref);
      if (row && row.state !== "linked") continue;
      const repeat = repeatOf(all);
      const ahead = all.filter(coming);
      const sourceOf = (event: SourceEvent): TodoSource => ({ kind: "calendar", ref, label: event.calendar.slice(0, 200), ...(event.link ? { link: event.link } : {}), repeat });
      const make = (event: SourceEvent, kept: { area?: string; after?: string } = {}) => {
        const next = shape(event);
        insertTodo(world, { title: next.title, due: next.due, ...(next.startDate ? { startDate: next.startDate } : {}), ...(next.at ? { at: next.at } : {}), ...(kept.area ? { area: kept.area } : {}) }, "added",
          { source: sourceOf(event), account: event.account, ...(kept.after ? { after: kept.after } : {}) });
        done.added++;
      };
      if (!row) { if (ahead[0]) make(ahead[0]); continue; }
      const todo = row.todo_id ? todos.get(row.todo_id as string) : undefined;
      const seen = seenOfRow(row);
      if (!todo || todo.archivedAt || !seen) continue;
      if (todo.done) {
        // That time is done: the time after it is the todo now, in the area the user gave the last one.
        const after = seen.due ?? options.today;
        const event = ahead.find((candidate) => candidate.startDate > after);
        if (event) make(event, { area: todo.area, after });
        continue;
      }
      // Never back onto a time already done (today's, finished this morning).
      const event = ahead.find((candidate) => !seen.after || candidate.startDate > seen.after);
      if (!event || !untouched(todo, seen)) continue;
      const next = shape(event);
      const source = sourceOf(event);
      const same = sameAs(next, seen);
      if (same && JSON.stringify(todo.source) === JSON.stringify(source)) continue;
      const before = structuredClone(todo);
      fit(todo, next);
      todo.source = source;
      write(world, todo);
      db.prepare("UPDATE todo_sources SET seen = ?, updated_at = ? WHERE ref = ?").run(JSON.stringify({ ...next, account: event.account, ...(seen.after ? { after: seen.after } : {}) }), now, ref);
      recordTodoEvent(world, "updated", before, todo);
      done.updated++;
    }

    // An event that is gone from a calendar that was read: its todo goes too, unless the user has made it theirs.
    // So does a todo made for one time of what is now one todo for all its times.
    for (const [ref, row] of rows) {
      if (wanted.has(ref) || weekly.has(ref) || row.state !== "linked" || !row.todo_id) continue;
      const seen = seenOfRow(row);
      const todo = todos.get(row.todo_id as string);
      if (!seen || !todo || todo.done || todo.archivedAt || !untouched(todo, seen)) continue;
      if (!folded.has(ref) && !offRefs.has(ref)) {
        if (!seen.account || !options.healthy.has(seen.account)) continue;
        // Past its day it is simply an overdue todo; and one the mode no longer covers stays as it is.
        if (!seen.due || seen.due < options.today || seen.due > horizon) continue;
        if (events.some((event) => refOf(event) === ref || (!!event.recurring && repeatRef(event) === ref))) continue;
      }
      const before = structuredClone(todo);
      todo.archivedAt = now;
      write(world, todo);
      // Put away for its calendar, it says so: it comes back if the calendar does.
      const skippedFor = skippedRefs.get(ref);
      db.prepare("UPDATE todo_sources SET state = 'gone', seen = ?, updated_at = ? WHERE ref = ?").run(JSON.stringify(skippedFor ? { ...seen, skipped: skippedFor } : seen), now, ref);
      recordTodoEvent(world, "updated", before, todo);
      done.removed++;
    }
    return done;
  }));
}

const DUE: Record<string, (due: string) => string> = {
  overdue: (due) => ` (overdue, was due ${due})`, today: () => " (due today)", tomorrow: () => " (due tomorrow)",
  upcoming: (due) => ` (due ${due})`,
};

function dueBucket(due: string, today: string): keyof typeof DUE {
  if (due < today) return "overdue";
  if (due === today) return "today";
  const [y, m, d] = today.split("-").map(Number);
  return due === localDate(new Date(y, m - 1, d + 1)) ? "tomorrow" : "upcoming";
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** One line per todo, as a model reads it. */
export function formatTodo(todo: Todo, today: string = localDate()): string {
  const box = todo.done ? "[x]" : "[ ]";
  const date = todo.startDate && todo.due && todo.startDate !== todo.due
    ? ` (${todo.startDate} – ${todo.due}${!todo.done && todo.due < today ? ", overdue" : ""})`
    : todo.due && !todo.done ? DUE[dueBucket(todo.due, today)](todo.due) : todo.due ? ` (was due ${todo.due})` : "";
  const by = todo.at && !todo.done ? ` (by ${todo.at})` : "";
  const progress = todoStatus(todo) === "doing" ? " (in progress)" : "";
  const plan = todo.plannedOn ? ` (planned ${todo.plannedOn}, not a deadline)` : "";
  const link = todo.url ? ` -> ${todo.url}` : "";
  const area = todo.area ? ` [area: ${todo.area}]` : "";
  const waiting = todo.waitingOn && !todo.done ? ` (waiting on ${todo.waitingOn}${todo.waitingSince ? ` since ${todo.waitingSince}` : ""})` : "";
  const repeat = todo.source?.repeat;
  const repeats = repeat ? `; repeats ${repeat.days.length === 7 ? "every day" : repeat.days.map((day) => WEEKDAYS[day]).join(", ")}${repeat.at ? ` at ${repeat.at}` : ""}, this is its next time` : "";
  const from = todo.suggested ? " (your suggestion; the user has not kept it yet)" : todo.source?.kind === "calendar" ? ` (from the calendar${repeats})` : todo.source?.kind === "mail" ? " (from mail)" : todo.source?.kind === "note" ? ` (from the note ${todo.source.label})` : "";
  return `${box} ${todo.id}  ${todo.title}${area}${progress}${date}${by}${plan}${waiting}${from}${link}`;
}

/** The user removed an area: its todos move to `moveTo`, or to no area. */
export function moveTodosOutOfArea(world: World, id: string, moveTo: string | null): number {
  const rows = world.db.prepare("SELECT id FROM todo_items WHERE json_extract(payload, '$.area') = ?").all(id);
  const set = moveTo
    ? world.db.prepare("UPDATE todo_items SET payload = json_set(payload, '$.area', ?) WHERE id = ?")
    : world.db.prepare("UPDATE todo_items SET payload = json_remove(payload, '$.area') WHERE id = ?");
  for (const row of rows) moveTo ? set.run(moveTo, row.id as string) : set.run(row.id as string);
  return rows.length;
}
