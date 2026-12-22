/** What Zirma wrote, and from where (docs/design/notes-agent.md §3.6 #2, #4; §3.7; §3.10 #3, #4).
 *
 * Every write of Zirma's to a page is recorded in the page's history, with `actor` "alfred" (history.ts `recordEdit`,
 * `recordStep`); that is the one way such a write is recorded, and it comes here, so nothing that writes a page as
 * Zirma can leave this out. Here the write is given the turn it came from (its run, and the conversation the user can
 * open), the conversation gets a `wrote` ref (core refs.ts), and each block it added to one of the user's pages is
 * marked by its fingerprint.
 *
 * A mark is kept by the block's words, never by where the block is: a line added at the top of the page in another
 * app moves nothing. A block the user changed by one character no longer has its fingerprint, so its mark goes the
 * next time the page is read in (pruneMarks), and the block is the user's (§3.6 #2). Only the marks of blocks still
 * on the page are kept, so the table stays the size of what Zirma wrote and is still there. Nothing is written into
 * the Markdown: in another app the page reads as it is.
 */
import { ASSISTANT_ACTOR, actingTurn, recordRef, type Migration, type World } from "@zirma/module-kit";
import { inZirma } from "./library.ts";
import { blockPrint, readBlocks } from "./markdown/index.ts";
import { NOTE_MODULE } from "./follow.ts";
import type { PageMark } from "./types.ts";

export const MARK_MIGRATIONS: Migration[] = [{
  id: "note:15",
  sql: `
ALTER TABLE note_history ADD COLUMN run_id TEXT;
ALTER TABLE note_history ADD COLUMN conversation_id TEXT;
CREATE TABLE note_marks (
  page TEXT NOT NULL,
  fp TEXT NOT NULL CHECK (length(fp) = 16),
  entry TEXT NOT NULL,
  run_id TEXT,
  conversation_id TEXT,
  at TEXT NOT NULL,
  PRIMARY KEY (page, fp)
) STRICT, WITHOUT ROWID;
`,
}];

/** The fingerprints of a page's blocks, in order. */
export function pagePrints(text: string): string[] {
  return readBlocks(text.replace(/\r\n?/g, "\n")).flatMap((block) => blockPrint(block) ?? []);
}

/** Where a write of Zirma's came from, when it is not the turn acting now: a page saved from a conversation is that
 * conversation's (connect.ts), not the save job's. */
export interface WrittenFrom { conversation: string; run?: string }

/** A write of Zirma's, just recorded as history `entry`: the turn it came from, the `wrote` ref and the marks. `after`
 * null: a step with no words (a rename), given only its turn. Inside the transaction that records the entry. */
export function zirmaWrote(world: World, input: { page: string; entry: string; before: string | null; after: string | null; from?: WrittenFrom }): void {
  const turn = actingTurn(world);
  const run = input.from?.run ?? turn?.runId ?? null;
  // A job's own conversation is archived from the start: nothing the user can open, so it is not named.
  const conversation = input.from?.conversation ?? (turn && !turn.archived ? turn.conversationId : null);
  world.db.prepare("UPDATE note_history SET run_id = ?, conversation_id = ? WHERE id = ?").run(run, conversation, input.entry);
  if (input.after === null) return;
  markBlocks(world, { page: input.page, entry: input.entry, before: input.before, after: input.after, run, conversation });
  if (conversation) recordRef(world, { conversationId: conversation, module: NOTE_MODULE, id: input.page, how: "wrote" });
}

/** The blocks of `after` that `before` did not have are Zirma's, from this entry. Zirma's own pages are its throughout
 * and carry no marks. */
function markBlocks(world: World, input: { page: string; entry: string; before: string | null; after: string; run: string | null; conversation: string | null }): void {
  if (inZirma(input.page)) return;
  const had = new Set(input.before === null ? [] : pagePrints(input.before));
  const put = world.db.prepare(`INSERT INTO note_marks (page, fp, entry, run_id, conversation_id, at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (page, fp) DO UPDATE SET entry = excluded.entry, run_id = excluded.run_id, conversation_id = excluded.conversation_id, at = excluded.at`);
  const at = new Date().toISOString();
  for (const fp of new Set(pagePrints(input.after))) if (!had.has(fp)) put.run(input.page, fp, input.entry, input.run, input.conversation, at);
}

/** A change of Zirma's put back after it was taken back (history's redo): its blocks are its again. */
export function markAgain(world: World, row: Record<string, unknown>): void {
  if (row.actor !== ASSISTANT_ACTOR || typeof row.after !== "string") return;
  markBlocks(world, {
    page: row.page as string, entry: row.id as string, before: (row.before as string | null) ?? null, after: row.after,
    run: (row.run_id as string | null) ?? null, conversation: (row.conversation_id as string | null) ?? null,
  });
}

/** The page as it reads now: the marks of blocks no longer on it go (changed by the user, deleted, or taken back).
 * `text` null: the page is gone. Called whenever the page is read into the index. */
export function pruneMarks(world: World, page: string, text: string | null): void {
  const marked = world.db.prepare("SELECT fp FROM note_marks WHERE page = ?").all(page).map((row) => row.fp as string);
  if (!marked.length) return;
  const now = new Set(text === null ? [] : pagePrints(text));
  const drop = world.db.prepare("DELETE FROM note_marks WHERE page = ? AND fp = ?");
  for (const fp of marked) if (!now.has(fp)) drop.run(page, fp);
}

/** The marks on a page, the newest write first. */
export function marksOf(world: World, page: string): PageMark[] {
  return world.db.prepare("SELECT fp, entry, run_id, conversation_id, at FROM note_marks WHERE page = ? ORDER BY at DESC").all(page).map((row) => ({
    fp: row.fp as string, entry: row.entry as string, run: (row.run_id as string | null) ?? null,
    conversation: (row.conversation_id as string | null) ?? null, at: row.at as string,
  }));
}
