/** A batch of files put on one page, one page each (docs/design/notes-study.md 4): a course and its lectures' slides.
 * The user saw the list and pressed start; each file then becomes a page under the course that holds it, and Zirma
 * writes what it covers from it, one file at a time, each a tidying with a permit for that page and that file
 * (tidy.ts, merge.ts). A file the list matched to a page the user already has is merged into that page instead. A
 * scan gets its page and is not read.
 *
 * The batch keeps its own books: which file is where. `nextBatchRun` takes the next step when the step before it is
 * over (the module asks the moment a run ends; the clock asks every half minute too). Stopping keeps what is done;
 * taking the batch back puts the pages it made in the trash and takes back what it merged. */
import { ASSISTANT_ACTOR, isRunUnfinished, newId, recordDomainEvent, Refused, runState, type JobRun, type Migration, type World } from "@zirma/module-kit";
import { createPage, orderPages, trashPage } from "./domain.ts";
import { fingerprint, inZirma, LibraryError, type Library } from "./library.ts";
import type { Locale } from "./kept-format.ts";
import { findMaterial } from "./material.ts";
import { askTidy, closeTidy, tidyStarted, undoTidy } from "./tidy.ts";
import type { BatchState, UndoBatchAnswer } from "./types.ts";

export const BATCH_MIGRATIONS: Migration[] = [{
  id: "note:8",
  sql: `
CREATE TABLE note_batch (
  id TEXT PRIMARY KEY NOT NULL,
  parent TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('running', 'stopped', 'done', 'closed', 'undone')),
  items TEXT NOT NULL,
  at TEXT NOT NULL
) STRICT;
`,
}];

/** At most this many files in one batch (notes-study.md 4.5). */
export const BATCH_MAX = 40;

/** One file of a batch. `page`: the page it was matched to (merged into), or the one made for it. `permit`: its
 * tidying. A file waits, is being worked on, or ended: written, held for the user's look (a merge that changed a line
 * of theirs), failed, or kept without reading (a scan). */
interface Item {
  path: string;
  title: string;
  into: string | null;
  page: string | null;
  permit: string | null;
  creation?: string;
  undo?: "done" | "conflict";
  status: "waiting" | "working" | "done" | "held" | "failed" | "kept";
  /** Why it failed: the file is gone, its page could not be made, or the run ended without writing. */
  why?: "gone" | "page" | "run";
}

interface Batch { id: string; parent: string; state: "running" | "stopped" | "done" | "closed" | "undone"; items: Item[]; at: string }

const now = () => new Date().toISOString();
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const latestCreation = (world: World, page: string) => world.db.prepare(
  "SELECT id, actor, after, at, undone FROM note_history WHERE page = ? AND kind = 'create' ORDER BY at DESC, rowid DESC LIMIT 1",
).get(page);

function read(world: World, id: string): Batch | null {
  const row = world.db.prepare("SELECT * FROM note_batch WHERE id = ?").get(id);
  return row ? { id: row.id as string, parent: row.parent as string, state: row.state as Batch["state"], items: JSON.parse(row.items as string) as Item[], at: row.at as string } : null;
}

function write(world: World, batch: Batch): void {
  world.db.prepare("UPDATE note_batch SET state = ?, items = ?, at = ? WHERE id = ?").run(batch.state, JSON.stringify(batch.items), now(), batch.id);
}

export type StartBatch = { ok: true; id: string } | { ok: false; reason: "gone" | "zirma" | "empty" | "too_many" };

/** The user pressed start on the list: the batch, every file waiting. `into` is a page of the user's to merge that
 * file into; otherwise a page named `title` is made under `parent`. Files the library has not read are kept unread
 * (`kept`). One batch at a time on a page: files put on a page whose batch is still going join its queue. */
export function startBatch(world: World, library: Library, input: { parent: string; items: ReadonlyArray<{ path: string; title: string; into?: string | null }> }): StartBatch {
  if (inZirma(input.parent)) return { ok: false, reason: "zirma" };
  // "": the top level (the line about it is on Recent); else a page of the user's that is there.
  if (input.parent && !library.read(input.parent) && !library.list().some((page) => page.id === input.parent)) return { ok: false, reason: "gone" };
  if (!input.items.length) return { ok: false, reason: "empty" };
  if (input.items.length > BATCH_MAX) return { ok: false, reason: "too_many" };
  const items: Item[] = input.items.map((item) => ({
    path: item.path, title: item.title.trim() || nameOf(item.path).replace(/\.[^.]+$/, ""), into: item.into ?? null, page: null, permit: null, status: "waiting",
  }));
  // Files put on a page whose batch is still going join the end of its queue, rather than being turned away.
  const going = world.db.prepare("SELECT id FROM note_batch WHERE parent = ? AND state IN ('running', 'stopped') ORDER BY at DESC LIMIT 1").get(input.parent);
  if (going) {
    const batch = read(world, going.id as string)!;
    const left = batch.items.filter((item) => item.status === "waiting" || item.status === "working").length;
    if (left + items.length > BATCH_MAX) return { ok: false, reason: "too_many" };
    batch.items.push(...items);
    batch.state = "running";
    world.tx(() => {
      write(world, batch);
      recordDomainEvent(world, { kind: "note.batch_started", subject: `note:${input.parent}`, actor: "user", payload: { page: input.parent, files: items.length } });
    });
    return { ok: true, id: batch.id };
  }
  const id = newId();
  world.tx((db) => {
    db.prepare("INSERT INTO note_batch (id, parent, state, items, at) VALUES (?, ?, 'running', ?, ?)").run(id, input.parent, JSON.stringify(items), now());
    recordDomainEvent(world, { kind: "note.batch_started", subject: `note:${input.parent}`, actor: "user", payload: { page: input.parent, files: items.length } });
  });
  return { ok: true, id };
}

/** Where the file being worked on stands, from its tidying (tidy.ts `note_tidy`): still going, or how it ended. */
function settle(world: World, item: Item): void {
  if (item.status !== "working" || !item.permit) return;
  const row = world.db.prepare("SELECT state, run FROM note_tidy WHERE id = ?").get(item.permit);
  if (!row) { item.status = "failed"; item.why = "run"; return; }
  if (row.state === "done") item.status = "done";
  else if (row.state === "held") item.status = "held";
  else if (row.state === "closed") { item.status = "failed"; item.why = "run"; }
  // Its run ended without writing.
  else if (row.run && runState(world, row.run as string) !== null && !isRunUnfinished(world, row.run as string)) { item.status = "failed"; item.why = "run"; }
}

/** The next step of every running batch: books what the step before it came to, then starts the next file's
 * tidying (making its page first), or ends the batch. Answers the run to start for one batch, or null (nothing to
 * start now: a step is still going, or every batch is done). Pages made here are put in lecture order under the
 * course, as the list had them. */
export function nextBatchRun(world: World, library: Library, libraryId: string, locale: Locale): JobRun | null {
  const rows = world.db.prepare("SELECT id FROM note_batch WHERE state = 'running' ORDER BY at").all();
  for (const row of rows) {
    const batch = read(world, row.id as string)!;
    const working = batch.items.find((item) => item.status === "working");
    if (working) {
      settle(world, working);
      if (working.status === "working") return null;
    }
    for (;;) {
      const item = batch.items.find((one) => one.status === "waiting");
      if (!item) {
        batch.state = "done";
        world.tx(() => {
          write(world, batch);
          recordDomainEvent(world, { kind: "note.batch_done", subject: `note:${batch.parent}`, actor: ASSISTANT_ACTOR, payload: { page: batch.parent, ...counts(batch) } });
        });
        break;
      }
      const run = beginItem(world, library, libraryId, batch, item, locale);
      if (run) return run;
    }
  }
  return null;
}

/** Makes the file's page (or takes the page it was matched to) and its permit. Null when there is nothing to run
 * for it (a scan, a file gone): it is booked as such and the batch goes on. */
function beginItem(world: World, library: Library, libraryId: string, batch: Batch, item: Item, locale: Locale): JobRun | null {
  const file = findMaterial(world, libraryId, item.path);
  if (item.into) item.page = item.into;
  // A file tried again keeps the page made for it the first time, while that page is there.
  else if (!item.page || !library.read(item.page)) {
    try {
      item.page = createPage(world, library, { parent: batch.parent || null, title: item.title, text: `![[${nameOf(item.path)}]]\n`, actor: ASSISTANT_ACTOR }).id;
      item.creation = latestCreation(world, item.page)?.id as string | undefined;
      if (batch.parent) placeInOrder(world, batch);
    } catch { item.status = "failed"; item.why = "page"; write(world, batch); return null; }
  }
  if (!file || file.state !== "read") { item.status = file ? "kept" : "failed"; if (!file) item.why = "gone"; write(world, batch); return null; }
  const fp = library.read(item.page)?.fp;
  const asked = fp ? askTidy(world, library, { page: item.page, fp, material: file }, locale) : null;
  if (!asked?.ok) { item.status = "failed"; item.why = "page"; write(world, batch); return null; }
  item.permit = asked.id;
  item.status = "working";
  write(world, batch);
  const index = batch.items.indexOf(item);
  return {
    // Per permit: a file taken up again after a stop is a new run, not the one that was let go.
    requestId: `note-batch:${batch.id}:${index}:${asked.id}`, goal: asked.goal,
    title: locale === "zh" ? `讲解：${item.title}` : `Explaining: ${item.title}`,
    started: (run) => tidyStarted(world, asked.id, run),
    failed: () => { closeTidy(world, asked.id); },
  };
}

/** The pages under the course in the list's order: the ones it made where the list had them, the others after. */
function placeInOrder(world: World, batch: Batch): void {
  const made = batch.items.filter((item) => !item.into).map((item) => item.page).filter((page): page is string => !!page);
  const others = (world.db.prepare("SELECT id FROM note_pages WHERE parent = ? AND zirma = 0 ORDER BY id").all(batch.parent) as Array<{ id: string }>)
    .map((row) => row.id).filter((id) => !made.includes(id));
  const ranked = world.db.prepare("SELECT id, rank FROM note_order WHERE id IN (SELECT id FROM note_pages WHERE parent = ?)").all(batch.parent) as Array<{ id: string; rank: number }>;
  const rank = new Map(ranked.map((row) => [row.id, row.rank]));
  // Pages the user had keep their order among themselves. Each made page goes right before the next page of the list
  // already there (a page it was matched to, or one made earlier), else right after the one before it, else at the end.
  const order = others.sort((a, b) => (rank.get(a) ?? 1e9) - (rank.get(b) ?? 1e9) || a.localeCompare(b));
  // A matched file's page is known from the start; a made one's once it is made.
  const pageOf = (one: Item) => one.into ?? one.page;
  const placed = (one: Item) => { const page = pageOf(one); return !!page && order.includes(page); };
  for (const [index, item] of batch.items.entries()) {
    if (!item.page || item.into || order.includes(item.page)) continue;
    const next = batch.items.slice(index + 1).find(placed);
    const before = batch.items.slice(0, index).reverse().find(placed);
    order.splice(next ? order.indexOf(pageOf(next)!) : before ? order.indexOf(pageOf(before)!) + 1 : order.length, 0, item.page);
  }
  orderPages(world, { parent: batch.parent, ids: order });
}

const counts = (batch: Batch) => ({
  made: batch.items.filter((item) => !item.into && item.page && item.status !== "failed").length,
  tidied: batch.items.filter((item) => item.into && (item.status === "done" || item.status === "held")).length,
  unread: batch.items.filter((item) => item.status === "kept").length,
  failed: batch.items.filter((item) => item.status === "failed").length,
});

/** Stop: nothing more is started; the file being worked on is let go (its run is the caller's to cancel). */
export function stopBatch(world: World, id: string): { ok: true; run: string | null } {
  const batch = read(world, id);
  if (!batch || batch.state !== "running") throw new Refused("state", "That batch is not going");
  const working = batch.items.find((item) => item.status === "working");
  let run: string | null = null;
  if (working) settle(world, working);
  if (working?.permit && working.status === "working") {
    run = (world.db.prepare("SELECT run FROM note_tidy WHERE id = ?").get(working.permit)?.run as string | null | undefined) ?? null;
    closeTidy(world, working.permit);
    working.status = "waiting";
    working.permit = null;
  }
  batch.state = "stopped";
  world.tx(() => {
    write(world, batch);
    recordDomainEvent(world, { kind: "note.batch_stopped", subject: `note:${batch.parent}`, actor: "user", payload: { page: batch.parent } });
  });
  return { ok: true, run };
}

/** Go on after a stop: the files still waiting are taken up again. */
export function resumeBatch(world: World, id: string): { ok: true } {
  const batch = read(world, id);
  if (!batch || batch.state !== "stopped") throw new Refused("state", "That batch is not stopped");
  batch.state = "running";
  world.tx(() => {
    write(world, batch);
    recordDomainEvent(world, { kind: "note.batch_started", subject: `note:${batch.parent}`, actor: "user", payload: { page: batch.parent, files: batch.items.length } });
  });
  return { ok: true };
}

/** Undo one item. Only trash a page that is still the batch's, at the version it left. */
function undoItem(world: World, library: Library, item: Item): "done" | "trashed" | "conflict" {
  const permit = item.permit ? world.db.prepare("SELECT state, entry, renamed, fp, at FROM note_tidy WHERE id = ?").get(item.permit) : undefined;
  if (permit?.state === "held" && item.permit) closeTidy(world, item.permit);
  if (item.into) {
    if (item.permit && (permit?.state === "done" || permit?.entry || permit?.renamed)) {
      try { undoTidy(world, library, item.permit, { includeClosed: true }); } catch (error) {
        if (error instanceof Refused) return "conflict";
        throw error;
      }
      return "done";
    }
    return !permit && (item.status === "done" || item.status === "held") ? "conflict" : "done";
  }
  if (!item.page) return "done";
  const original = item.creation ? world.db.prepare("SELECT page FROM note_history WHERE id = ?").get(item.creation) : undefined;
  if (original && original.page !== item.page) return "conflict"; // The user moved this page.
  const read = library.read(item.page);
  if (!read) return "done";
  const creation = latestCreation(world, item.page);
  if (!creation || creation.actor !== ASSISTANT_ACTOR || creation.undone || typeof creation.after !== "string") return "conflict";
  // An older batch has no creation id. Its permit's original fingerprint can still identify the batch's initial page.
  if (item.creation ? item.creation !== creation.id : !permit || fingerprint(creation.after) !== permit.fp || String(creation.at) > String(permit.at)) return "conflict";
  const edit = permit?.entry ? world.db.prepare("SELECT after, undone FROM note_history WHERE id = ? AND page = ?").get(permit.entry, item.page) : undefined;
  if (permit?.entry && !edit) return "conflict";
  if (read.text !== (edit && !edit.undone ? edit.after : creation.after)) return "conflict";
  trashPage(world, library, item.page, { pageOnly: true });
  return "trashed";
}

/** Retry only the items that could not be undone; earlier successes are kept even after a restart. */
export function undoBatch(world: World, library: Library, id: string): UndoBatchAnswer {
  const batch = read(world, id);
  if (!batch || batch.state === "undone" || batch.state === "closed" || batch.state === "running") throw new Refused("state", "That batch cannot be taken back now");
  // A stopped queue cannot resume once undo has begun, even if the node stops between items.
  batch.state = "done";
  write(world, batch);
  let pages = 0;
  for (const item of [...batch.items].reverse()) {
    if (item.undo === "done") continue;
    try {
      const answer = undoItem(world, library, item);
      if (answer === "trashed") pages++;
      item.undo = answer === "conflict" ? "conflict" : "done";
    } catch (error) {
      // Already gone is what undo wanted; anything else (a disk that refused) is not undone, and says so.
      item.undo = error instanceof LibraryError && error.code === "not_found" ? "done" : "conflict";
    }
    write(world, batch);
  }
  const conflicts = batch.items.filter((item) => item.undo === "conflict").map((item) => item.title);
  batch.state = conflicts.length ? "done" : "undone";
  world.tx(() => {
    write(world, batch);
    recordDomainEvent(world, { kind: conflicts.length ? "note.batch_undo_partial" : "note.batch_undone", subject: `note:${batch.parent}`, actor: "user", payload: { page: batch.parent, pages, conflicts: conflicts.length } });
  });
  return { ok: true, pages, conflicts };
}

/** The batches a device shows a line for, on their course's page: running, stopped, or done in the last hour. */
/** One file that failed, tried again: back in the queue, and the batch going again if it had ended. */
export function retryItem(world: World, id: string, index: number): { ok: true } {
  const batch = read(world, id);
  const item = batch?.items[index];
  if (!batch || !item || item.status !== "failed" || item.undo || batch.state === "closed" || batch.state === "undone") throw new Refused("state", "That file cannot be tried again now");
  item.status = "waiting";
  item.permit = null;
  delete item.why;
  batch.state = "running";
  world.tx(() => {
    write(world, batch);
    recordDomainEvent(world, { kind: "note.batch_started", subject: `note:${batch.parent}`, actor: "user", payload: { page: batch.parent, files: 1 } });
  });
  return { ok: true };
}

export function batchStates(world: World): BatchState[] {
  const since = new Date(Date.now() - 3600_000).toISOString();
  const rows = world.db.prepare(`SELECT id FROM note_batch WHERE state IN ('running', 'stopped') OR (state = 'done' AND (
    at > ? OR EXISTS (SELECT 1 FROM json_each(items) WHERE json_extract(value, '$.undo') = 'conflict')
  )) ORDER BY at`).all(since);
  return rows.map((row) => {
    const batch = read(world, row.id as string)!;
    const index = batch.items.findIndex((item) => item.status === "working");
    const current = index === -1 ? null : batch.items[index];
    const run = current?.permit ? (world.db.prepare("SELECT run FROM note_tidy WHERE id = ?").get(current.permit)?.run as string | null | undefined) ?? null : null;
    return {
      id: batch.id, page: batch.parent, state: batch.state as BatchState["state"], total: batch.items.length,
      finished: batch.items.filter((item) => item.status !== "waiting" && item.status !== "working").length,
      current: current ? { title: current.title, page: current.page, run } : null,
      ...counts(batch),
      held: batch.items.filter((item) => item.status === "held").length,
      pages: batch.items.map((item) => item.page).filter((page): page is string => !!page),
      items: batch.items.map((item) => ({ title: item.title, file: nameOf(item.path), page: item.page, merge: !!item.into, status: item.status, ...(item.why ? { why: item.why } : {}), ...(item.undo ? { undo: item.undo } : {}) })),
    };
  });
}

/** A finished batch the user put away (closed its line): no longer shown. It can still be taken back from the
 * pages' own histories, one page at a time. */
export function closeBatch(world: World, id: string): void {
  world.tx((db) => {
    const row = db.prepare("SELECT parent FROM note_batch WHERE id = ? AND state IN ('done', 'stopped')").get(id);
    if (!row) return;
    db.prepare("UPDATE note_batch SET state = 'closed' WHERE id = ?").run(id);
    recordDomainEvent(world, { kind: "note.batch_closed", subject: `note:${row.parent as string}`, payload: { page: row.parent as string } });
  });
}
