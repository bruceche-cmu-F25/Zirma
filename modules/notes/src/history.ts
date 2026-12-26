/** Each page's history: Zirma's record of who changed what (notes.md 4.4), the one table of the notes the files cannot
 * give back. A change is written down with the write that made it, can be taken back and put back again while the
 * lines it touched are still as it left them (notes-two-layers.md 4.6), and its texts are let go after a while. */
import { ASSISTANT_ACTOR, type AssistantActor, newId, recordDomainEvent, Refused, type World } from "@zirma/module-kit";
import { fingerprint, inZirma, type Library, LibraryError } from "./library.ts";
import type { DeletedPage, HistoryEntry } from "./types.ts";
import { pageWrites } from "./writes.ts";
import { followPage } from "./follow.ts";
import { addReject, addSkip, noteKept, removeReject, removeSkip } from "./layer-store.ts";
import { addedLines } from "./kept-format.ts";
import { markAgain, zirmaWrote, type WrittenFrom } from "./marks.ts";
import { indexLibrary, indexOne } from "./page-index.ts";
import { namesOf, relink } from "./relink.ts";
import { fromTrash, toTrash, type Trashed } from "./trash.ts";

/* ── Writing it down ── */

/** Saves of one page close together by the same hand are one change in its history (autosave writes every second). */
const EDIT_WINDOW_MS = 10 * 60_000;

/** Whether a page's words are none at all: nothing but its properties and white space. */
const bodyIsEmpty = (text: string) => !text.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(\r?\n|$)/, "").trim();

/** One change to a page's words in its history. The user's saves close together are one change; Zirma's each stand
 * alone, so each can be taken back by itself, and each is recorded with where it came from (marks.ts; `from` when that
 * is not the turn acting now). Returns the entry's id. */
export function recordEdit(world: World, page: string, before: string, after: string, actor: "user" | AssistantActor, summary = "", extra?: Record<string, unknown>, from?: WrittenFrom): string | null {
  if (before === after) return null;
  const now = new Date();
  const last = world.db.prepare("SELECT * FROM note_history WHERE page = ? ORDER BY at DESC, rowid DESC LIMIT 1").get(page);
  if (actor === "user" && !summary && !extra && last && !last.summary && !last.extra && last.kind === "edit" && last.actor === actor && !last.undone && last.after === before && now.getTime() - Date.parse(last.at as string) < EDIT_WINDOW_MS) {
    world.db.prepare("UPDATE note_history SET after = ?, at = ? WHERE id = ?").run(after, now.toISOString(), last.id as string);
    return last.id as string;
  }
  const id = newId();
  world.db.prepare("INSERT INTO note_history (id, page, at, actor, kind, summary, before, after, extra) VALUES (?, ?, ?, ?, 'edit', ?, ?, ?, ?)")
    .run(id, page, now.toISOString(), actor, summary, before, after, extra ? JSON.stringify(extra) : null);
  if (actor === ASSISTANT_ACTOR) zirmaWrote(world, { page, entry: id, before, after, from });
  // Zirma's change says which entry it is and what it was, so the page it was made from can say so and offer to take
  // it back (notes-agent.md §3.3: 「Zirma 起草了这一页 · 撤回」 when the page had no words before).
  const said = actor === ASSISTANT_ACTOR ? { entry: id, summary, ...(bodyIsEmpty(before) ? { drafted: true } : {}) } : {};
  recordDomainEvent(world, { kind: "note.edited", subject: `note:${page}`, actor, payload: { page, ...said } });
  return id;
}

/** An entry's `extra` as others hear of it: what a page in the trash gets back with its files (trash.ts) is only for
 * putting it back, and long for a folder of pages. */
const told = ({ places: _places, ...extra }: Record<string, unknown>) => extra;

export function recordStep(world: World, page: string, kind: "create" | "rename" | "delete" | "links" | "adopt", extra: Record<string, unknown>, texts: { before?: string; after?: string } = {}, actor: "user" | AssistantActor = "user", from?: WrittenFrom): string {
  const id = newId();
  world.db.prepare("INSERT INTO note_history (id, page, at, actor, kind, before, after, extra) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, page, new Date().toISOString(), actor, kind, texts.before ?? null, texts.after ?? null, JSON.stringify(extra));
  // Zirma's words in a new page are its writing; its other steps (a rename) only say which turn took them.
  if (actor === ASSISTANT_ACTOR) zirmaWrote(world, { page, entry: id, before: texts.before ?? null, after: kind === "create" ? texts.after ?? null : null, from });
  recordDomainEvent(world, { kind: `note.${kind === "links" ? "links_updated" : kind === "create" ? "created" : kind === "rename" ? "renamed" : kind === "adopt" ? "adopted" : "deleted"}`, subject: `note:${page}`, actor, payload: { page, ...told(extra) } });
  return id;
}

/* ── Reading it, and taking a change back ── */

/** The lines one change took out and put in, for showing (a short line diff of the two versions). */
export function changedLines(before: string, after: string, most = 12): Array<{ k: "add" | "del"; text: string }> {
  const a = before.split(/\r?\n/), b = after.split(/\r?\n/);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const out: Array<{ k: "add" | "del"; text: string }> = [];
  for (const line of a.slice(head, a.length - tail)) if (line.trim()) out.push({ k: "del", text: line });
  for (const line of b.slice(head, b.length - tail)) if (line.trim()) out.push({ k: "add", text: line });
  return out.slice(0, most);
}

export function listHistory(world: World, page: string, most = 50): HistoryEntry[] {
  return world.db.prepare("SELECT * FROM note_history WHERE page = ? ORDER BY at DESC, rowid DESC LIMIT ?").all(page, most).map((row) => ({
    id: row.id as string, page: row.page as string, at: row.at as string, actor: row.actor as "user" | AssistantActor, kind: row.kind as HistoryEntry["kind"],
    summary: row.summary as string, undone: row.undone === 1,
    lines: row.kind === "edit" || row.kind === "links" ? changedLines((row.before as string | null) ?? "", (row.after as string | null) ?? "") : [],
    extra: (row.extra ? told(JSON.parse(row.extra as string)) : {}) as Record<string, string>,
    // Undo needs the texts; past the time they are kept, an entry is only a record.
    undoable: row.kind === "edit" || row.kind === "links" || row.kind === "create" || row.kind === "adopt" ? row.before !== null || row.after !== null : true,
    ...(row.actor === ASSISTANT_ACTOR ? { run: (row.run_id as string | null) ?? null, conversation: (row.conversation_id as string | null) ?? null } : {}),
  }));
}

/** `to` in `current` swapped back to `from`: the whole file when it is still exactly `to`, else just the lines the
 * change touched, when they are still there, once. Null when they are not: the page changed there since. */
export function swapBack(current: string, from: string, to: string): string | null {
  if (current === to) return from;
  let head = 0;
  while (head < from.length && head < to.length && from[head] === to[head]) head++;
  let tail = 0;
  while (tail < from.length - head && tail < to.length - head && from[from.length - 1 - tail] === to[to.length - 1 - tail]) tail++;
  // Whole lines, with one line of context on each side so a pure insertion or removal has something to find.
  let start = to.lastIndexOf("\n", head - 1);
  start = start <= 0 ? 0 : to.lastIndexOf("\n", start - 1) + 1;
  const toEnd = to.length - tail;
  let end = to.indexOf("\n", toEnd);
  end = end === -1 ? to.length : to.indexOf("\n", end + 1) === -1 ? to.length : to.indexOf("\n", end + 1);
  const fromEnd = from.length - (to.length - end);
  const toPart = to.slice(start, end), fromPart = from.slice(start, fromEnd);
  if (!toPart) return null;
  const at = current.indexOf(toPart);
  if (at === -1 || current.indexOf(toPart, at + 1) !== -1) return null;
  return current.slice(0, at) + fromPart + current.slice(at + toPart.length);
}

export type UndoAnswer = { ok: true };

/** Why a change cannot be taken back (or put back again): it is not one that can, the page is gone, the lines it
 * touched have changed since or the page was renamed again, or another page has the name it would take back
 * (refusals.md §3.1). */
const notUndoable = () => new Refused("state", "This change cannot be taken back");
const pageGone = () => new Refused("missing", "The page is gone");
const changedSince = () => new Refused("changed", "The page changed there since; this change no longer fits");
const nameTaken = () => new Refused("exists", "Another page has that name");

/** Takes one change back, or puts it back again (`redo`). Only the lines it changed are touched, and only while they
 * are still as it left them (notes-two-layers.md 4.6); otherwise it is refused, and nothing is written. */
export function flipHistory(world: World, library: Library, entryId: string, redo = false): UndoAnswer {
  const row = world.db.prepare("SELECT * FROM note_history WHERE id = ?").get(entryId);
  if (!row) throw new LibraryError("not_found", "No such change");
  if ((row.undone === 1) !== redo) return { ok: true };
  const page = row.page as string;
  const extra = (row.extra ? JSON.parse(row.extra as string) : {}) as Record<string, string> & Trashed;
  const before = row.before as string | null, after = row.after as string | null;
  /** `moved`: the page is somewhere else now, which the event tells as a rename's does (moves.ts `moveOf`). */
  const mark = (moved?: { from: string; to: string }) => world.tx(() => {
    world.db.prepare("UPDATE note_history SET undone = ? WHERE id = ?").run(redo ? 0 : 1, entryId);
    recordDomainEvent(world, { kind: redo ? "note.redone" : "note.undone", subject: `note:${page}`, payload: { entry: entryId, page, ...moved } });
  });
  /** The page goes to the trash (its making taken back, or its delete done again): the entry says what puts it back. */
  const trashAgain = () => world.db.prepare("UPDATE note_history SET extra = ? WHERE id = ?").run(JSON.stringify({ ...extra, ...toTrash(world, library, page) }), entryId);
  try {
    switch (row.kind) {
      case "edit": case "links": {
        if (before === null || after === null) throw notUndoable();
        const read = library.read(page);
        if (!read) throw pageGone();
        const next = redo ? swapBack(read.text, after, before) : swapBack(read.text, before, after);
        if (next === null) throw changedSince();
        // The file is written with the rest of it, or not at all (writes.ts): another app's write in the same moment
        // stays and the change is said not to fit, instead of going in unrecorded.
        const written = world.tx(() => {
          const saved = pageWrites(world, library).save(page, read.fp, next);
          if ("left" in saved) return null;
          const fp = saved.written;
          indexOne(world, library, page);
          if (redo) markAgain(world, row);
          if (inZirma(page)) {
            noteKept(world, page, next, fp);
            const store = { ...extra } as Record<string, unknown>;
            // A line the user removed and then put back is no longer one they said no to; removed again, it is.
            if (typeof store.words === "string") {
              if (!redo && typeof store.reject === "number") { removeReject(world, store.reject); delete store.reject; }
              if (redo) store.reject = addReject(world, page, store.words, (store.sources as string[] | undefined) ?? []);
            }
            // Zirma's change taken back: what it added is not added again (notes-two-layers.md 4.6).
            if (row.actor === ASSISTANT_ACTOR) {
              if (!redo) store.rejects = addedLines(before, after).map((line) => addReject(world, page, line.words, line.sources));
              else { for (const reject of (store.rejects as number[] | undefined) ?? []) removeReject(world, reject); delete store.rejects; }
            }
            world.db.prepare("UPDATE note_history SET extra = ? WHERE id = ?").run(JSON.stringify(store), entryId);
          }
          mark();
          return fp;
        });
        if (written === null) throw changedSince();
        return { ok: true };
      }
      case "create": {
        if (!redo) {
          const read = library.read(page);
          if (!read) throw pageGone();
          if (after !== null && read.text !== after) throw changedSince();
          world.tx(() => {
            trashAgain();
            if (inZirma(page)) addSkip(world, page.split("/").pop()!, "deleted");
            mark();
          });
        } else {
          if (!extra.place) throw pageGone();
          world.tx(() => {
            fromTrash(world, library, page, extra);
            if (inZirma(page)) removeSkip(world, page.split("/").pop()!);
            mark();
          });
        }
        return { ok: true };
      }
      case "delete": {
        world.tx(() => {
          if (redo) trashAgain();
          else fromTrash(world, library, page, extra);
          if (extra.skip) { if (redo) addSkip(world, extra.skip, "deleted"); else removeSkip(world, extra.skip); }
          mark();
        });
        return { ok: true };
      }
      case "rename": {
        const [now, back] = redo ? [extra.from, extra.to] : [extra.to, extra.from];
        // The entry goes with its page (follow.ts), and the names in it stay as they were. When they differ, the page
        // was renamed again since: another page may have the name in the entry by now, and must not be the one moved.
        if (page !== now) throw changedSince();
        world.tx(() => {
          const names = namesOf(world, now);
          pageWrites(world, library).move(now, back);
          followPage(world, { from: now, to: back, under: true });
          indexLibrary(world, library);
          mark({ from: now, to: back });
          relink(world, library, names, now, back);
        });
        return { ok: true };
      }
      case "adopt": {
        // Taking a page of Zirma's back to Zirma: the file goes back to its place and its words to Zirma's, while
        // the user's copy is still exactly as it was taken. Doing it again takes it once more.
        const [here, there, now, back] = redo ? [extra.from, extra.to, before, after] : [extra.to, extra.from, after, before];
        if (now === null || back === null) throw notUndoable();
        const read = library.read(here);
        if (!read) throw pageGone();
        if (read.text !== now) throw changedSince();
        if (library.read(there)) throw nameTaken();
        world.tx(() => {
          const writes = pageWrites(world, library);
          writes.create(there, back);
          writes.remove(here);
          followPage(world, { from: here, to: there, under: false });
          if (redo) addSkip(world, extra.from.split("/").pop()!, "adopted");
          else { noteKept(world, there, back, fingerprint(back)); removeSkip(world, extra.from.split("/").pop()!); }
          indexLibrary(world, library);
          mark();
        });
        return { ok: true };
      }
    }
  } catch (error) {
    if (error instanceof LibraryError) throw error.code === "exists" ? nameTaken() : error.code === "not_found" ? pageGone() : changedSince();
    throw error;
  }
  throw notUndoable();
}

/** When something went to the trash, from the name `trash` gave its folder there (`.trash/2026-12-05T10-11-12-123Z …`). */
function trashedAt(place: string): string | null {
  const found = /(\d{4}-\d\d-\d\dT\d\d)-(\d\d)-(\d\d)-(\d{3})Z/.exec(place);
  return found ? `${found[1]}:${found[2]}:${found[3]}.${found[4]}Z` : null;
}

/** The pages in the trash that can be put back, the last to go there first: those still in it. */
export function deletedPages(world: World, library: Library, most = 50): DeletedPage[] {
  const rows = world.db.prepare(`SELECT id, page, at, kind, json_extract(extra, '$.place') AS place FROM note_history
    WHERE ((kind = 'delete' AND undone = 0) OR (kind = 'create' AND undone = 1)) AND json_extract(extra, '$.place') IS NOT NULL`).all();
  const out: DeletedPage[] = [];
  for (const row of rows) {
    const place = row.place as string;
    if (!library.inTrash(place)) continue;
    const page = row.page as string;
    out.push({ entry: row.id as string, page, title: page.split("/").pop()!, when: trashedAt(place) ?? (row.at as string), redo: row.kind === "create", zirma: inZirma(page) });
  }
  return out.sort((a, b) => b.when.localeCompare(a.when)).slice(0, most);
}

/** Undo texts older than `days` are let go: the entry stays as a record (notes-two-layers.md §9 #3). */
export function pruneHistory(world: World, days = 30): void {
  const before = new Date(Date.now() - days * 86_400_000).toISOString();
  world.tx((db) => db.prepare("UPDATE note_history SET before = NULL, after = NULL WHERE at < ? AND (before IS NOT NULL OR after IS NOT NULL)").run(before));
}

/** The history entries changes said yes to went into, by the mark each was proposed with: what the page offers to
 * take back after a yes. An entry names the one step it carried out (`proposal`: applyEdit) or every step it did in
 * one write (`proposals`: lines brought to a page together, offer.ts), so several marks may give the same entry.
 * Null for a step that wrote nothing: not applied (yet), or what it would bring was already on the page. */
export function appliedEntries(world: World, marks: readonly string[]): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  const find = world.db.prepare(`SELECT id FROM note_history WHERE json_extract(extra, '$.proposal') = ?
    OR EXISTS (SELECT 1 FROM json_each(note_history.extra, '$.proposals') WHERE value = ?) ORDER BY at DESC, rowid DESC LIMIT 1`);
  for (const mark of new Set(marks)) out[mark] = (find.get(mark, mark)?.id as string | undefined) ?? null;
  return out;
}
